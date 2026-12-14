import { HERO68_KEY_IDS, HERO68_LAYOUT } from '../keyboard/hero68Layout';
import { HERO84_ONLY_KEYS } from '../keyboard/hero84Layout';
import { allRegisteredKeyIds, getBoards } from '../keyboard/registry';
import { defaultRemapLayers } from '../protocol/hero68/remap';
import type { HydratedKeySettings } from '../protocol/hero68/hero68Encoder';
import { getHero68DistanceUnitMm } from '../protocol/hero68/precision';
import type { HeroDeviceModelId } from '../keyboard/registry/types';

const HERO68_KEY_ID_SET = new Set(HERO68_KEY_IDS);

export function normalizeHero68Selection(
  keys: Iterable<string>,
  keyIds: readonly string[] = HERO68_KEY_IDS
) {
  const allowed = keyIds === HERO68_KEY_IDS ? HERO68_KEY_ID_SET : new Set(keyIds);
  return new Set(Array.from(keys).filter(keyId => allowed.has(keyId)));
}

export function isWholeKeyboardSelected(
  keys: ReadonlySet<string>,
  keyIds: readonly string[] = HERO68_KEY_IDS
) {
  return keyIds.every(keyId => keys.has(keyId));
}

export const HERO68_KEY_LABEL_BY_ID: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries([
    ...HERO68_LAYOUT.flat().map(key => [key.id, key.label] as const),
    ...HERO84_ONLY_KEYS.map(key => [key.id, key.label] as const),
    ...getBoards().flatMap(board => board.rows.flat().map(key => [key.id, key.label] as const))
  ])
);

export const FACTORY_REMAP_LAYERS = defaultRemapLayers(allRegisteredKeyIds());

/** Labels for keys of boards registered at runtime (OpenHE driver boards). */
const EXTRA_KEY_LABELS = new Map<string, string>();
export function setExtraKeyLabels(labels: ReadonlyMap<string, string>): void {
  EXTRA_KEY_LABELS.clear();
  for (const [id, label] of labels) EXTRA_KEY_LABELS.set(id, label);
}
export function hallKeyLabel(keyId: string | null): string {
  if (!keyId) {
    return 'Press a key';
  }
  return (
    EXTRA_KEY_LABELS.get(keyId) ??
    HERO68_KEY_LABEL_BY_ID[keyId] ??
    keyId.replace(/^Key/, '').replace(/^Digit/, '')
  );
}

export const RAPID_TRIGGER_VALUES_STANDARD = Array.from({ length: 340 }, (_, index) =>
  Number(((index + 1) * 0.01).toFixed(2))
);

export const RAPID_TRIGGER_VALUES_XS = Array.from({ length: 680 }, (_, index) =>
  Number(((index + 1) * 0.005).toFixed(3))
);

export function isXsPrecisionModel(model?: HeroDeviceModelId | string | null): boolean {
  if (model != null && model !== '') {
    return model === 'hero68Xs';
  }
  return getHero68DistanceUnitMm() === 0.005;
}

/**
 * Slider limits for the performance pages (after OpenAula 1.9's
 * travelLimitsForModel). Driver-backed boards pass their own from the
 * driver's capabilities; without them, OpenAula's AULA defaults.
 */
export type TravelLimits = {
  actuationMin: number;
  actuationMax: number;
  rtMin: number;
  rtMax: number;
  deadzoneMax: number;
  step: number;
  /** Discrete values sensitivity snaps to; none snaps to `step`. */
  rtValues?: readonly number[];
};

export function travelLimitsForModel(model?: HeroDeviceModelId | string | null): TravelLimits {
  const xs = isXsPrecisionModel(model);
  return {
    actuationMin: 0.1,
    actuationMax: 3.4,
    rtMin: xs ? 0.005 : 0.01,
    rtMax: 3.4,
    deadzoneMax: 1,
    step: xs ? 0.005 : 0.01,
    rtValues: rapidTriggerValuesForModel(model)
  };
}

export function rapidTriggerValuesForModel(
  model?: HeroDeviceModelId | string | null
): readonly number[] {
  return isXsPrecisionModel(model) ? RAPID_TRIGGER_VALUES_XS : RAPID_TRIGGER_VALUES_STANDARD;
}

export function clampRapidTriggerForModel(
  value: number,
  model?: HeroDeviceModelId | string | null
): number {
  const allowedValues = rapidTriggerValuesForModel(model);
  const clamped = clampNumber(value, allowedValues[0], allowedValues[allowedValues.length - 1]);
  return snapToAllowedValue(clamped, allowedValues);
}

export const RAPID_TRIGGER_VALUES = RAPID_TRIGGER_VALUES_STANDARD;

let displayStepMm = 0.005;
/** The connected board's smallest step, for labels that are not given one (key caps). */
export function setDisplayStepMm(stepMm: number) {
  displayStepMm = stepMm > 0 ? stepMm : 0.005;
}

/**
 * Formats millimeter distances with 2 decimal places for multiples of `0.01 mm`
 * (`0.10`, `1.60`) and 3 decimal places for `0.005 mm` steps (`0.005`, `0.125`),
 * rounding arbitrary thousandths (`0.164` -> `0.165`, `0.172` -> `0.17`, `0.173` -> `0.175`)
 * to the nearest `5 µm` (`0.005 mm`) step. A board with a finer step (`stepMm`, e.g.
 * `0.001`) is shown to that step instead.
 */
export function formatMillimeters(value: number, minDecimals = 2, stepMm = displayStepMm): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return (0).toFixed(minDecimals);
  }
  const unitUm = stepMm < 0.005 ? Math.max(1, Math.round(stepMm * 1000)) : 5;
  const roundedUm = Math.round((value * 1000) / unitUm) * unitUm;
  if (roundedUm % 10 !== 0) {
    return (roundedUm / 1000).toFixed(3);
  }
  return (roundedUm / 1000).toFixed(minDecimals);
}
export function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
/** Dragging snaps no finer than this: round numbers; typing goes to the board's step. */
export const MIN_DRAG_STEP_MM = 0.005;
export const defaultDragStep = (step: number, dragStep?: number) =>
  dragStep ?? (step < MIN_DRAG_STEP_MM ? MIN_DRAG_STEP_MM : undefined);

/**
 * The nearest round multiple of `step` (0.005, 0.010, ... not min + n * step),
 * kept within min..max: the ends themselves are allowed when off the grid.
 */
export function snapToStep(value: number, min: number, max: number, step: number) {
  const minUm = Math.round(min * 1000);
  const maxUm = Math.round(max * 1000);
  const stepUm = Math.max(1, Math.round(step * 1000));
  const clampedUm = Math.min(maxUm, Math.max(minUm, Math.round(value * 1000)));
  const snappedUm = Math.min(maxUm, Math.max(minUm, Math.round(clampedUm / stepUm) * stepUm));
  return Number((snappedUm / 1000).toFixed(3));
}
export function snapToAllowedValue(value: number, allowedValues: readonly number[]) {
  const targetUm = Math.round(value * 1000);
  let best = allowedValues[0];
  let bestDiff = Math.abs(Math.round(best * 1000) - targetUm);
  for (let i = 1; i < allowedValues.length; i++) {
    const candidate = allowedValues[i];
    const diff = Math.abs(Math.round(candidate * 1000) - targetUm);
    if (diff <= bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}
export function makePerKeyState<T>(value: T, keyIds: readonly string[]) {
  return Object.fromEntries(keyIds.map(keyId => [keyId, value])) as Record<string, T>;
}
export function mergePerKeyState<T>(
  saved: Record<string, T> | undefined,
  fallback: T,
  keyIds: readonly string[]
) {
  const base = makePerKeyState(fallback, keyIds);
  if (!saved) {
    return base;
  }
  for (const keyId of keyIds) {
    if (keyId in saved) {
      base[keyId] = saved[keyId];
    }
  }
  return base;
}
export function mergeHydratedNumbers(
  previous: Record<string, number>,
  hydrated: Map<string, HydratedKeySettings>,
  field: keyof HydratedKeySettings
) {
  const next = {
    ...previous
  };
  for (const [keyId, settings] of hydrated) {
    const value = settings[field];
    if (typeof value === 'number' && Number.isFinite(value)) {
      next[keyId] = Number(value.toFixed(3));
    }
  }
  return next;
}
export function mergeHydratedBooleans(
  previous: Record<string, boolean>,
  hydrated: Map<string, HydratedKeySettings>,
  field: keyof HydratedKeySettings
) {
  const next = {
    ...previous
  };
  for (const [keyId, settings] of hydrated) {
    const value = settings[field];
    if (typeof value === 'boolean') {
      next[keyId] = value;
    }
  }
  return next;
}
export function selectionHasMixedValues<T>(
  selectedKeys: Set<string>,
  valuesByKey: Record<string, T>
) {
  if (selectedKeys.size <= 1) {
    return false;
  }
  const iterator = selectedKeys.values();
  const firstKey = iterator.next().value;
  if (!firstKey) {
    return false;
  }
  const firstValue = valuesByKey[firstKey];
  for (const keyId of iterator) {
    if (valuesByKey[keyId] !== firstValue) {
      return true;
    }
  }
  return false;
}
export function equalSets(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  if (left.size !== right.size) {
    return false;
  }
  for (const item of left) {
    if (!right.has(item)) {
      return false;
    }
  }
  return true;
}
export function countMatchingKeys<T>(
  valuesByKey: Record<string, T>,
  predicate: (value: T) => boolean,
  keyIds: readonly string[]
) {
  let count = 0;
  for (const keyId of keyIds) {
    if (predicate(valuesByKey[keyId])) {
      count += 1;
    }
  }
  return count;
}
export function summarizeKeyGroup(
  selectedKeys: Set<string>,
  keyLabelById: ReadonlyMap<string, string>,
  totalKeyCount: number
) {
  if (selectedKeys.size === 0) {
    return 'Select keys on the keyboard';
  }
  if (selectedKeys.size === totalKeyCount) {
    return `All keys (${selectedKeys.size})`;
  }
  if (selectedKeys.size === 1) {
    const keyId = Array.from(selectedKeys)[0];
    return keyLabelById.get(keyId) ?? keyId;
  }
  return `${selectedKeys.size} keys selected`;
}

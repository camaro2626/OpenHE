import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { RangeControl } from '../app/components/RangeControl';
import { Toggle } from '../app/components/Toggle';
import type { UiKeycode } from '../drivers/keycodes';
import type {
  AdvancedKey,
  AdvancedKeyKind,
  DksAction,
  AdvancedKeyLimits,
  KeyboardDriver,
  MacroMode,
  MacroStep
} from '../drivers/types';
import { MACRO_LIBRARY_EVENT, loadMacroLibrary, type MacroDefinition } from '../state/macros';
import { macroAdvancedKey, macroToSteps, nameMacros } from './macroSteps';
import Hero68Preview from '../components/Hero68Preview';
import type { HeroDeviceModelId } from '../keyboard/devices';
import type { AdvancedBinding } from '../protocol/hero68/advanced';
import { indexOfKeyId, keyIdOf, layerName } from './boardModel';
import { KeycodePicker } from './KeycodePicker';
import { keyLabel } from './RemapPage';
import { SaveBar } from './SaveBar';

type EditableKind = AdvancedKeyKind;

const KINDS: Record<EditableKind, { title: string; short: string; blurb: string }> = {
  nullBind: {
    title: 'Null bind (SOCD)',
    short: 'NB',
    blurb:
      'Two keys that cancel each other, like A and D for strafing. Pick which one wins when both are down.'
  },
  dynamicKeystroke: {
    title: 'Dynamic keystroke',
    short: 'DKS',
    blurb: 'Up to four keycodes, each pressed, tapped or released at four points of one keystroke.'
  },
  tapHold: {
    title: 'Tap-hold',
    short: 'TH',
    blurb: 'One keycode on a tap, another while held (e.g. Esc on tap, Ctrl on hold).'
  },
  toggle: {
    title: 'Toggle',
    short: 'TG',
    blurb:
      'A tap latches the key down, the next tap releases it. Held longer, it acts as a normal key.'
  },
  macro: {
    title: 'Macro',
    short: 'M',
    blurb: 'Plays a macro from your library (Macros page) when the key is pressed.'
  }
};

const MACRO_MODES: Array<{ value: MacroMode; label: string }> = [
  { value: 'once', label: 'Play once' },
  { value: 'repeat', label: 'Repeat a number of times' },
  { value: 'hold', label: 'Repeat while held' },
  { value: 'toggle', label: 'Press to start, press again to stop' }
];
const STEP_LABEL: Record<MacroStep['action'], string> = { press: '↓', release: '↑', tap: '↕' };

const NB_BEHAVIORS: Array<{
  value: Extract<AdvancedKey, { kind: 'nullBind' }>['behavior'];
  label: string;
}> = [
  { value: 'last', label: 'Last pressed wins' },
  { value: 'primary', label: 'First key wins' },
  { value: 'secondary', label: 'Second key wins' },
  { value: 'neutral', label: 'Neither (both released)' },
  { value: 'distance', label: 'Deeper press wins' }
];

const DKS_STAGES = ['Press', 'Bottom out', 'Release from bottom', 'Release'] as const;
const DKS_CYCLE: DksAction[] = ['hold', 'press', 'tap', 'release'];
const DKS_LABEL: Record<DksAction, string> = {
  hold: '—',
  press: 'Press',
  tap: 'Tap',
  release: 'Release'
};

function fresh(
  kind: EditableKind,
  layer: number,
  key: number,
  bindings: number,
  travelMm: number,
  limits: AdvancedKeyLimits = {}
): AdvancedKey {
  switch (kind) {
    case 'nullBind':
      return {
        kind,
        layer,
        key,
        secondaryKey: key,
        behavior: limits.nullBindBehaviors?.[0] ?? 'last',
        bottomOutMm: 0
      };
    case 'dynamicKeystroke':
      return {
        kind,
        layer,
        key,
        keycodes: Array(bindings).fill(0),
        actions: Array.from(
          { length: bindings },
          () => ['hold', 'hold', 'hold', 'hold'] as [DksAction, DksAction, DksAction, DksAction]
        ),
        bottomOutMm: Math.round(travelMm * 0.85 * 10) / 10,
        ...(limits.dksPressPoint ? { pressMm: Math.round(travelMm * 0.2 * 10) / 10 } : {})
      };
    case 'tapHold':
      return {
        kind,
        layer,
        key,
        tap: 0,
        hold: 0,
        tappingTermMs: limits.tapHoldTermMs ? 300 : 200,
        holdOnOtherKeyPress: false
      };
    case 'toggle':
      return { kind, layer, key, keycode: 0, tappingTermMs: limits.toggleTermFixedMs ?? 200 };
    case 'macro':
      return { kind, layer, key, steps: [], mode: 'once', repeat: 1 };
  }
}

/** Keys an advanced key occupies on its layer. */
function keysOf(ak: AdvancedKey): number[] {
  return ak.kind === 'nullBind' ? [ak.key, ak.secondaryKey] : [ak.key];
}

/** What is wrong with an entry, or null. */
/** One tap, or one press with an optional later release, and nothing else. */
function oneAction(row: readonly DksAction[]): boolean {
  const acts = row.map((a, i) => ({ a, i })).filter(({ a }) => a !== 'hold');
  if (acts.length === 0) return true;
  if (acts.length === 1) return acts[0].a === 'tap' || acts[0].a === 'press';
  return acts.length === 2 && acts[0].a === 'press' && acts[1].a === 'release';
}

function problem(
  ak: AdvancedKey,
  all: readonly AdvancedKey[],
  self: number,
  limits: AdvancedKeyLimits = {}
): string | null {
  if (
    ak.kind === 'dynamicKeystroke' &&
    limits.dksOneActionPerKeycode &&
    ak.actions.some((row, i) => ak.keycodes[i] && !oneAction(row))
  )
    return 'On this board each keycode does one Tap, or one Press with an optional later Release.';
  if (ak.kind === 'dynamicKeystroke' && ak.pressMm !== undefined && ak.pressMm >= ak.bottomOutMm)
    return 'The first point must be above the second point.';
  if (ak.kind !== 'macro' && ak.layer !== 0 && limits.baseLayerOnly?.includes(ak.kind))
    return 'On this board this kind of key works on the base layer only.';
  if (ak.kind === 'nullBind' && ak.secondaryKey === ak.key) return 'Pick a second key.';
  if (ak.kind === 'dynamicKeystroke' && !ak.keycodes.some(k => k !== 0))
    return 'Bind at least one keycode.';
  if (ak.kind === 'tapHold' && (ak.tap === 0 || ak.hold === 0))
    return 'Pick both a tap and a hold keycode.';
  if (ak.kind === 'toggle' && ak.keycode === 0) return 'Pick a keycode.';
  if (ak.kind === 'macro' && ak.steps.length === 0) return 'Pick a macro from your library.';
  const mine = keysOf(ak);
  const clash = all.some(
    (o, i) => i !== self && o.layer === ak.layer && keysOf(o).some(k => mine.includes(k))
  );
  return clash ? 'Another advanced key already uses this key on this layer.' : null;
}

/** The saved macro library; an unreadable one counts as empty. */
function readLibrary(): MacroDefinition[] {
  try {
    return loadMacroLibrary();
  } catch {
    return [];
  }
}

type Target =
  | { field: 'key' | 'secondaryKey' }
  | { field: 'keycode'; slot: 'tap' | 'hold' | 'toggle' | number };

export function AdvancedKeysPage({
  driver,
  model,
  profile,
  busy,
  run
}: {
  driver: KeyboardDriver;
  model: HeroDeviceModelId;
  profile: number;
  busy: boolean;
  run: (label: string, task: () => Promise<void>) => Promise<boolean>;
}) {
  const caps = driver.capabilities;
  const kinds = caps.advancedKeys.filter(k => k !== 'macro' || caps.macros);
  const limits: AdvancedKeyLimits = caps.advancedKeyLimits ?? {};
  const [library, setLibrary] = useState<MacroDefinition[]>(readLibrary);
  useEffect(() => {
    const reload = () => setLibrary(readLibrary());
    window.addEventListener(MACRO_LIBRARY_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener(MACRO_LIBRARY_EVENT, reload);
      window.removeEventListener('storage', reload);
    };
  }, []);
  const [saved, setSaved] = useState<AdvancedKey[] | null>(null);
  const [draft, setDraft] = useState<AdvancedKey[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [target, setTarget] = useState<Target>({ field: 'key' });
  const [layer, setLayer] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setSaved(null);
    setDraft(null);
    setEditing(null);
    setLoadError(null);
    driver
      .getAdvancedKeys?.(profile)
      .then(read => {
        if (!live) return;
        const list = nameMacros(read, readLibrary());
        setSaved(list);
        setDraft(list.map(k => structuredClone(k)));
      })
      .catch(err => live && setLoadError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [driver, profile]);

  const dirty = useMemo(
    () => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved),
    [draft, saved]
  );
  const current = editing !== null ? draft?.[editing] : undefined;
  const label = (i: number) => driver.layout.keys[i]?.label || `Key ${i}`;

  if (!driver.getAdvancedKeys)
    return <div className="drv-notice">This board has no advanced keys.</div>;
  if (loadError) return <div className="drv-notice is-error">{loadError}</div>;
  if (!draft) return <div className="drv-notice">Reading advanced keys…</div>;

  const onLayer = draft.map((ak, i) => ({ ak, i })).filter(({ ak }) => ak.layer === layer);
  const badge = new Map<number, string>();
  for (const { ak } of onLayer) {
    const short = KINDS[ak.kind].short;
    for (const k of keysOf(ak)) badge.set(k, short);
  }
  const errors = draft.map((ak, i) => problem(ak, draft, i, limits));
  const writable = caps.writable.advancedKeys;

  const update = (fn: (ak: AdvancedKey) => AdvancedKey) =>
    setDraft(d => (d && editing !== null ? d.map((ak, i) => (i === editing ? fn(ak) : ak)) : d));

  const add = (kind: EditableKind) => {
    const free = driver.layout.keys.find(k => !badge.has(k.index))?.index ?? 0;
    const next = fresh(kind, layer, free, caps.dynamicKeystrokeBindings, caps.travelMm, limits);
    setDraft(d => (d ? [...d, next] : d));
    setEditing(draft.length);
    setTarget({ field: 'key' });
  };

  const onBoardClick = (index: number) => {
    if (!current) {
      const hit = onLayer.find(({ ak }) => keysOf(ak).includes(index));
      if (hit) {
        setEditing(hit.i);
        setTarget({ field: 'key' });
      }
      return;
    }
    if (target.field === 'key' || target.field === 'secondaryKey') {
      const field = target.field;
      update(ak => ({ ...ak, [field]: index }) as AdvancedKey);
      if (current.kind === 'nullBind' && field === 'key') setTarget({ field: 'secondaryKey' });
    }
  };

  const pickedKeycode = (v: UiKeycode) => {
    if (target.field !== 'keycode') return;
    const slot = target.slot;
    update(ak => {
      if (ak.kind === 'tapHold' && (slot === 'tap' || slot === 'hold')) return { ...ak, [slot]: v };
      if (ak.kind === 'toggle' && slot === 'toggle') return { ...ak, keycode: v };
      if (ak.kind === 'dynamicKeystroke' && typeof slot === 'number') {
        const keycodes = [...ak.keycodes];
        keycodes[slot] = v;
        return { ...ak, keycodes };
      }
      return ak;
    });
  };

  const keycodeButton = (
    slot: 'tap' | 'hold' | 'toggle' | number,
    value: UiKeycode,
    title: string
  ) => {
    const active = target.field === 'keycode' && target.slot === slot;
    return (
      <button
        type="button"
        className={`drv-slot${active ? ' is-active' : ''}`}
        onClick={() => setTarget({ field: 'keycode', slot })}
      >
        <small>{title}</small>
        <b>{value ? keyLabel(driver, value, false) : 'Pick…'}</b>
      </button>
    );
  };

  const keyButton = (field: 'key' | 'secondaryKey', value: number, title: string) => {
    const active = target.field === field;
    return (
      <button
        type="button"
        className={`drv-slot${active ? ' is-active' : ''}`}
        onClick={() => setTarget({ field })}
      >
        <small>{title}</small>
        <b>{label(value)}</b>
      </button>
    );
  };

  const highlighted = new Set<number>(current ? keysOf(current) : []);
  // OpenAula's icons on the keys of this layer's advanced keys (this page only)
  const ICON_KIND: Record<AdvancedKey['kind'], string> = {
    nullBind: 'SOCD',
    dynamicKeystroke: 'DKS',
    tapHold: 'MT',
    toggle: 'TGL',
    macro: 'MACRO'
  };
  const bindings: AdvancedBinding[] = onLayer.map(({ ak, i }) => ({
    id: `ak${i}`,
    kind: ICON_KIND[ak.kind] as AdvancedBinding['kind'],
    keys: keysOf(ak).map(keyIdOf),
    actions: [],
    thresholds: [],
    states: [],
    delay: 0,
    mode: 0
  }));
  const step = Math.max(caps.travelStepMm, 0.05);

  return (
    <div className="drv-page">
      {caps.layers > 1 && (
        <div className="drv-tabs">
          {Array.from({ length: caps.layers }, (_, i) => (
            <button
              type="button"
              key={i}
              className={`drv-tab${i === layer ? ' is-active' : ''}`}
              onClick={() => {
                setLayer(i);
                setEditing(null);
              }}
            >
              {layerName(driver.id, i)}
            </button>
          ))}
        </div>
      )}
      <section className="keyboard-stage drv-stage">
        <Hero68Preview
          model={model}
          selectedKeys={new Set([...highlighted].map(keyIdOf))}
          onToggleKey={keyId => onBoardClick(indexOfKeyId(keyId))}
          advancedBindings={bindings}
        />
      </section>
      <div className="drv-ak">
        <section className="drv-panel drv-ak-list">
          <h3>
            Advanced keys
            <small className="drv-muted">
              {draft.length} / {caps.maxAdvancedKeys}
            </small>
          </h3>
          {onLayer.length === 0 && <p className="drv-muted">None on this layer yet.</p>}
          {onLayer.map(({ ak, i }) => (
            <div
              key={i}
              className={`drv-ak-row${editing === i ? ' is-active' : ''}${errors[i] ? ' has-error' : ''}`}
            >
              <button
                type="button"
                className="drv-ak-row-main"
                onClick={() => setEditing(editing === i ? null : i)}
              >
                <b>{ak.kind === 'macro' ? (ak.name ?? 'Macro') : KINDS[ak.kind].title}</b>
                <small>
                  {keysOf(ak)
                    .filter((k, n, all) => all.indexOf(k) === n)
                    .map(label)
                    .join(' + ')}
                </small>
              </button>
              <button
                type="button"
                className="ghost-button"
                aria-label="Remove"
                onClick={() => {
                  setDraft(d => d && d.filter((_, j) => j !== i));
                  setEditing(null);
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <div className="drv-ak-add">
            {kinds
              .filter(kind => layer === 0 || !limits.baseLayerOnly?.includes(kind))
              .map(kind => (
                <button
                  type="button"
                  key={kind}
                  className="secondary-button"
                  disabled={draft.length >= caps.maxAdvancedKeys || busy}
                  onClick={() => add(kind)}
                >
                  <Plus size={14} /> {KINDS[kind].title}
                </button>
              ))}
          </div>
        </section>

        <section className="drv-panel drv-ak-editor">
          {!current ? (
            <p className="drv-muted">Add an advanced key, or click one on the board to edit it.</p>
          ) : (
            <>
              <h3>{KINDS[current.kind].title}</h3>
              <p className="drv-muted">{KINDS[current.kind].blurb}</p>
              {editing !== null && errors[editing] && (
                <div className="drv-notice is-error">{errors[editing]}</div>
              )}

              {current.kind === 'nullBind' && (
                <>
                  <div className="drv-slots">
                    {keyButton('key', current.key, 'First key')}
                    {keyButton('secondaryKey', current.secondaryKey, 'Second key')}
                  </div>
                  <p className="drv-muted">Select a slot, then click the key on the board.</p>
                  <label className="drv-field">
                    <span>When both are down</span>
                    <select
                      className="drv-select"
                      value={current.behavior}
                      onChange={e =>
                        update(ak => ({
                          ...ak,
                          behavior: e.target.value as typeof current.behavior
                        }))
                      }
                    >
                      {NB_BEHAVIORS.filter(
                        b => !limits.nullBindBehaviors || limits.nullBindBehaviors.includes(b.value)
                      ).map(b => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {limits.nullBindBottomOut !== false && (
                    <div className="drv-field drv-field-row">
                      <span>Both register when both are bottomed out</span>
                      <Toggle
                        label="Bottom-out override"
                        checked={current.bottomOutMm > 0}
                        onChange={on =>
                          update(ak => ({
                            ...ak,
                            bottomOutMm: on ? Math.round(caps.travelMm * 0.85 * 10) / 10 : 0
                          }))
                        }
                      />
                    </div>
                  )}
                  {current.bottomOutMm > 0 && limits.nullBindBottomOut !== false && (
                    <RangeControl
                      value={current.bottomOutMm}
                      min={step}
                      max={caps.travelMm}
                      step={step}
                      suffix="mm"
                      onChange={v => update(ak => ({ ...ak, bottomOutMm: v }))}
                    />
                  )}
                </>
              )}

              {current.kind === 'dynamicKeystroke' && (
                <>
                  <div className="drv-slots">{keyButton('key', current.key, 'Key')}</div>
                  <div className="drv-dks">
                    <span />
                    {DKS_STAGES.map(s => (
                      <small key={s}>{s}</small>
                    ))}
                    {current.keycodes.map((kc, row) => (
                      <div className="drv-dks-row" key={row}>
                        {keycodeButton(row, kc, `Keycode ${row + 1}`)}
                        {current.actions[row].map((act, stage) => (
                          <button
                            type="button"
                            key={stage}
                            className={`drv-dks-cell is-${act}`}
                            disabled={!kc}
                            onClick={() =>
                              update(ak => {
                                if (ak.kind !== 'dynamicKeystroke') return ak;
                                const actions = ak.actions.map(a => [...a] as typeof a);
                                actions[row][stage] =
                                  DKS_CYCLE[(DKS_CYCLE.indexOf(act) + 1) % DKS_CYCLE.length];
                                return { ...ak, actions };
                              })
                            }
                          >
                            {DKS_LABEL[act]}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                  <p className="drv-muted">
                    Click a cell to cycle: — (no change), Press, Tap, Release.
                    {limits.dksOneActionPerKeycode &&
                      ' On this board each keycode does one Tap, or one Press and a later Release.'}
                  </p>
                  {current.pressMm !== undefined && (
                    <div className="drv-field">
                      <span>First point</span>
                      <RangeControl
                        value={current.pressMm}
                        min={step}
                        max={caps.travelMm}
                        step={step}
                        suffix="mm"
                        onChange={v =>
                          update(ak =>
                            ak.kind === 'dynamicKeystroke' ? { ...ak, pressMm: v } : ak
                          )
                        }
                      />
                    </div>
                  )}
                  <div className="drv-field">
                    <span>
                      {current.pressMm !== undefined ? 'Second point' : 'Bottom-out point'}
                      {limits.dksBottomOutIsActuation && (
                        <small className="drv-muted">
                          {' '}
                          (also this key's actuation point on this board)
                        </small>
                      )}
                    </span>
                    <RangeControl
                      value={current.bottomOutMm}
                      min={step}
                      max={caps.travelMm}
                      step={step}
                      suffix="mm"
                      onChange={v => update(ak => ({ ...ak, bottomOutMm: v }))}
                    />
                  </div>
                </>
              )}

              {current.kind === 'tapHold' && (
                <>
                  <div className="drv-slots">
                    {keyButton('key', current.key, 'Key')}
                    {keycodeButton('tap', current.tap, 'On tap')}
                    {keycodeButton('hold', current.hold, 'On hold')}
                  </div>
                  <TermField
                    value={current.tappingTermMs}
                    range={limits.tapHoldTermMs}
                    label={limits.tapHoldTermMs ? 'Hold time' : undefined}
                    onChange={v => update(ak => ({ ...ak, tappingTermMs: v }))}
                  />
                  {limits.holdOnOtherKeyPress !== false && (
                    <div className="drv-field drv-field-row">
                      <span>Hold as soon as another key is pressed</span>
                      <Toggle
                        label="Hold on other key press"
                        checked={current.holdOnOtherKeyPress}
                        onChange={on =>
                          update(ak =>
                            ak.kind === 'tapHold' ? { ...ak, holdOnOtherKeyPress: on } : ak
                          )
                        }
                      />
                    </div>
                  )}
                </>
              )}

              {current.kind === 'toggle' && (
                <>
                  <div className="drv-slots">
                    {keyButton('key', current.key, 'Key')}
                    {keycodeButton('toggle', current.keycode, 'Keycode')}
                  </div>
                  {limits.toggleTermFixedMs !== undefined ? (
                    <p className="drv-muted">
                      Held longer than {limits.toggleTermFixedMs} ms it acts as a normal key (set by
                      the firmware).
                    </p>
                  ) : (
                    <TermField
                      value={current.tappingTermMs}
                      onChange={v => update(ak => ({ ...ak, tappingTermMs: v }))}
                    />
                  )}
                  {limits.toggleRepeat && (
                    <div className="drv-field drv-field-row">
                      <span>Repeat the key while it is latched</span>
                      <Toggle
                        label="Repeating toggle"
                        checked={!!current.repeating}
                        onChange={on =>
                          update(ak => (ak.kind === 'toggle' ? { ...ak, repeating: on } : ak))
                        }
                      />
                    </div>
                  )}
                </>
              )}

              {current.kind === 'macro' && (
                <>
                  <div className="drv-slots">{keyButton('key', current.key, 'Key')}</div>
                  <label className="drv-field">
                    <span>Macro</span>
                    <select
                      className="drv-select"
                      value={library.find(m => m.name === current.name)?.id ?? ''}
                      onChange={e => {
                        const macro = library.find(m => m.id === e.target.value);
                        if (macro) update(ak => macroAdvancedKey(macro, ak.layer, ak.key));
                      }}
                    >
                      <option value="" disabled>
                        {library.length
                          ? current.steps.length
                            ? `${current.name ?? 'Macro on the keyboard'} (not in library)`
                            : 'Choose a saved macro…'
                          : 'No saved macros yet (Macros page)'}
                      </option>
                      {library.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(() => {
                    const lib = library.find(m => m.name === current.name);
                    const unknown = lib ? macroToSteps(lib).unknown : [];
                    return unknown.length ? (
                      <div className="drv-notice">
                        Left out, this keyboard cannot send: {unknown.join(', ')}
                      </div>
                    ) : null;
                  })()}
                  <label className="drv-field">
                    <span>Playback</span>
                    <select
                      className="drv-select"
                      value={current.mode}
                      onChange={e => update(ak => ({ ...ak, mode: e.target.value as MacroMode }))}
                    >
                      {MACRO_MODES.map(m => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {current.mode === 'repeat' && (
                    <label className="drv-field">
                      <span>Times</span>
                      <span className="drv-term">
                        <input
                          type="range"
                          min={1}
                          max={255}
                          value={current.repeat}
                          onChange={e =>
                            update(ak =>
                              ak.kind === 'macro' ? { ...ak, repeat: Number(e.target.value) } : ak
                            )
                          }
                        />
                        <b>{current.repeat}×</b>
                      </span>
                    </label>
                  )}
                  {current.steps.length > 0 && (
                    <div className="drv-macro-steps" aria-label="Macro steps">
                      {current.steps.map((step, n) => (
                        <span key={n} className="drv-macro-step">
                          <b>
                            {STEP_LABEL[step.action]} {keyLabel(driver, step.keycode, false)}
                          </b>
                          {step.delayMs > 0 && <small>{step.delayMs} ms</small>}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="drv-muted">
                    {current.steps.length} step{current.steps.length === 1 ? '' : 's'}. Held keys
                    are let go at the end of each play.
                  </p>
                </>
              )}

              {target.field === 'keycode' && (
                <div className="drv-picker">
                  <KeycodePicker driver={driver} onPick={pickedKeycode} exclude={['mouse']} />
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {!writable && (
        <div className="drv-notice">This board's advanced keys can be read but not written.</div>
      )}
      <SaveBar
        dirty={dirty}
        busy={busy}
        canSave={writable && !errors.some(Boolean)}
        title={errors.some(Boolean) ? 'Fix the highlighted advanced keys first' : undefined}
        onDiscard={() => {
          setDraft(saved!.map(k => structuredClone(k)));
          setEditing(null);
        }}
        onSave={async () => {
          const next = draft;
          const ok = await run('Writing advanced keys', () =>
            driver.setAdvancedKeys!(profile, next)
          );
          if (ok) setSaved(next.map(k => structuredClone(k)));
        }}
      />
    </div>
  );
}

function TermField({
  value,
  onChange,
  range = { min: 50, max: 1000, step: 10 },
  label = 'Tapping term'
}: {
  value: number;
  onChange: (v: number) => void;
  range?: { min: number; max: number; step: number };
  label?: string;
}) {
  return (
    <label className="drv-field">
      <span>{label}</span>
      <span className="drv-term">
        <input
          type="range"
          min={range.min}
          max={range.max}
          step={range.step}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
        />
        <b>{value} ms</b>
      </span>
    </label>
  );
}

import { useEffect, useState } from 'react';
import type * as React from 'react';
import {
  clampNumber,
  defaultDragStep,
  formatMillimeters,
  RAPID_TRIGGER_VALUES_XS,
  snapToAllowedValue,
  snapToStep
} from '../helpers';
import { useSliderPointerDrag } from './useSliderPointerDrag';

function RangeControl({
  value,
  min,
  max,
  step,
  dragStep,
  suffix,
  allowedValues,
  disabled = false,
  recommendedValue,
  mixed = false,
  mixedPlaceholder = 'Mixed',
  onChange
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  dragStep?: number;
  suffix: string;
  allowedValues?: readonly number[];
  disabled?: boolean;
  recommendedValue?: number;
  mixed?: boolean;
  mixedPlaceholder?: string;
  onChange: (value: number) => void;
}) {
  // Only use 0.005 mm discrete table when step explicitly allows 5 µm resolution (HERO 68 XS).
  // Non-XS keyboards (step = 0.01) must clamp at 0.01 mm and round .xx5 inputs to 0.01 mm steps.
  const resolvedAllowedValues =
    allowedValues?.length && step <= 0.005 && allowedValues.length < 680
      ? RAPID_TRIGGER_VALUES_XS
      : allowedValues;
  const hasAllowedValues = Boolean(resolvedAllowedValues?.length);
  const effectiveValue = hasAllowedValues
    ? snapToAllowedValue(
        clampNumber(
          value,
          resolvedAllowedValues![0],
          resolvedAllowedValues![resolvedAllowedValues!.length - 1]
        ),
        resolvedAllowedValues!
      )
    : snapToStep(value, min, max, step);
  const minAllowed = hasAllowedValues ? resolvedAllowedValues![0] : min;
  const maxAllowed = hasAllowedValues
    ? resolvedAllowedValues![resolvedAllowedValues!.length - 1]
    : max;
  const stepAllowed = hasAllowedValues
    ? resolvedAllowedValues!.length > 1
      ? Number((resolvedAllowedValues![1] - resolvedAllowedValues![0]).toFixed(3))
      : 0.005
    : step;
  const discreteIndex = hasAllowedValues
    ? resolvedAllowedValues!.reduce(
        (bestIndex, candidate, index) =>
          Math.abs(Math.round(candidate * 1000) - Math.round(effectiveValue * 1000)) <
          Math.abs(
            Math.round(resolvedAllowedValues![bestIndex] * 1000) - Math.round(effectiveValue * 1000)
          )
            ? index
            : bestIndex,
        0
      )
    : 0;
  const pct = hasAllowedValues
    ? (discreteIndex / Math.max(1, resolvedAllowedValues!.length - 1)) * 100
    : ((effectiveValue - minAllowed) / (maxAllowed - minAllowed)) * 100;
  const recommendedPct =
    recommendedValue == null
      ? null
      : hasAllowedValues
        ? (resolvedAllowedValues!.reduce(
            (bestIndex, candidate, index) =>
              Math.abs(candidate - recommendedValue) <
              Math.abs(resolvedAllowedValues![bestIndex] - recommendedValue)
                ? index
                : bestIndex,
            0
          ) /
            Math.max(1, resolvedAllowedValues!.length - 1)) *
          100
        : ((recommendedValue - minAllowed) / (maxAllowed - minAllowed)) * 100;
  const [draftValue, setDraftValue] = useState(() =>
    mixed ? '' : formatMillimeters(effectiveValue, 2, stepAllowed)
  );

  useEffect(() => {
    setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, stepAllowed));
  }, [effectiveValue, mixed, stepAllowed]);

  const commitNumberInput = () => {
    const normalized = draftValue.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!normalized || Number.isNaN(parsed)) {
      setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, stepAllowed));
      return;
    }
    const committed =
      hasAllowedValues && resolvedAllowedValues?.length
        ? snapToAllowedValue(
            clampNumber(
              parsed,
              resolvedAllowedValues[0],
              resolvedAllowedValues[resolvedAllowedValues.length - 1]
            ),
            resolvedAllowedValues
          )
        : snapToStep(parsed, min, max, step);
    onChange(committed);
    setDraftValue(formatMillimeters(committed, 2, stepAllowed));
  };

  const commitSliderValue = (nextVal: number) => {
    onChange(nextVal);
    setDraftValue(formatMillimeters(nextVal, 2, stepAllowed));
  };

  const fineScale = hasAllowedValues
    ? ({ kind: 'discrete', values: resolvedAllowedValues! } as const)
    : ({ kind: 'continuous', min: minAllowed, max: maxAllowed, step } as const);
  const drag = hasAllowedValues ? dragStep : defaultDragStep(stepAllowed, dragStep);
  const dragScale =
    drag != null && drag > stepAllowed
      ? hasAllowedValues
        ? ({
            kind: 'discrete',
            values: resolvedAllowedValues!.filter(
              (v, index) => index === 0 || Math.round(v * 1000) % Math.round(drag * 1000) === 0
            )
          } as const)
        : ({ kind: 'continuous', min: minAllowed, max: maxAllowed, step: drag } as const)
      : undefined;

  const pointerHandlers = useSliderPointerDrag({
    disabled,
    currentValue: effectiveValue,
    currentRatio: pct / 100,
    fineScale,
    dragScale,
    getTrackAxis: input => {
      const rect = input.getBoundingClientRect();
      const thumbInsetPx = rect.width > 32 ? 8 : 0;
      return {
        trackStartPx: rect.left + thumbInsetPx,
        trackSpanPx: Math.max(1, rect.width - thumbInsetPx * 2),
        direction: 1
      };
    },
    getCoord: e => e.clientX,
    onCommitValue: commitSliderValue
  });

  const isWideValue = draftValue.length >= 5;

  return (
    <div
      className={`range-wrap ${disabled ? 'is-disabled' : ''} ${mixed ? 'is-mixed' : ''} ${mixed && mixedPlaceholder !== '—' ? 'has-mixed-label' : ''} ${isWideValue ? 'has-wide-value' : ''}`}
    >
      <div className="range-slider-shell">
        {recommendedPct != null && (
          <span
            className="recommend-marker"
            style={{ left: `${recommendedPct}%` }}
            aria-hidden="true"
          />
        )}
        <input
          type="range"
          min={hasAllowedValues ? 0 : minAllowed}
          max={hasAllowedValues ? resolvedAllowedValues!.length - 1 : maxAllowed}
          step={hasAllowedValues ? 1 : step}
          value={hasAllowedValues ? discreteIndex : effectiveValue}
          disabled={disabled}
          style={{ '--range-progress': `${pct}%`, touchAction: 'none' } as React.CSSProperties}
          {...pointerHandlers}
          onChange={e => {
            if (hasAllowedValues) {
              const index = clampNumber(
                Math.round(Number(e.target.value)),
                0,
                resolvedAllowedValues!.length - 1
              );
              commitSliderValue(resolvedAllowedValues![index]);
              return;
            }
            const nextVal = snapToStep(Number(e.target.value), minAllowed, maxAllowed, step);
            commitSliderValue(nextVal);
          }}
        />
      </div>
      <div className="value-readout">
        <label className={`value-pill value-pill-input ${isWideValue ? 'is-wide' : ''}`}>
          {mixed && !draftValue && <span className="mixed-value-label">{mixedPlaceholder}</span>}
          <input
            type="text"
            inputMode="decimal"
            value={draftValue}
            aria-label={mixed ? 'Value input, mixed values' : 'Value input'}
            disabled={disabled}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setDraftValue(e.target.value)}
            onBlur={commitNumberInput}
            onKeyDown={e => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const delta = e.key === 'ArrowUp' ? 1 : -1;
                if (hasAllowedValues) {
                  const parsed = Number(draftValue.trim().replace(',', '.'));
                  const baseValue = Number.isFinite(parsed)
                    ? snapToAllowedValue(
                        clampNumber(
                          parsed,
                          resolvedAllowedValues![0],
                          resolvedAllowedValues![resolvedAllowedValues!.length - 1]
                        ),
                        resolvedAllowedValues!
                      )
                    : effectiveValue;
                  const baseIndex = resolvedAllowedValues!.reduce(
                    (bestIndex, candidate, index) =>
                      Math.abs(Math.round(candidate * 1000) - Math.round(baseValue * 1000)) <
                      Math.abs(
                        Math.round(resolvedAllowedValues![bestIndex] * 1000) -
                          Math.round(baseValue * 1000)
                      )
                        ? index
                        : bestIndex,
                    0
                  );
                  const nextIndex = clampNumber(
                    baseIndex + delta,
                    0,
                    resolvedAllowedValues!.length - 1
                  );
                  const nextValue = resolvedAllowedValues![nextIndex];
                  setDraftValue(formatMillimeters(nextValue, 2, stepAllowed));
                  onChange(nextValue);
                } else {
                  const parsed = Number(draftValue.trim().replace(',', '.'));
                  const baseValue = Number.isFinite(parsed) ? parsed : effectiveValue;
                  const nextValue = snapToStep(
                    baseValue + delta * stepAllowed,
                    min,
                    max,
                    stepAllowed
                  );
                  setDraftValue(formatMillimeters(nextValue, 2, stepAllowed));
                  onChange(nextValue);
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                commitNumberInput();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, stepAllowed));
                e.currentTarget.blur();
              }
            }}
          />
        </label>
        <span className="value-suffix">{suffix}</span>
      </div>
    </div>
  );
}

export { RangeControl };

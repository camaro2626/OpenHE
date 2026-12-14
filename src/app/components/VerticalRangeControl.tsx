import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import type { ReactNode } from 'react';
import { defaultDragStep, formatMillimeters, snapToStep } from '../helpers';
import { useSliderPointerDrag } from './useSliderPointerDrag';

function VerticalRangeControl({
  value,
  min,
  max,
  step,
  dragStep,
  suffix,
  disabled = false,
  direction = 'bottom',
  mixed = false,
  mixedPlaceholder = 'Mixed',
  readout = 'right',
  caption,
  aside,
  limit,
  onChange
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  dragStep?: number;
  suffix: string;
  disabled?: boolean;
  direction?: 'top' | 'bottom';
  mixed?: boolean;
  mixedPlaceholder?: string;
  /** Which side the number box sits on. */
  readout?: 'left' | 'right';
  /** A small label above the number box. */
  caption?: ReactNode;
  /** Shown between the number box and the track (e.g. the scale's ends). */
  aside?: ReactNode;
  /**
   * The deepest value allowed, when it is short of `max`: the track keeps
   * the full min..max scale (so it lines up with another slider), the value
   * stops here, and a tick marks it.
   */
  limit?: number;
  onChange: (value: number) => void;
}) {
  const effectiveStep = step;
  const top = limit !== undefined ? Math.max(min, Math.min(max, limit)) : max;
  const clampValue = (v: number) => snapToStep(Math.min(v, top), min, top, effectiveStep);
  const effectiveValue = clampValue(value);
  const pct = ((effectiveValue - min) / (max - min)) * 100;
  const markerStyle = direction === 'bottom' ? { bottom: `${pct}%` } : { top: `${pct}%` };
  const fillStyle =
    direction === 'bottom'
      ? { height: `${pct}%`, bottom: 0, top: 'auto' }
      : { height: `${pct}%`, top: 0, bottom: 'auto' };
  const [draftValue, setDraftValue] = useState(() =>
    mixed ? '' : formatMillimeters(effectiveValue, 2, step)
  );
  const meterTrackRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, step));
  }, [effectiveValue, mixed, step]);

  const commitSliderValue = (raw: number) => {
    const nextVal = clampValue(raw);
    onChange(nextVal);
    setDraftValue(formatMillimeters(nextVal, 2, step));
  };

  const fineScale = { kind: 'continuous' as const, min, max, step: effectiveStep };
  const drag = defaultDragStep(effectiveStep, dragStep);
  const dragScale =
    drag != null && drag > effectiveStep
      ? { kind: 'continuous' as const, min, max, step: drag }
      : undefined;

  const pointerHandlers = useSliderPointerDrag({
    disabled,
    currentValue: effectiveValue,
    currentRatio: pct / 100,
    fineScale,
    dragScale,
    getTrackAxis: input => {
      const rect =
        meterTrackRef.current?.getBoundingClientRect() ??
        input.parentElement?.getBoundingClientRect() ??
        input.getBoundingClientRect();
      return {
        trackStartPx: rect.top,
        trackSpanPx: Math.max(1, rect.height),
        direction: direction === 'top' ? 1 : -1
      };
    },
    getCoord: e => e.clientY,
    onCommitValue: commitSliderValue
  });

  const commitNumberInput = () => {
    const normalized = draftValue.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!normalized || Number.isNaN(parsed)) {
      setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, step));
      return;
    }
    const committed = clampValue(parsed);
    onChange(committed);
    setDraftValue(formatMillimeters(committed, 2, step));
  };

  const isWideValue = draftValue.length >= 5;

  const trackEl = (
    <>
      <span className="vertical-range-shell">
        <input
          className="vertical-range-input"
          type="range"
          min={min}
          max={max}
          step={effectiveStep}
          value={effectiveValue}
          disabled={disabled}
          aria-label="Vertical value"
          style={{ touchAction: 'none' }}
          {...pointerHandlers}
          onChange={e => {
            commitSliderValue(Number(e.target.value));
          }}
        />
        <span ref={meterTrackRef} className="meter-track" aria-hidden="true">
          <span className="meter-fill" style={fillStyle as React.CSSProperties} />
          <span className="meter-marker" style={markerStyle as React.CSSProperties} />
          {limit !== undefined && top < max && (
            <span
              className="meter-limit"
              style={
                (direction === 'bottom'
                  ? { bottom: `${((top - min) / (max - min)) * 100}%` }
                  : { top: `${((top - min) / (max - min)) * 100}%` }) as React.CSSProperties
              }
            />
          )}
        </span>
      </span>
    </>
  );
  const readoutCore = (
    <div className="meter-readout compact-meter-readout">
      <label
        className={`meter-value meter-value-input compact-meter-value ${isWideValue ? 'is-wide' : ''}`}
      >
        {mixed && !draftValue && <span className="mixed-value-label">{mixedPlaceholder}</span>}
        <input
          type="text"
          inputMode="decimal"
          value={draftValue}
          disabled={disabled}
          aria-label="Vertical value input"
          onFocus={e => e.currentTarget.select()}
          onChange={e => setDraftValue(e.target.value)}
          onBlur={commitNumberInput}
          onKeyDown={e => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const delta = e.key === 'ArrowUp' ? 1 : -1;
              const parsed = Number(draftValue.trim().replace(',', '.'));
              const baseValue = Number.isFinite(parsed) ? parsed : effectiveValue;
              const nextValue = clampValue(baseValue + delta * effectiveStep);
              setDraftValue(formatMillimeters(nextValue, 2, step));
              onChange(nextValue);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commitNumberInput();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraftValue(mixed ? '' : formatMillimeters(effectiveValue, 2, step));
              e.currentTarget.blur();
            }
          }}
        />
      </label>
      <b className="value-suffix">{suffix}</b>
    </div>
  );
  const readoutEl =
    caption !== undefined ? (
      <div className="meter-readout-wrap">
        <span className="meter-caption">{caption}</span>
        {readoutCore}
      </div>
    ) : (
      readoutCore
    );

  return (
    <div
      className={`vertical-meter ${readout === 'left' ? 'is-readout-left' : ''} ${disabled ? 'is-disabled' : ''} ${mixed ? 'is-mixed' : ''} ${mixed && mixedPlaceholder !== '—' ? 'has-mixed-label' : ''} ${direction === 'top' ? 'is-top-oriented' : ''} ${isWideValue ? 'has-wide-value' : ''}`}
    >
      {readout === 'left' ? (
        <>
          {readoutEl}
          {aside}
          {trackEl}
        </>
      ) : (
        <>
          {trackEl}
          {aside}
          {readoutEl}
        </>
      )}
    </div>
  );
}

export { VerticalRangeControl };

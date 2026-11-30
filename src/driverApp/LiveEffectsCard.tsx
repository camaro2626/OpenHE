/**
 * Live effects: animations computed here and streamed to the keyboard while
 * this page is open (`sendLiveFrame`). Nothing is stored; when they stop the
 * keyboard goes back to its own effect. The same frames feed the page's
 * preview, playing or not.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import RgbColorPicker from '../components/RgbColorPicker';
import type { KeyboardDriver } from '../drivers/types';
import type { LightingFrame } from '../keyboard/lightingPreviewBus';
import { keyIdOf } from './boardModel';
import {
  LIVE_EFFECTS,
  MAX_LIVE_COLORS,
  newMemory,
  renderFrame,
  renderStrip,
  type LiveEffectId,
  type LiveParams
} from './liveEffects';

const FRAME_MS = 33;
/** The preview is redrawn every other frame. */
const PREVIEW_EVERY = 2;
/** Key travel is read less often than frames are sent. */
const TRAVEL_MS = 50;
const STORE = 'openhe:live-effect';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const fromHex = (h: string) => parseInt(h.replace('#', ''), 16) & 0xffffff;

const PRESETS: ReadonlyArray<[string, number[]]> = [
  ['Ocean', [0x0040ff, 0x00c8ff, 0x00ffb0]],
  ['Sunset', [0xff5a00, 0xff2d78, 0x8a2be2]],
  ['Fire', [0xff1500, 0xff7a00, 0xffd000]],
  ['Mint', [0x00ff9c, 0xb8fff0]],
  ['Vapor', [0xff71ce, 0x01cdfe, 0xb967ff]]
];

const DEFAULTS: LiveParams = {
  effect: 'wave',
  rainbow: true,
  colors: [0x00c8ff, 0xff2d78],
  speed: 1,
  brightness: 0.8
};

function loadParams(): LiveParams {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (raw && LIVE_EFFECTS.some(e => e.id === raw.effect))
      return {
        ...DEFAULTS,
        ...raw,
        colors: Array.isArray(raw.colors) && raw.colors.length ? raw.colors : DEFAULTS.colors
      };
  } catch {
    // defaults
  }
  return DEFAULTS;
}

export function LiveEffectsPanel({
  driver,
  onPreview
}: {
  driver: KeyboardDriver;
  /** Each preview frame, by key id. */
  onPreview: (frame: LightingFrame) => void;
}) {
  const live = useMemo(() => driver.lightingInfo?.()?.live, [driver]);
  const [params, setParams] = useState<LiveParams>(loadParams);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const runningRef = useRef(running);
  runningRef.current = running;
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(params));
    } catch {
      // not remembered
    }
  }, [params]);

  const keys = useMemo(
    () => driver.layout.keys.map(k => ({ x: k.x + k.w / 2, y: k.y + k.h / 2 })),
    [driver]
  );
  const canReact = !!driver.readTravel;
  const effect = LIVE_EFFECTS.find(e => e.id === params.effect)!;

  // one loop while the tab is open: the preview always, the keyboard while playing
  useEffect(() => {
    let stop = false;
    const mem = newMemory();
    const travel: number[] = [];
    const full = driver.capabilities.travelMm || 4;
    const byIndex = new Map(driver.layout.keys.map((k, i) => [k.index, i]));
    const readLoop = async () => {
      while (!stop) {
        if (canReact && LIVE_EFFECTS.find(e => e.id === paramsRef.current.effect)?.keys) {
          try {
            for (const s of await driver.readTravel!()) {
              const i = byIndex.get(s.index);
              if (i !== undefined) travel[i] = Math.max(0, Math.min(1, s.travelMm / full));
            }
          } catch {
            // a missed read only delays the reaction
          }
        }
        await new Promise(r => setTimeout(r, TRAVEL_MS));
      }
    };
    const frameLoop = async () => {
      const t0 = performance.now();
      let tick = 0;
      let sent = 0;
      let since = t0;
      let wasRunning = false;
      while (!stop) {
        const started = performance.now();
        const p = paramsRef.current;
        const frame = renderFrame(p, keys, started - t0, mem, travel);
        if (tick++ % PREVIEW_EVERY === 0)
          previewRef.current(Object.fromEntries(frame.map((c, i) => [keyIdOf(i), hex(c)])));
        const playing = runningRef.current && !!driver.sendLiveFrame;
        if (playing) {
          const zones = Object.fromEntries(
            (live?.zones ?? []).map(z => [z.area, renderStrip(p, z.leds, started - t0)])
          );
          try {
            await driver.sendLiveFrame!(frame, zones);
            sent++;
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            setRunning(false);
          }
          if (started - since > 1000) {
            setFps(Math.round((sent * 1000) / (started - since)));
            sent = 0;
            since = started;
          }
        } else if (wasRunning) {
          setFps(null);
          // the keyboard's own effect again
          void driver.endLive?.().catch(() => undefined);
        }
        wasRunning = playing;
        const wait = FRAME_MS - (performance.now() - started);
        await new Promise(r => setTimeout(r, Math.max(1, wait)));
      }
      if (wasRunning) void driver.endLive?.().catch(() => undefined);
    };
    void readLoop();
    void frameLoop();
    return () => {
      stop = true;
    };
  }, [driver, keys, live, canReact]);

  const set = (patch: Partial<LiveParams>) => setParams(p => ({ ...p, ...patch }));
  const setColor = (i: number, c: number) =>
    set({ colors: params.colors.map((x, j) => (j === i ? c : x)), rainbow: false });
  const canPlay = !!live && !!driver.sendLiveFrame;

  return (
    <div className="drv-live">
      <p className="rgb-inline-note">
        Animations the keyboard does not have, drawn here and sent frame by frame.{' '}
        <b>They only run while this page stays open</b>: close it, or press Stop, and the keyboard
        goes back to its own effect. Nothing is stored on the keyboard.
      </p>
      {error && <div className="drv-notice is-error">{error}</div>}
      <div className="drv-live-grid">
        <div className="rgb-mode-grid drv-live-effects">
          {LIVE_EFFECTS.filter(e => !e.keys || canReact).map(e => (
            <button
              key={e.id}
              className={params.effect === e.id ? 'active' : ''}
              aria-pressed={params.effect === e.id}
              onClick={() => set({ effect: e.id as LiveEffectId })}
            >
              <span>{e.label}</span>
            </button>
          ))}
        </div>
        <div className="rgb-parameters">
          <p className="drv-muted">{effect.hint}</p>
          <div className="rgb-zone-tabs" role="group" aria-label="Live colours">
            <button aria-pressed={params.rainbow} onClick={() => set({ rainbow: true })}>
              Rainbow
            </button>
            <button aria-pressed={!params.rainbow} onClick={() => set({ rainbow: false })}>
              My colours
            </button>
          </div>
          {!params.rainbow && (
            <>
              <div className="drv-live-colors" role="group" aria-label="Colours, in order">
                {params.colors.map((c, i) => (
                  <span key={i} className="drv-live-color">
                    <label className="rgb-color-picker-trigger" title={`Colour ${i + 1}`}>
                      <RgbColorPicker
                        label={`Colour ${i + 1}`}
                        value={hex(c)}
                        onChange={h => setColor(i, fromHex(h))}
                      />
                    </label>
                    <span className="rgb-color-hex-input">{hex(c).toUpperCase()}</span>
                    {params.colors.length > 1 && (
                      <button
                        type="button"
                        className="ghost-button"
                        aria-label={`Remove colour ${i + 1}`}
                        onClick={() => set({ colors: params.colors.filter((_, j) => j !== i) })}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </span>
                ))}
                {params.colors.length < MAX_LIVE_COLORS && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      set({ colors: [...params.colors, params.colors.at(-1) ?? 0xffffff] })
                    }
                  >
                    <Plus size={14} /> Add colour
                  </button>
                )}
              </div>
              <div className="rgb-swatch-grid" role="group" aria-label="Colour sets">
                {PRESETS.map(([name, colors]) => (
                  <button
                    key={name}
                    type="button"
                    className="rgb-swatch-chip"
                    onClick={() => set({ colors, rainbow: false })}
                  >
                    <span
                      className="rgb-swatch-dot"
                      style={{
                        background: `linear-gradient(90deg, ${colors.map(hex).join(', ')})`
                      }}
                      aria-hidden="true"
                    />
                    <span className="rgb-swatch-name">{name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <label>
            Brightness <strong>{Math.round(params.brightness * 100)}%</strong>
            <input
              aria-label="Live brightness"
              type="range"
              min={5}
              max={100}
              value={Math.round(params.brightness * 100)}
              onChange={e => set({ brightness: Number(e.target.value) / 100 })}
            />
          </label>
          <label>
            Speed <strong>{params.speed.toFixed(2)}×</strong>
            <input
              aria-label="Live speed"
              type="range"
              min={25}
              max={400}
              value={Math.round(params.speed * 100)}
              onChange={e => set({ speed: Number(e.target.value) / 100 })}
            />
          </label>
          <span className="drv-toolbar-actions">
            <span className="drv-muted">
              {running
                ? `Playing on the keyboard${fps !== null ? ` · ${fps} frames/s` : ''}`
                : 'Shown in the preview only'}
            </span>
            <button
              type="button"
              className={running ? 'secondary-button' : 'apply-button'}
              disabled={!canPlay}
              onClick={() => {
                setError(null);
                setRunning(r => !r);
              }}
            >
              {running ? 'Stop' : 'Play on the keyboard'}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

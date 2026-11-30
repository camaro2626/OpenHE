/**
 * Live effects: animations computed here and streamed to the keyboard while
 * this page is open (`sendLiveFrame`). Nothing is stored; when they stop the
 * keyboard goes back to its own effect.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import RgbColorPicker from '../components/RgbColorPicker';
import type { KeyboardDriver } from '../drivers/types';
import {
  LIVE_EFFECTS,
  newMemory,
  renderFrame,
  renderStrip,
  type LiveEffectId,
  type LiveParams
} from './liveEffects';

const FRAME_MS = 33;
/** Key travel is read less often than frames are sent. */
const TRAVEL_MS = 50;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function LiveEffectsCard({ driver }: { driver: KeyboardDriver }) {
  const live = useMemo(() => driver.lightingInfo?.()?.live, [driver]);
  const [params, setParams] = useState<LiveParams>({
    effect: 'wave',
    color: 0x00c8ff,
    speed: 1,
    brightness: 0.8
  });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const keys = useMemo(
    () => driver.layout.keys.map(k => ({ x: k.x + k.w / 2, y: k.y + k.h / 2 })),
    [driver]
  );
  const canReact = !!driver.readTravel;
  const effect = LIVE_EFFECTS.find(e => e.id === params.effect)!;

  useEffect(() => {
    if (!running || !driver.sendLiveFrame) return;
    let stop = false;
    const mem = newMemory();
    const travel: number[] = [];
    const full = driver.capabilities.travelMm || 4;
    const byIndex = new Map(driver.layout.keys.map((k, i) => [k.index, i]));
    // key travel for the reactive effects, on its own slower loop
    const readLoop = async () => {
      while (!stop) {
        const p = paramsRef.current;
        if (canReact && LIVE_EFFECTS.find(e => e.id === p.effect)?.keys) {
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
      let frames = 0;
      let since = t0;
      while (!stop) {
        const started = performance.now();
        const p = paramsRef.current;
        const zones = Object.fromEntries(
          (live?.zones ?? []).map(z => [z.area, renderStrip(p, z.leds, started - t0)])
        );
        try {
          await driver.sendLiveFrame!(renderFrame(p, keys, started - t0, mem, travel), zones);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          setRunning(false);
          return;
        }
        frames++;
        if (started - since > 1000) {
          setFps(Math.round((frames * 1000) / (started - since)));
          frames = 0;
          since = started;
        }
        const wait = FRAME_MS - (performance.now() - started);
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
      }
    };
    void readLoop();
    void frameLoop();
    return () => {
      stop = true;
      setFps(null);
      // the keyboard's own effect again, after the last frame is out
      setTimeout(() => void driver.endLive?.().catch(() => undefined), FRAME_MS * 2);
    };
  }, [running, driver, keys, live, canReact]);

  if (!live || !driver.sendLiveFrame) return null;
  const set = (patch: Partial<LiveParams>) => setParams(p => ({ ...p, ...patch }));

  return (
    <section className="settings-card rgb-basic-card drv-live">
      <div className="rgb-section-heading">
        <h2>Live effects</h2>
        <span>
          {running
            ? `Streaming${fps !== null ? ` · ${fps} frames/s` : ''}`
            : 'Played from this page; not stored on the keyboard'}
        </span>
      </div>
      <p className="rgb-inline-note">
        Animations the keyboard does not have, drawn here and sent frame by frame while this page is
        open. Stop them, or leave the page, and the keyboard goes back to its own effect.
      </p>
      {error && <div className="drv-notice is-error">{error}</div>}
      <div className="rgb-mode-grid">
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
        {effect.color && (
          <div className="rgb-color-header">
            <span className="rgb-color-label">Color</span>
            <div className="rgb-custom-color-box is-custom-active">
              <label className="rgb-color-picker-trigger" title="Live effect color">
                <RgbColorPicker
                  label="Live effect color"
                  value={hex(params.color)}
                  onChange={h => set({ color: parseInt(h.replace('#', ''), 16) & 0xffffff })}
                />
              </label>
              <span className="rgb-color-hex-input">{hex(params.color).toUpperCase()}</span>
            </div>
          </div>
        )}
      </div>
      <span className="drv-toolbar-actions">
        <button
          type="button"
          className={running ? 'secondary-button' : 'apply-button'}
          onClick={() => {
            setError(null);
            setRunning(r => !r);
          }}
        >
          {running ? 'Stop' : 'Play on the keyboard'}
        </button>
      </span>
    </section>
  );
}

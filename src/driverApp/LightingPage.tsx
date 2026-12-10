/**
 * Lighting for boards whose driver has `lightingInfo` (RongYuan, Sparklink):
 * a preview of the board on top, then one card with tabs: the board's own
 * effects per zone, per-key colours, live effects streamed from this page,
 * and the settings shared by all (Caps Lock light, colour correction). Each
 * effect change is written to the board shortly after you stop dragging
 * (lighting is stored in flash).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Lightbulb, Palette, Power, Sparkles, Waves } from 'lucide-react';
import RgbColorPicker from '../components/RgbColorPicker';
import '../components/RgbSettingsPage.css';
import type { HeroDeviceModelId } from '../keyboard/devices';
import Hero68Preview from '../components/Hero68Preview';
import type { LightingFrame } from '../keyboard/lightingPreviewBus';
import { indexOfKeyId, keyIdOf } from './boardModel';
import { hsv, scale } from './liveEffects';
import { PerKeyPanel } from './PerKeyCard';
import { LiveEffectsPanel } from './LiveEffectsCard';
import type {
  ColorCorrection,
  KeyboardDriver,
  LightingInfo,
  LightingState,
  LightSetting,
  LightZone
} from '../drivers/types';

/** The keys, the edge light, or a further zone by its area number. */
type Zone = 'backlight' | 'side' | number;
type Tab = 'effects' | 'perKey' | 'live' | 'general';

const SWATCHES = [
  ['Red', 0xff0000],
  ['Orange', 0xff8000],
  ['Yellow', 0xffff00],
  ['Green', 0x00ff00],
  ['Cyan', 0x00ffff],
  ['Blue', 0x0000ff],
  ['Magenta', 0xff00ff],
  ['White', 0xffffff]
] as const;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const fromHex = (h: string) => parseInt(h.replace('#', ''), 16) & 0xffffff;
/** Wait after the last change before writing (the board takes one write a second). */
const WRITE_DELAY_MS = 350;

export function LightingPage({
  driver,
  model
}: {
  driver: KeyboardDriver;
  model: HeroDeviceModelId;
}) {
  const [info, setInfo] = useState<LightingInfo | null>(() => driver.lightingInfo?.() ?? null);
  const [state, setState] = useState<LightingState | null>(null);
  const [zone, setZone] = useState<Zone>('backlight');
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const pending = useRef<{ zone: Zone; setting: LightSetting } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [tab, setTab] = useState<Tab>('effects');
  /** What the per-key and live tabs show on the preview. */
  const [tabFrame, setTabFrame] = useState<LightingFrame | null>(null);
  /** Keys selected on the preview for painting (layout indexes). */
  const [paintSel, setPaintSel] = useState<Set<number>>(new Set());
  useEffect(() => setTabFrame(null), [tab]);

  const load = useCallback(() => {
    setError(null);
    driver
      .getLighting?.()
      .then(setState)
      .catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [driver]);
  useEffect(load, [load]);

  // one write in flight at a time; only the latest pending setting is sent
  const flush = useCallback(() => {
    timer.current = null;
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    chain.current = chain.current.then(async () => {
      setWriting(true);
      try {
        if (next.zone === 'side') await driver.setSideLight!(next.setting);
        else if (typeof next.zone === 'number') await driver.setZoneLight!(next.zone, next.setting);
        else await driver.setBacklight!(next.setting);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setWriting(false);
      }
    });
  }, [driver]);
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        flush();
      }
    },
    [flush]
  );

  if (!info || !driver.getLighting) {
    return <div className="drv-notice">This board's lighting is not supported yet.</div>;
  }
  if (!state) {
    return error ? (
      <div className="drv-notice is-error">{error}</div>
    ) : (
      <div className="drv-notice">Reading lighting…</div>
    );
  }

  const extra = typeof zone === 'number' ? info.zones?.find(z => z.area === zone) : undefined;
  const zoneInfo: LightZone = extra
    ? extra.zone
    : zone === 'side' && info.side
      ? info.side
      : info.backlight;
  const setting =
    (typeof zone === 'number'
      ? state.zones?.[zone]
      : zone === 'side'
        ? state.side
        : state.backlight) ?? state.backlight;
  const effect = zoneInfo.effects.find(e => e.mode === setting.mode);
  const off =
    typeof zone === 'number'
      ? state.zonesOff?.[zone]
      : zone === 'side'
        ? state.sideOff
        : state.backlightOff;
  const zoneName = extra ? extra.label : zone === 'side' ? 'Edge light' : 'Key lighting';
  /** The zone's area number, for colour correction. */
  const area = typeof zone === 'number' ? zone : zone === 'side' ? 1 : 0;

  const change = (patch: Partial<LightSetting>) => {
    const next = { ...setting, ...patch };
    setState(s =>
      !s
        ? s
        : typeof zone === 'number'
          ? { ...s, zones: { ...s.zones, [zone]: next } }
          : { ...s, [zone]: next }
    );
    pending.current = { zone, setting: next };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, WRITE_DELAY_MS);
  };

  const setOff = (value: boolean) => {
    const z = zone;
    const patch = z === 'side' ? { sideOff: value } : { backlightOff: value };
    setState(s =>
      !s
        ? s
        : typeof z === 'number'
          ? { ...s, zonesOff: { ...s.zonesOff, [z]: value } }
          : { ...s, ...patch }
    );
    chain.current = chain.current.then(async () => {
      setWriting(true);
      try {
        if (typeof z === 'number') await driver.setZoneOff!(z, value);
        else await driver.setLightsOff!(patch);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setWriting(false);
      }
    });
  };

  const hasGeneral =
    (info.capsColor && !!driver.setCapsLockColor) ||
    (info.colorCorrection && !!driver.getColorCorrection) ||
    (!!info.flagOrder && !!driver.setLightFlagOrder);
  const speedMax = effect?.speedMax ?? null;
  const options = effect?.options?.map((o, i) => ({ o, i })).filter(({ o }) => o !== null) ?? [];
  const usesColor = !!effect?.color;
  const isOffMode = zoneInfo.offMode !== undefined && setting.mode === zoneInfo.offMode;

  const tabs: Array<[Tab, string]> = [
    ['effects', 'Effects'],
    ...(info.perKey && driver.setPerKeyColors
      ? [['perKey', 'Per-key colours'] as [Tab, string]]
      : []),
    ...(info.live && driver.sendLiveFrame ? [['live', 'Live effects'] as [Tab, string]] : []),
    ...(hasGeneral ? [['general', 'General'] as [Tab, string]] : [])
  ];
  const shown: Tab = tabs.some(([id]) => id === tab) ? tab : 'effects';
  const preview = shown === 'effects' ? effectPreview(driver, state, info) : (tabFrame ?? {});

  return (
    <div className="page settings-page rgb-settings-page page-enter drv-lighting">
      {/* the same page heading as Macros and the Settings pages */}
      <div className="settings-hero general-settings-hero">
        <div>
          <h1>Lighting</h1>
          <p>
            {writing
              ? 'Writing to the keyboard…'
              : shown === 'live'
                ? 'Live effects play from this page.'
                : 'Changes are written to the keyboard as you go.'}
          </p>
        </div>
      </div>
      {error && <div className="drv-notice is-error">{error}</div>}

      <section className="settings-card drv-light-preview">
        <div className="keyboard-stage drv-stage">
          <Hero68Preview
            model={model}
            selectedKeys={
              shown === 'perKey' ? new Set([...paintSel].map(keyIdOf)) : new Set<string>()
            }
            selectionEnabled={shown === 'perKey'}
            onToggleKey={keyId => {
              if (shown !== 'perKey') return;
              const i = indexOfKeyId(keyId);
              setPaintSel(prev => {
                const next = new Set(prev);
                if (next.has(i)) next.delete(i);
                else next.add(i);
                return next;
              });
            }}
            onSelectKeys={keys =>
              shown === 'perKey' && setPaintSel(new Set([...keys].map(indexOfKeyId)))
            }
            lightingFrame={preview}
            lightingSource="local"
          />
        </div>
        <span className="drv-muted drv-light-preview-note">
          {shown === 'effects'
            ? 'Preview of the colours; the keyboard animates its own effects.'
            : shown === 'perKey'
              ? 'Click or drag over keys to select them for painting.'
              : shown === 'live'
                ? 'The live effect as it plays.'
                : 'Your keyboard’s key lighting.'}
        </span>
      </section>

      <section className="settings-card drv-light-card">
        <div className="drv-tabs drv-light-tabs" role="tablist" aria-label="Lighting">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={shown === id}
              className={`drv-tab ${shown === id ? 'is-active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {shown === 'effects' && (
          <div className="rgb-editor-layout drv-light-effects">
            <div className="rgb-effect-library">
              {(info.side || info.zones?.length) && (
                <div className="rgb-zone-tabs" role="group" aria-label="Lighting zone">
                  {[
                    ['backlight', 'Keys'] as const,
                    ...(info.side ? [['side', 'Edge light'] as const] : []),
                    ...(info.zones ?? []).map(z => [z.area, z.label] as const)
                  ].map(([id, label]) => (
                    <button key={id} aria-pressed={zone === id} onClick={() => setZone(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <h2>Choose effect</h2>
              <div className="rgb-mode-grid">
                {zoneInfo.effects.map((e, i) => {
                  const Icon =
                    e.mode === zoneInfo.offMode
                      ? Power
                      : [Lightbulb, Waves, Sparkles, Palette][i % 4];
                  return (
                    <button
                      key={e.mode}
                      className={setting.mode === e.mode ? 'active' : ''}
                      aria-pressed={setting.mode === e.mode}
                      onClick={() =>
                        change({
                          mode: e.mode,
                          option: e.options ? Math.min(setting.option, e.options.length - 1) : 0,
                          // an effect without speed leaves the speed as it was
                          speed:
                            e.speedMax === null
                              ? setting.speed
                              : Math.min(setting.speed, e.speedMax),
                          // a still effect (Static) shows one colour: with the
                          // rainbow slot boards cycle colours instead; Rainbow
                          // can still be picked for it afterwards
                          ...(e.color && e.speedMax === null ? { rainbow: false } : {})
                        })
                      }
                    >
                      <Icon size={16} />
                      <span>{e.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rgb-basic-card">
              <div className="rgb-section-heading">
                <h2>{effect?.label ?? `Effect ${setting.mode}`}</h2>
                <span>{zoneName}</span>
              </div>
              {!effect && (
                <p className="rgb-inline-note">
                  The keyboard is on effect {setting.mode}, which OpenHE does not list for this
                  board. It is kept until you pick another.
                </p>
              )}
              {info.canSwitchOff && (typeof zone === 'number' ? !!driver.setZoneOff : true) && (
                <label className="drv-toggle-row">
                  <span>
                    <b>{zone === 'backlight' ? 'Backlight off' : `${zoneName} off`}</b>
                    <small className="drv-muted">
                      Keeps the effect for when you turn it back on.
                    </small>
                  </span>
                  <input type="checkbox" checked={!!off} onChange={e => setOff(e.target.checked)} />
                </label>
              )}
              {!isOffMode && (
                <div className="rgb-parameters">
                  <label>
                    Brightness{' '}
                    <strong>
                      {zoneInfo.percent
                        ? `${setting.brightness}%`
                        : `${setting.brightness} / ${zoneInfo.brightnessMax}`}
                    </strong>
                    <input
                      aria-label="Brightness"
                      type="range"
                      min={0}
                      max={zoneInfo.brightnessMax}
                      value={Math.min(setting.brightness, zoneInfo.brightnessMax)}
                      onChange={e => change({ brightness: Number(e.target.value) })}
                    />
                  </label>
                  {speedMax !== null && (
                    <label>
                      Speed{' '}
                      <strong>
                        {zoneInfo.percent
                          ? `${setting.speed}%`
                          : `${setting.speed + 1} / ${speedMax + 1}`}
                      </strong>
                      <input
                        aria-label="Speed"
                        type="range"
                        min={0}
                        max={speedMax}
                        value={Math.min(setting.speed, speedMax)}
                        onChange={e => change({ speed: Number(e.target.value) })}
                      />
                    </label>
                  )}
                  {options.length > 1 && (
                    <div className="rgb-zone-tabs" role="group" aria-label="Direction">
                      {options.map(({ o, i }) => (
                        <button
                          key={i}
                          aria-pressed={setting.option === i}
                          onClick={() => change({ option: i })}
                        >
                          {o}
                        </button>
                      ))}
                    </div>
                  )}
                  {usesColor && (
                    <div className="rgb-color-controls">
                      <div className="rgb-color-header">
                        <span className="rgb-color-label">Color</span>
                        <div
                          className={`rgb-custom-color-box ${setting.rainbow ? 'is-multicolor' : 'is-custom-active'}`}
                        >
                          <label className="rgb-color-picker-trigger" title="Effect color">
                            <RgbColorPicker
                              label="Effect color"
                              value={hex(setting.color)}
                              onChange={h => change({ color: fromHex(h), rainbow: false })}
                            />
                          </label>
                          <span className="rgb-color-hex-input">
                            {hex(setting.color).toUpperCase()}
                          </span>
                        </div>
                      </div>
                      <div className="rgb-swatch-grid" role="group" aria-label="Color">
                        <button
                          type="button"
                          className="rgb-swatch-chip is-multicolor"
                          aria-pressed={setting.rainbow}
                          onClick={() => change({ rainbow: true })}
                        >
                          <span className="rgb-swatch-dot is-rainbow" aria-hidden="true" />
                          <span className="rgb-swatch-name">Rainbow</span>
                        </button>
                        {SWATCHES.map(([name, c]) => (
                          <button
                            key={name}
                            type="button"
                            className="rgb-swatch-chip"
                            aria-pressed={!setting.rainbow && setting.color === c}
                            onClick={() => change({ color: c, rainbow: false })}
                          >
                            <span
                              className="rgb-swatch-dot"
                              style={{ background: hex(c) }}
                              aria-hidden="true"
                            />
                            <span className="rgb-swatch-name">{name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {shown === 'perKey' && info.perKey && (
          <PerKeyPanel
            driver={driver}
            perKey={info.perKey}
            selected={paintSel}
            setSelected={setPaintSel}
            onPreview={setTabFrame}
            onWritten={load}
          />
        )}

        {shown === 'live' && <LiveEffectsPanel driver={driver} onPreview={setTabFrame} />}

        {shown === 'general' && (
          <div className="drv-light-general">
            {info.capsColor && driver.setCapsLockColor && <CapsColorSection driver={driver} />}
            {info.colorCorrection && driver.getColorCorrection && (
              <CorrectionSection driver={driver} info={info} />
            )}
            {info.flagOrder && driver.setLightFlagOrder && (
              <div className="drv-light-section">
                <h3>Rainbow and solid colour swapped?</h3>
                <p className="drv-muted">
                  Some RongYuan firmware reads the rainbow and solid-colour flag the other way
                  round. If picking Rainbow gives a solid colour (or the reverse), flip this.
                  {info.flagOrder.fromRegistry
                    ? ' This board uses the board list’s setting.'
                    : ' This board uses your setting.'}
                </p>
                <label className="drv-toggle-row">
                  <span>
                    <b>Swapped flag order</b>
                  </span>
                  <input
                    type="checkbox"
                    checked={info.flagOrder.swapped}
                    onChange={e => {
                      driver.setLightFlagOrder!(e.target.checked);
                      setInfo(driver.lightingInfo!());
                      change({});
                    }}
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * What the effects tab previews: the backlight's colour (or a rainbow across
 * the board) at its brightness; dark when it is off. The board animates the
 * effect itself, so this is only the colours.
 */
function effectPreview(
  driver: KeyboardDriver,
  state: LightingState,
  info: LightingInfo
): LightingFrame {
  const b = state.backlight;
  if (
    state.backlightOff ||
    (info.backlight.offMode !== undefined && b.mode === info.backlight.offMode)
  )
    return {};
  const k = Math.max(0.15, b.brightness / Math.max(1, info.backlight.brightnessMax));
  const width = Math.max(1, driver.layout.width);
  return Object.fromEntries(
    driver.layout.keys.map((key, i) => [
      keyIdOf(i),
      hex(scale(b.rainbow ? hsv(((key.x + key.w / 2) / width) % 1, 1, 1) : b.color, k))
    ])
  );
}

/** Colour correction (white balance) of a zone picked here, where the board answers for it. */
function CorrectionSection({ driver, info }: { driver: KeyboardDriver; info: LightingInfo }) {
  const areas: Array<[number, string]> = [
    [0, 'Keys'],
    ...(info.side ? [[1, 'Edge light'] as [number, string]] : []),
    ...(info.zones ?? []).map(z => [z.area, z.label] as [number, string])
  ];
  const [area, setArea] = useState(0);
  const [c, setC] = useState<ColorCorrection | null>(null);
  const [saved, setSaved] = useState<ColorCorrection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setMissing(false);
    driver.getColorCorrection!(area)
      .then(v => {
        setC(v);
        setSaved(v);
      })
      .catch(() => setMissing(true));
  }, [driver, area]);
  if (missing && area === 0) return null;
  const changed = !!c && !!saved && (c.r !== saved.r || c.g !== saved.g || c.b !== saved.b);
  return (
    <div className="drv-light-section">
      <h3>Colour correction</h3>
      <p className="drv-muted">
        How strongly each zone drives red, green and blue, to even out a tint (white looking blue,
        say). 255 is full. Stored on the keyboard.
      </p>
      {areas.length > 1 && (
        <div className="rgb-zone-tabs" role="group" aria-label="Zone to correct">
          {areas.map(([a, label]) => (
            <button key={a} aria-pressed={area === a} onClick={() => setArea(a)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {missing ? (
        <p className="drv-muted">This zone does not report a colour correction.</p>
      ) : c && saved ? (
        <>
          <div className="rgb-parameters">
            {(['r', 'g', 'b'] as const).map(ch => (
              <label key={ch}>
                {ch === 'r' ? 'Red' : ch === 'g' ? 'Green' : 'Blue'} <strong>{c[ch]}</strong>
                <input
                  type="range"
                  min={0}
                  max={255}
                  value={c[ch]}
                  aria-label={`Colour correction ${ch}`}
                  onChange={e => setC({ ...c, [ch]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          {error && <div className="drv-notice is-error">{error}</div>}
          <span className="drv-toolbar-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={!changed}
              onClick={() => setC(saved)}
            >
              Undo
            </button>
            <button
              type="button"
              className="apply-button"
              disabled={!changed}
              onClick={() =>
                void driver.setColorCorrection!(area, c).then(
                  () => {
                    setSaved(c);
                    setError(null);
                  },
                  err => setError(err instanceof Error ? err.message : String(err))
                )
              }
            >
              Save
            </button>
          </span>
        </>
      ) : (
        <p className="drv-muted">Reading…</p>
      )}
    </div>
  );
}

/** The Caps Lock light's colour (write-only: the board does not report it). */
function CapsColorSection({ driver }: { driver: KeyboardDriver }) {
  const [color, setColor] = useState(0xffffff);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="drv-light-section">
      <h3>Caps Lock light</h3>
      <p className="drv-muted">
        The colour of the Caps Lock indicator, on keyboards that have one. The keyboard does not
        report it back, so this shows the last colour picked here.
      </p>
      <div className="rgb-color-header">
        <span className="rgb-color-label">Color</span>
        <div className="rgb-custom-color-box is-custom-active">
          <label className="rgb-color-picker-trigger" title="Caps Lock color">
            <RgbColorPicker
              label="Caps Lock color"
              value={hex(color)}
              onChange={h => setColor(fromHex(h))}
            />
          </label>
          <span className="rgb-color-hex-input">{hex(color).toUpperCase()}</span>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={() =>
            void driver.setCapsLockColor!(color).then(
              () => setNote('Sent. Turn Caps Lock on to see it.'),
              err => setNote(err instanceof Error ? err.message : String(err))
            )
          }
        >
          Set
        </button>
      </div>
      {note && <p className="rgb-inline-note">{note}</p>}
    </div>
  );
}

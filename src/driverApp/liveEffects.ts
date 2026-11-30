/**
 * Animated lighting computed on this computer and streamed to the keyboard
 * frame by frame (`KeyboardDriver.sendLiveFrame`), for effects the keyboard
 * does not have. Pure functions of time and key position, so they can be
 * tested and previewed without a board.
 */

export type LiveEffectId = 'wave' | 'breathe' | 'spectrum' | 'starlight' | 'ripple' | 'depth';

export const LIVE_EFFECTS: ReadonlyArray<{
  id: LiveEffectId;
  label: string;
  /** Takes the chosen colour (else rainbow). */
  color: boolean;
  /** Reacts to key presses (needs the keyboard's live key travel). */
  keys?: boolean;
}> = [
  { id: 'wave', label: 'Rainbow wave', color: false },
  { id: 'spectrum', label: 'Colour cycle', color: false },
  { id: 'breathe', label: 'Breathing', color: true },
  { id: 'starlight', label: 'Starlight', color: true },
  { id: 'ripple', label: 'Ripples on press', color: true, keys: true },
  { id: 'depth', label: 'Glow by key depth', color: true, keys: true }
];

/** A key's centre, in key units. */
export type KeyPoint = { x: number; y: number };

export type LiveParams = {
  effect: LiveEffectId;
  /** 0xRRGGBB. */
  color: number;
  /** 0.25 slow .. 4 fast. */
  speed: number;
  /** 0..1. */
  brightness: number;
};

/** What the effects remember between frames (ripples, stars). */
export type LiveMemory = {
  ripples: Array<{ x: number; y: number; t: number }>;
  stars: Map<number, number>;
  pressed: boolean[];
};

export const newMemory = (): LiveMemory => ({ ripples: [], stars: new Map(), pressed: [] });

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function hsv(h: number, s: number, v: number): number {
  const f = (n: number) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return rgb(f(5), f(3), f(1));
}

const rgb = (r: number, g: number, b: number) =>
  (Math.round(clamp(r) * 255) << 16) |
  (Math.round(clamp(g) * 255) << 8) |
  Math.round(clamp(b) * 255);

/** `color` scaled by `k` (0..1). */
export function scale(color: number, k: number): number {
  const c = clamp(k);
  return rgb(
    (((color >> 16) & 255) / 255) * c,
    (((color >> 8) & 255) / 255) * c,
    ((color & 255) / 255) * c
  );
}

/** A small stable hash of a key index and a time slot, 0..1. */
function noise(i: number, slot: number): number {
  let h = (i * 374761393 + slot * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * One frame: a colour per key. `travel` is each key's press depth 0..1 when
 * the keyboard streams it (key-reactive effects), else empty.
 */
export function renderFrame(
  p: LiveParams,
  keys: readonly KeyPoint[],
  tMs: number,
  mem: LiveMemory,
  travel: readonly number[] = []
): number[] {
  const t = (tMs / 1000) * p.speed;
  const width = Math.max(1, ...keys.map(k => k.x));
  const out = keys.map((k, i): number => {
    switch (p.effect) {
      case 'wave':
        return hsv((k.x / width - t * 0.25 + 10) % 1, 1, 1);
      case 'spectrum':
        return hsv((t * 0.1) % 1, 1, 1);
      case 'breathe':
        return scale(p.color, 0.15 + 0.85 * (0.5 - 0.5 * Math.cos(t * 2)));
      case 'starlight': {
        // each key twinkles in its own time slots
        const slot = Math.floor(t * 2 + noise(i, 0) * 7);
        const phase = (t * 2 + noise(i, 0) * 7) % 1;
        const lit = noise(i, slot) < 0.18;
        const v = lit ? Math.sin(phase * Math.PI) : 0;
        mem.stars.set(i, v);
        return scale(p.color, v);
      }
      case 'depth':
        return scale(p.color, travel[i] ?? 0);
      case 'ripple':
        return 0;
    }
  });
  if (p.effect === 'ripple') {
    // a new ring from each key that goes down
    travel.forEach((d, i) => {
      const down = d > 0.4;
      if (down && !mem.pressed[i]) mem.ripples.push({ ...keys[i], t });
      mem.pressed[i] = down;
    });
    mem.ripples = mem.ripples.filter(r => t - r.t < 2);
    keys.forEach((k, i) => {
      let v = 0;
      for (const r of mem.ripples) {
        const radius = (t - r.t) * 6;
        const dist = Math.hypot(k.x - r.x, k.y - r.y);
        v = Math.max(v, (1 - Math.abs(dist - radius)) * (1 - (t - r.t) / 2));
      }
      out[i] = scale(p.color, v);
    });
  }
  return out.map(c => scale(c, p.brightness));
}

/** Colours for a strip of `n` LEDs (an edge light) from the same effect. */
export function renderStrip(p: LiveParams, n: number, tMs: number): number[] {
  const t = (tMs / 1000) * p.speed;
  return Array.from({ length: n }, (_, i) => {
    const pos = n > 1 ? i / (n - 1) : 0;
    switch (p.effect) {
      case 'wave':
        return scale(hsv((pos - t * 0.25 + 10) % 1, 1, 1), p.brightness);
      case 'spectrum':
        return scale(hsv((t * 0.1) % 1, 1, 1), p.brightness);
      case 'breathe':
        return scale(p.color, p.brightness * (0.15 + 0.85 * (0.5 - 0.5 * Math.cos(t * 2))));
      default:
        return scale(p.color, p.brightness * 0.35);
    }
  });
}

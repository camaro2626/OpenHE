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
  /** What the colours do in it. */
  hint: string;
  /** Reacts to key presses (needs the keyboard's live key travel). */
  keys?: boolean;
}> = [
  { id: 'wave', label: 'Wave', hint: 'The colours flow across the keys.' },
  { id: 'spectrum', label: 'Colour cycle', hint: 'All keys fade through the colours together.' },
  { id: 'breathe', label: 'Breathing', hint: 'Each breath takes the next colour.' },
  { id: 'starlight', label: 'Starlight', hint: 'Keys twinkle, each in one of the colours.' },
  {
    id: 'ripple',
    label: 'Ripples on press',
    hint: 'Each press sends a ring in the next colour.',
    keys: true
  },
  {
    id: 'depth',
    label: 'Glow by key depth',
    hint: 'Keys go from the first colour to the last as you press.',
    keys: true
  }
];

/** Most colours a custom set takes. */
export const MAX_LIVE_COLORS = 6;

/** A key's centre, in key units. */
export type KeyPoint = { x: number; y: number };

export type LiveParams = {
  effect: LiveEffectId;
  /** The rainbow instead of `colors`. */
  rainbow: boolean;
  /** 0xRRGGBB, one or more, in order. */
  colors: readonly number[];
  /** 0.25 slow .. 4 fast. */
  speed: number;
  /** 0..1. */
  brightness: number;
};

/** What the effects remember between frames (ripples, stars). */
export type LiveMemory = {
  ripples: Array<{ x: number; y: number; t: number; pos: number }>;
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

function mix(a: number, b: number, f: number): number {
  const ch = (c: number, sh: number) => (c >> sh) & 255;
  const m = (sh: number) => ch(a, sh) + (ch(b, sh) - ch(a, sh)) * f;
  return rgb(m(16) / 255, m(8) / 255, m(0) / 255);
}

/**
 * The colour at `pos` (0..1) along the rainbow or the custom colours, blended
 * between neighbours; `wrap` joins the last colour back to the first (for
 * effects that loop).
 */
export function colorAt(p: LiveParams, pos: number, wrap = true): number {
  const x = ((pos % 1) + 1) % 1;
  if (p.rainbow || !p.colors.length) return hsv(wrap ? x : clamp(pos) * 0.8, 1, 1);
  const c = p.colors;
  if (c.length === 1) return c[0];
  const span = wrap ? c.length : c.length - 1;
  const at = (wrap ? x : clamp(pos)) * span;
  const i = Math.min(Math.floor(at), span - 1);
  return mix(c[i % c.length], c[(i + 1) % c.length], at - i);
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
        return colorAt(p, k.x / width - t * 0.25);
      case 'spectrum':
        return colorAt(p, t * 0.1);
      case 'breathe':
        return scale(breathColor(p, t), 0.15 + 0.85 * (0.5 - 0.5 * Math.cos(t * 2)));
      case 'starlight': {
        // each key twinkles in its own time slots
        const slot = Math.floor(t * 2 + noise(i, 0) * 7);
        const phase = (t * 2 + noise(i, 0) * 7) % 1;
        const lit = noise(i, slot) < 0.18;
        const v = lit ? Math.sin(phase * Math.PI) : 0;
        mem.stars.set(i, v);
        return scale(colorAt(p, noise(i, slot + 7919)), v);
      }
      case 'depth': {
        const d = travel[i] ?? 0;
        return scale(colorAt(p, d, false), d > 0.02 ? 0.25 + 0.75 * d : 0);
      }
      case 'ripple':
        return 0;
    }
  });
  if (p.effect === 'ripple') {
    // a new ring from each key that goes down
    travel.forEach((d, i) => {
      const down = d > 0.4;
      if (down && !mem.pressed[i]) {
        // each new ring takes the next colour
        const pos = p.rainbow
          ? (t * 0.13) % 1
          : (mem.ripples.length + Math.floor(t * 7)) / Math.max(1, p.colors.length);
        mem.ripples.push({ ...keys[i], t, pos });
      }
      mem.pressed[i] = down;
    });
    mem.ripples = mem.ripples.filter(r => t - r.t < 2);
    keys.forEach((k, i) => {
      let v = 0;
      let c = 0;
      for (const r of mem.ripples) {
        const radius = (t - r.t) * 6;
        const dist = Math.hypot(k.x - r.x, k.y - r.y);
        const w = (1 - Math.abs(dist - radius)) * (1 - (t - r.t) / 2);
        if (w > v) {
          v = w;
          c = colorAt(p, r.pos);
        }
      }
      out[i] = scale(c, v);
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
        return scale(colorAt(p, pos - t * 0.25), p.brightness);
      case 'spectrum':
        return scale(colorAt(p, t * 0.1), p.brightness);
      case 'breathe':
        return scale(
          breathColor(p, t),
          p.brightness * (0.15 + 0.85 * (0.5 - 0.5 * Math.cos(t * 2)))
        );
      default:
        return scale(colorAt(p, pos * 0.999, false), p.brightness * 0.35);
    }
  });
}

/** Breathing: the rainbow drifts; custom colours take turns, one per breath. */
function breathColor(p: LiveParams, t: number): number {
  if (p.rainbow || !p.colors.length) return hsv((t * 0.05) % 1, 1, 1);
  return p.colors[Math.floor(t / Math.PI) % p.colors.length];
}

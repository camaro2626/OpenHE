/**
 * Limits between a key's settings that no single slider knows about, applied
 * after every change so the draft never holds a combination the board would
 * act on strangely.
 */

import type { KeyActuation } from '../drivers/types';

/** Room the deadzones must leave between them, mm. */
const DEADZONE_GAP_MM = 0.1;
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * - The release point (Rapid Trigger off) is never deeper than the actuation
 *   point: equal releases where it pressed, shallower adds hysteresis. Moving
 *   the actuation point above it drags it along.
 * - The top and bottom deadzones never meet: the bottom one gives way.
 */
export function constrainActuation(a: KeyActuation, travelMm: number): KeyActuation {
  let next = a;
  if (next.releaseMm !== undefined && next.releaseMm > next.actuationMm)
    next = { ...next, releaseMm: next.actuationMm };
  const room = round(Math.max(0, travelMm - DEADZONE_GAP_MM - next.topDeadzoneMm));
  if (next.bottomDeadzoneMm > room) next = { ...next, bottomDeadzoneMm: room };
  return next;
}

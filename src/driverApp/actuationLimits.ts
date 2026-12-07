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
 * - Where the release point is a depth (`releaseIsDepth`), it is never deeper
 *   than the actuation point while Rapid Trigger is off: equal releases where
 *   it pressed, shallower adds hysteresis. Moving the actuation point above
 *   it drags it along. With Rapid Trigger on the actuation point shown is the
 *   Rapid Trigger one, so the release point is left alone.
 * - The top and bottom deadzones never meet: the bottom one gives way.
 */
export function constrainActuation(
  a: KeyActuation,
  travelMm: number,
  releaseIsDepth = false
): KeyActuation {
  let next = a;
  if (
    releaseIsDepth &&
    !next.rapidTrigger &&
    next.releaseMm !== undefined &&
    next.releaseMm > next.actuationMm
  )
    next = { ...next, releaseMm: next.actuationMm };
  const room = round(Math.max(0, travelMm - DEADZONE_GAP_MM - next.topDeadzoneMm));
  if (next.bottomDeadzoneMm > room) next = { ...next, bottomDeadzoneMm: room };
  return next;
}

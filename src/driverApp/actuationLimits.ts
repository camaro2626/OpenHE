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
 * A key's settings kept within its switch's full travel: the actuation and
 * release points and the Rapid Trigger distances stop at it, and the bottom
 * deadzone leaves the top one room (constrainActuation). Unchanged settings
 * come back as the same object.
 */
export function clampToTravel(a: KeyActuation, travelMm: number): KeyActuation {
  const t = round(travelMm);
  const over = (v: number | undefined) => v !== undefined && v > t;
  if (!over(a.actuationMm) && !over(a.releaseMm) && !over(a.rtPressMm) && !over(a.rtReleaseMm))
    return constrainDeadzones(a, travelMm);
  return constrainDeadzones(
    {
      ...a,
      actuationMm: Math.min(a.actuationMm, t),
      rtPressMm: Math.min(a.rtPressMm, t),
      rtReleaseMm: Math.min(a.rtReleaseMm, t),
      ...(a.releaseMm !== undefined ? { releaseMm: Math.min(a.releaseMm, t) } : {})
    },
    travelMm
  );
}

function constrainDeadzones(a: KeyActuation, travelMm: number): KeyActuation {
  const room = round(Math.max(0, travelMm - DEADZONE_GAP_MM - a.topDeadzoneMm));
  return a.bottomDeadzoneMm > room ? { ...a, bottomDeadzoneMm: room } : a;
}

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
  releaseIsDepth = false,
  /** Also keep the depths within the key's travel (`capabilities.switchTravelClamp`). */
  clampTravel = false
): KeyActuation {
  let next = clampTravel ? clampToTravel(a, travelMm) : a;
  if (
    releaseIsDepth &&
    !next.rapidTrigger &&
    next.releaseMm !== undefined &&
    next.releaseMm > next.actuationMm
  )
    next = { ...next, releaseMm: next.actuationMm };
  return constrainDeadzones(next, travelMm);
}

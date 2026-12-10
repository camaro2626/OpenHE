/**
 * Live key travel from a driver board in the shape of OpenAula's Hall stream
 * state, so OpenAula's Hall Stream page and the Actuation page's Visual
 * Feedback card can show it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HallStreamSample, HallStreamState } from '../protocol/hero68/hallStream';
import type { KeyboardDriver, TravelSample } from '../drivers/types';
import { keyIdOf } from './boardModel';

const IDLE: HallStreamState = {
  active: false,
  starting: false,
  recovering: false,
  source: 'direct-poll',
  error: null,
  sampleCount: 0,
  frameCount: 0,
  telemetryHz: null,
  samples: {},
  keyTelemetryHz: {}
};

/** Poll interval for boards that answer travel snapshots (OpenHE firmware). */
const POLL_MS = 16;
/** Readings in a row that may fail before the stream stops with an error. */
const MAX_MISSES = 5;

export function useDriverHall(
  driver: KeyboardDriver,
  /** Actuation point of key `index`, mm, to mark samples as pressed. */
  actuationOf: (index: number) => number | undefined
) {
  const [state, setState] = useState<HallStreamState>(IDLE);
  const run = useRef<{ stop: () => Promise<void> } | null>(null);
  const actuationRef = useRef(actuationOf);
  actuationRef.current = actuationOf;
  const frames = useRef<number[]>([]);

  /**
   * Each start opens a session; stopping (or starting again) closes it. A
   * reading or error from a closed session is dropped, so a reply that was
   * already on its way when Stop was pressed cannot flip the stream back on.
   */
  const session = useRef(0);
  const busy = useRef(false);

  const ingest = useCallback((id: number, batch: TravelSample[]) => {
    if (id !== session.current) return;
    const now = performance.now();
    frames.current.push(now);
    while (frames.current.length > 1 && now - frames.current[0] > 1000) frames.current.shift();
    const hz =
      frames.current.length > 1
        ? ((frames.current.length - 1) * 1000) / (now - frames.current[0])
        : null;
    setState(prev => {
      const samples: Record<string, HallStreamSample> = { ...prev.samples };
      for (const s of batch) {
        const keyId = keyIdOf(s.index);
        const ap = actuationRef.current(s.index);
        samples[keyId] = {
          keyId,
          pos: s.index,
          distanceMm: s.travelMm,
          visualDistanceMm: s.travelMm,
          distanceUnits: Math.round(s.travelMm * 100),
          rawAdc: s.raw ?? 0,
          pressed: ap !== undefined && s.travelMm >= ap,
          releaseInferred: false,
          timestampMs: now
        };
      }
      return {
        ...prev,
        starting: false,
        active: true,
        error: null,
        frameCount: prev.frameCount + 1,
        sampleCount: prev.sampleCount + batch.length,
        telemetryHz: hz,
        samples
      };
    });
  }, []);

  const fail = useCallback((id: number, err: unknown) => {
    if (id !== session.current) return;
    session.current++;
    run.current = null;
    frames.current = [];
    setState({ ...IDLE, error: err instanceof Error ? err.message : String(err) });
  }, []);

  const stop = useCallback(async () => {
    session.current++;
    const r = run.current;
    run.current = null;
    frames.current = [];
    setState(IDLE);
    await r?.stop().catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    if (run.current) return;
    const id = ++session.current;
    setState({ ...IDLE, starting: true });
    try {
      if (driver.readTravel) {
        run.current = { stop: async () => undefined };
        const loop = async () => {
          // a slow or missed reply now and then is not the end of the stream
          let misses = 0;
          while (id === session.current) {
            const t0 = performance.now();
            try {
              const batch = await driver.readTravel!();
              misses = 0;
              ingest(id, batch);
            } catch (err) {
              if (++misses >= MAX_MISSES) throw err;
            }
            const wait = POLL_MS - (performance.now() - t0);
            if (wait > 0) await new Promise(r => setTimeout(r, wait));
          }
        };
        void loop().catch(err => fail(id, err));
      } else if (driver.subscribeTravel) {
        run.current = { stop: async () => undefined };
        const unsubscribe = await driver.subscribeTravel(batch => ingest(id, batch));
        if (id !== session.current) {
          // stopped while it was starting
          await unsubscribe().catch(() => undefined);
          return;
        }
        run.current = { stop: unsubscribe };
        setState(prev => ({ ...prev, starting: false, active: true }));
      } else {
        session.current++;
        run.current = null;
        setState({ ...IDLE, error: 'This keyboard does not report live travel.' });
      }
    } catch (err) {
      fail(id, err);
    }
  }, [driver, ingest, fail]);

  useEffect(
    () => () => {
      session.current++;
      void run.current?.stop().catch(() => undefined);
      run.current = null;
    },
    []
  );

  // one click at a time: a second click while starting or stopping waits for it
  const toggle = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (run.current) await stop();
      else await start();
    } finally {
      busy.current = false;
    }
  }, [start, stop]);

  return { state, start, stop, toggle };
}

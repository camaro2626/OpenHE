/**
 * Connection state for driver-backed boards (libhmk, RongYuan). One board at
 * a time; the React tree subscribes through `useDriverConnection`.
 */

import { useSyncExternalStore } from 'react';
import { requestDriver, restoreDriver, webHid } from '../drivers/connect';
import type { KeyboardDriver } from '../drivers/types';

export type DriverConnection =
  | { state: 'idle'; error: string | null }
  | { state: 'connecting' }
  | {
      state: 'connected';
      driver: KeyboardDriver;
      /** The board dropped off USB (e.g. to apply a new report rate); waiting for it. */
      reconnecting?: boolean;
    };

/** How long a board that dropped off may take to come back before we give up. */
const RECONNECT_WAIT_MS = 8000;
/** Let a board that just came back finish enumerating before talking to it. */
const RECONNECT_SETTLE_MS = 600;

let current: DriverConnection = { state: 'idle', error: null };
const listeners = new Set<() => void>();
let restoring: Promise<void> | null = null;

function set(next: DriverConnection) {
  current = next;
  if (next.state === 'connected') watchUsb();
  for (const l of listeners) l();
}

let watching = false;
let giveUp: ReturnType<typeof setTimeout> | null = null;

const sameBoard = (d: { vendorId: number; productId: number }, driver: KeyboardDriver) =>
  d.vendorId === driver.info.vendorId && d.productId === driver.info.productId;

/**
 * Follow the board on USB: when it drops off (unplugged, or re-enumerating
 * after a report rate or mode change) the workspace waits for it and reopens
 * it quietly when it is back; if it does not come back it is shown as
 * disconnected instead of failing on the next action.
 */
function watchUsb() {
  const hid = webHid();
  if (watching || !hid?.addEventListener) return;
  watching = true;
  hid.addEventListener('disconnect', ({ device }) => {
    if (current.state !== 'connected' || current.reconnecting) return;
    const { driver } = current;
    if (!sameBoard(device, driver)) return;
    void driver.close().catch(() => undefined);
    set({ state: 'connected', driver, reconnecting: true });
    if (giveUp) clearTimeout(giveUp);
    giveUp = setTimeout(() => {
      giveUp = null;
      if (current.state === 'connected' && current.reconnecting)
        set({ state: 'idle', error: 'The keyboard disconnected.' });
    }, RECONNECT_WAIT_MS);
  });
  hid.addEventListener('connect', ({ device }) => {
    const c = current;
    const waiting = c.state === 'connected' && c.reconnecting === true;
    if (waiting && c.state === 'connected' && !sameBoard(device, c.driver)) return;
    if (!waiting && c.state !== 'idle') return;
    setTimeout(() => void reopen(waiting), RECONNECT_SETTLE_MS);
  });
}

async function reopen(waiting: boolean) {
  try {
    const driver = await restoreDriver();
    if (!driver) return;
    const stillWanted = waiting
      ? current.state === 'connected' && current.reconnecting
      : current.state === 'idle';
    if (!stillWanted) {
      await driver.close().catch(() => undefined);
      return;
    }
    if (giveUp) clearTimeout(giveUp);
    giveUp = null;
    set({ state: 'connected', driver });
  } catch {
    // a board that is not ready yet: the give-up timer shows it as disconnected
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export const driverConnection = {
  get: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  supported: () => webHid() !== null,

  async request(): Promise<void> {
    if (current.state === 'connecting') return;
    await restoring;
    // the quiet reconnect may have opened the board meanwhile
    if (current.state !== 'idle') return;
    set({ state: 'connecting' });
    try {
      const driver = await requestDriver();
      set(driver ? { state: 'connected', driver } : { state: 'idle', error: null });
    } catch (err) {
      set({ state: 'idle', error: message(err) });
    }
  },

  /** Show a driver that is already open (a board opened another way, tests). */
  adopt(driver: KeyboardDriver): void {
    set({ state: 'connected', driver });
  },

  /** A board in software, to try the app without one. */
  async demo(kind: 'sparklink' | 'rongyuan'): Promise<void> {
    if (current.state === 'connecting') return;
    if (current.state === 'connected') await current.driver.close().catch(() => undefined);
    set({ state: 'connecting' });
    try {
      const { connectDemo } = await import('../drivers/demo/index');
      set({ state: 'connected', driver: await connectDemo(kind) });
    } catch (err) {
      set({ state: 'idle', error: message(err) });
    }
  },

  /** Quietly reopen a board granted in an earlier visit. */
  restore(): Promise<void> {
    if (current.state !== 'idle') return Promise.resolve();
    restoring ??= (async () => {
      try {
        const driver = await restoreDriver();
        if (driver && current.state === 'idle') set({ state: 'connected', driver });
        else await driver?.close();
      } catch {
        // stay idle; the user can connect by hand
      } finally {
        restoring = null;
      }
    })();
    return restoring;
  },

  async disconnect(error: string | null = null): Promise<void> {
    if (giveUp) clearTimeout(giveUp);
    giveUp = null;
    if (current.state === 'connected') await current.driver.close().catch(() => undefined);
    set({ state: 'idle', error });
  }
};

export function useDriverConnection(): DriverConnection {
  return useSyncExternalStore(driverConnection.subscribe, driverConnection.get);
}

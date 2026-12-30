import { cleanup, signal } from "nsh";
import { boostsEnded, changed } from "./data";

const seconds = () => Math.floor(Date.now() / 1000);

/** The time in Unix seconds, each second while its component is there. `onTick` gets the moment before, too. */
export function createClock(onTick?: (before: number, now: number) => void) {
  const now = signal(seconds());
  const timer = setInterval(() => {
    const before = now();
    now.set(seconds());
    onTick?.(before, now());
  }, 1000);
  cleanup(() => clearInterval(timer));
  return {
    now: () => now(),
    /** Not to wait for the next second after a timer has started. */
    refresh: () => now.set(seconds()),
  };
}

/** Those that ended between two moments. */
export const ended = <T extends { endsAt: number | null }>(of: T[], before: number, now: number) =>
  of.filter((t) => t.endsAt !== null && t.endsAt > before && t.endsAt <= now);

/** The clock of a page with timers: one that ends frees its queue, and boosts that end change the costs, so all of it is read again. */
export const createTimerClock = (timers: () => { endsAt: number | null }[]) =>
  createClock((before, now) => {
    if (ended(timers(), before, now).length || boostsEnded(before, now)) changed();
  });

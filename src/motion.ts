import { createAnimatedValue, effect, reduceMotion, untracked, type AnimatedValue } from "nsh";

/** How everything moves: fast at first, then settling, without going past its end. */
export const SETTLE = [0.2, 0, 0, 1] as [number, number, number, number];

/** Fades what depends on `of` in again each time that it changes; it is there at first. */
export function createFade(of: () => unknown): AnimatedValue {
  const shown = createAnimatedValue(1);
  let before = untracked(of);
  effect(() => {
    const now = of();
    if (now === before) return;
    before = now;
    if (untracked(reduceMotion)) return;
    // From nothing, the page would be empty for a moment.
    shown.set(0.2);
    shown.timing(1, { duration: 220, easing: "easeOut" });
  });
  return shown;
}

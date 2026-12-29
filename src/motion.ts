import { createAnimatedValue, effect, LayoutAnimation, reduceMotion, untracked, type AnimatedValue } from "nsh";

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

/** Makes a change that adds, removes or moves views: what comes fades in while what goes fades out, so that
 * the place is never empty, and the rest slides to its place. */
export function smoothly(change: () => void) {
  if (!untracked(reduceMotion)) {
    LayoutAnimation.configureNext({
      duration: 240,
      create: { type: "easeOut", property: "opacity", delay: 30, duration: 170 },
      update: { type: "bezier", bezier: SETTLE },
      delete: { type: "easeOut", property: "opacity", duration: 80 },
    });
  }
  change();
}

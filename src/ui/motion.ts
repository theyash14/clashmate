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

/**
 * Makes a change that adds, removes or moves views: what comes fades in, what goes is gone at once on Android, and the rest
 * slides to its place. A sheet that changes all it shows would be empty meanwhile: it passes `fades` as `false`, so that the
 * new content is there from the first frame, and fades it itself (`PanelContent`).
 */
export function smoothly(change: () => void, fades = true) {
  if (!untracked(reduceMotion)) {
    LayoutAnimation.configureNext({
      duration: 240,
      create: fades ? { type: "easeOut", property: "opacity", duration: 160 } : undefined,
      update: { type: "bezier", bezier: SETTLE },
      delete: fades ? { type: "easeOut", property: "opacity", duration: 80 } : undefined,
    });
  }
  change();
}

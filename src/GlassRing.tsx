import { Canvas, computed, createAnimatedValue, effect, reduceMotion, untracked, View, type AnimatedValue, type JSX } from "nsh";

/** A part of the ring: its angles in radians from the start of the ring, and its colour, dim for what is left. */
export type Part = { from: number; to: number; color: { base: string; light: string }; left: boolean };

/** It waits for the page to be there first, or a slow first frame would swallow most of it. */
const DRAW_IN = { duration: 900, delay: 250, easing: "easeInOut" } as const;
const CORNER = 5;
/** How wide the light along the edge is, in strokes over each other: it fades out towards the middle. */
const EDGE = [10, 8, 6.5, 5, 3.5];
const TURN = 2 * Math.PI;

type Context = Parameters<Parameters<typeof Canvas>[0]["draw"]>[0];

/** The outline of a part between two radii, with round corners; its angles are the canvas's own. */
function outline(cx: Context, x: number, y: number, inner: number, outer: number, from: number, to: number, corner: number) {
  const half = Math.min(Math.sin(Math.min((to - from) / 2, Math.PI / 2)), 0.999);
  const r = Math.max(0.01, Math.min(corner, (outer - inner) / 2, (inner * half) / (1 - half)));
  const o = Math.asin(r / (outer - r));
  const i = Math.asin(r / (inner + r));
  const at = (radius: number, angle: number) => [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as const;
  cx.beginPath();
  cx.arc(...at(outer - r, from + o), r, from - Math.PI / 2, from + o);
  cx.arc(x, y, outer, from + o, to - o);
  cx.arc(...at(outer - r, to - o), r, to - o, to + Math.PI / 2);
  cx.arc(...at(inner + r, to - i), r, to + Math.PI / 2, to - i + Math.PI);
  cx.arc(x, y, inner, to - i, from + i, true);
  cx.arc(...at(inner + r, from + i), r, from + i + Math.PI, from + (3 * Math.PI) / 2);
  cx.closePath();
}

/** Not below 1%: nothing of a colour is black, which would show in the middle of a gradient. */
const faint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** Goes from 0 to 1 at first, and again each time that `of` gives another text. */
export function createDrawIn(of: () => string): AnimatedValue {
  const shown = createAnimatedValue(0);
  // What `of` reads also changes with fresh data of the same village, which draws nothing again.
  const what = computed(of);
  effect(() => {
    what();
    if (untracked(reduceMotion)) return shown.set(1);
    shown.set(0);
    shown.timing(1, DRAW_IN);
  });
  return shown;
}

/**
 * A ring of glass under one light from the top left: each part is lighter there and deeper on the far side, and its edges shine
 * where the light comes in and where it leaves. What is left is empty glass of the same colour.
 * It draws itself in once for each `of`.
 */
export function GlassRing(props: { parts: Part[]; of: string; size: number; thickness: number; accessibilityLabel: string; children: JSX.Element }) {
  const shown = createDrawIn(() => props.of);
  return (
    <View role="image" accessibilityLabel={props.accessibilityLabel} style={{ width: props.size, height: props.size }}>
      <Canvas
        style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        draw={(cx, { width }) => {
          const c = width / 2;
          const outer = c - 1;
          const inner = outer - props.thickness;
          const start = -Math.PI / 2;
          /** Colours across the whole ring, from the side of the light to the far one, so that its parts belong together. */
          const lit = (...stops: [number, string][]) => {
            const fill = cx.createLinearGradient(c - outer * 0.525, c - outer * 0.75, c + outer * 0.525, c + outer * 0.75);
            for (const [at, color] of stops) fill.addColorStop(at, color);
            return fill;
          };
          const paint = ({ from, to, color: { base, light }, left }: Part) => {
            cx.save();
            outline(cx, c, c, inner, outer, start + from, start + to, CORNER);
            // Half of each stroke is cut off, so nothing stands out of the shape.
            cx.clip();
            cx.fillStyle = left ? faint(base, 18) : base;
            cx.fill();
            if (left) {
              cx.strokeStyle = lit([0, faint(base, 70)], [0.5, faint(base, 25)], [1, faint(base, 60)]);
              cx.lineWidth = 2;
              cx.stroke();
            } else {
              cx.fillStyle = lit([0, faint(light, 25)], [0.45, faint(light, 1)], [0.55, faint("#000000", 1)], [1, faint("#000000", 14)]);
              cx.fill();
              cx.strokeStyle = lit([0, faint(light, 24)], [0.42, faint(light, 5)], [0.68, faint(light, 4)], [1, faint(light, 26)]);
              for (const wide of EDGE) {
                cx.lineWidth = wide;
                cx.stroke();
              }
              cx.strokeStyle = lit([0, light], [0.4, faint(light, 45)], [0.7, faint(light, 35)], [1, light]);
              cx.lineWidth = 2.5;
              cx.stroke();
              // A hairline of white where the light meets the glass.
              cx.strokeStyle = lit([0, faint("#FFFFFF", 85)], [0.4, faint("#FFFFFF", 8)], [0.75, faint("#FFFFFF", 4)], [1, faint("#FFFFFF", 55)]);
              cx.lineWidth = 1.5;
              cx.stroke();
            }
            cx.restore();
          };
          for (const part of props.parts) paint({ ...part, left: true });
          cx.save();
          cx.beginPath();
          cx.moveTo(c, c);
          cx.arc(c, c, outer + 2, start, shown.mul(TURN).add(start));
          cx.closePath();
          cx.clip();
          for (const part of props.parts) if (!part.left) paint(part);
          cx.restore();
        }}
      />
      {props.children}
    </View>
  );
}

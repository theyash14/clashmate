import { Canvas, computed, createAnimatedValue, effect, reduceMotion, untracked, View, type AnimatedValue, type JSX } from "nsh";

/** A part of the ring: its angles in radians from the start of the ring, and its colour, dim for what is left. */
export type Part = { from: number; to: number; color: { base: string; light: string }; left: boolean };

/** It waits for the page to be there first, or a slow first frame would swallow most of it. */
const DRAW_IN = { duration: 900, delay: 250, easing: "easeInOut" } as const;
const CORNER = 4.5;
/** From the rim to the fine line inside it. */
const INSET = 2;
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
 * A ring of glass: each part is lit along its edges and has a bright rim with a fine line inside, and what is left is dim glass of the same colour.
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
          const glass = (color: Part["color"]) => {
            // The light falls off from the inner rim to the middle, and rises again a little to the outer one.
            const fill = cx.createRadialGradient(c, c, inner, c, c, inner + 2 * props.thickness);
            fill.addColorStop(0, color.light);
            fill.addColorStop(0.2, color.base);
            fill.addColorStop(0.3, color.base);
            fill.addColorStop(0.8, color.light);
            return fill;
          };
          const paint = ({ from, to, color, left }: Part) => {
            const strength = left ? 0.22 : 1;
            cx.save();
            outline(cx, c, c, inner, outer, start + from, start + to, CORNER);
            cx.save();
            cx.clip();
            cx.globalAlpha = strength;
            cx.fillStyle = glass(color);
            cx.fill();
            cx.strokeStyle = color.light;
            // A pale border, with a brighter rim.
            cx.globalAlpha = 0.4 * strength;
            cx.lineWidth = 2 * INSET;
            cx.stroke();
            if (left) cx.strokeStyle = color.base;
            cx.globalAlpha = left ? 0.45 : 0.6;
            cx.lineWidth = 1.5;
            cx.stroke();
            cx.restore();
            // The fine line inside the border, where there is room for it.
            if ((to - from) * inner > 4 * INSET) {
              outline(cx, c, c, inner + INSET, outer - INSET, start + from + INSET / outer, start + to - INSET / outer, CORNER - INSET / 2);
              cx.strokeStyle = "#FFFFFF";
              cx.globalAlpha = 0.6 * strength;
              cx.lineWidth = 0.75;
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

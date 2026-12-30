import { Canvas, computed, createAnimatedValue, effect, reduceMotion, untracked, View, type AnimatedValue, type JSX } from "nsh";
import { colors } from "./ui/theme";

/** A part of the ring: its angles in radians from the start of the ring, and its colour, dim for what is left; `shows` is how much of it can be seen, from 0 to 1. */
export type Part = { from: number; to: number; color: { base: string; light: string }; left: boolean; shows?: AnimatedValue };

/** It waits for the page to be there first, or a slow first frame would swallow most of it. */
const DRAW_IN = { duration: 900, delay: 250, easing: "easeInOut" } as const;
/** The proportions of the gauges on nsh.dev, which this ring follows. */
const CORNER = 4.5;
/** From the rim to the fine line inside it, and how thick both are. */
const INSET = 1.3;
const LINE = 0.7;
/** What is left is this much thinner on each side, so that what is done stands out. */
const LOWER = 1.25;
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
 * A ring of glass: light comes in at the inner edge of each part, fades to its full colour and rises again a little to the outer edge.
 * Around it run a thin rim and a fine line just inside. What is left is dark glass of the same colour, lying lower.
 * It draws itself in once for each `of`. A press says where it was, in points from the top left.
 */
export function GlassRing(props: { parts: Part[]; of: string; size: number; thickness: number; accessibilityLabel: string; onPress?: (at: { x: number; y: number }) => void; children: JSX.Element }) {
  const shown = createDrawIn(() => props.of);
  return (
    <View role="image" accessibilityLabel={props.accessibilityLabel} onPress={(e) => props.onPress?.(e.position)} style={{ width: props.size, height: props.size }}>
      <Canvas
        style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        draw={(cx, { width }) => {
          const c = width / 2;
          const start = -Math.PI / 2;
          const paint = ({ from, to, color: { base, light }, left, shows }: Part) => {
            cx.globalAlpha = shows ?? 1;
            const lower = left ? LOWER : 0;
            const outer = c - 1 - lower;
            const inner = c - 1 - props.thickness + lower;
            const shape = (inset: number) =>
              outline(cx, c, c, inner + inset, outer - inset, start + from + inset / outer, start + to - inset / outer, CORNER - inset / 2);
            const fill = cx.createRadialGradient(c, c, inner, c, c, outer);
            fill.addColorStop(0, left ? faint(base, 30) : light);
            fill.addColorStop(0.32, left ? faint(base, 14) : base);
            fill.addColorStop(0.65, left ? faint(base, 14) : base);
            fill.addColorStop(1, left ? faint(base, 26) : `color-mix(in srgb, ${light} 50%, ${base})`);
            shape(0);
            cx.fillStyle = fill;
            cx.fill();
            shape(LINE / 2);
            cx.strokeStyle = left ? faint(base, 60) : light;
            cx.lineWidth = LINE;
            cx.stroke();
            // The fine line, where there is room for it.
            if ((to - from) * inner > 4 * INSET) {
              shape(INSET + LINE / 2);
              cx.strokeStyle = left ? faint(light, 22) : faint(colors().shine, 65);
              cx.stroke();
            }
          };
          for (const part of props.parts) paint({ ...part, left: true });
          cx.save();
          cx.beginPath();
          cx.moveTo(c, c);
          cx.arc(c, c, c, start, shown.mul(TURN).add(start));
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

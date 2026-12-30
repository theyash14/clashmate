import { Canvas, computed, fontScale, Image, signal, Text, View } from "nsh";
import { plural } from "./BuilderStrip";
import { amount, artUrl, dayTitle, type LevelHistory, moment, updated } from "./data";
import { createDrawIn } from "./GlassRing";
import { createArtwork, imageOff } from "./ui/Icon";
import { contentWidth, largeText } from "./ui/layout";
import { colors, type } from "./ui/theme";

type Point = LevelHistory["points"][number];

const HEIGHT = 100;
/** The picture of a new hall, above the line. */
const HALL = 40;
/** The large number grows no more from this text size on. */
const LARGEST = 1.3;
/** Room at the right for the mark at the end of the line. */
const END = 6;
/** What a hall's name needs, and about what a letter of the first and last date takes. */
const NAME = 48;
const LETTER = 6.5;

const mix = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** The levels a village gained since the first import, as a line once there are any. A finger on it reads one import. */
export function LevelsLine(props: { history: LevelHistory; builderBase: boolean; most: number }) {
  const hallName = () => (props.builderBase ? "Builder Hall" : "Town Hall");
  const points = computed(() => props.history.points);
  const newest = computed(() => points()[points().length - 1]);
  const none = computed(() => {
    if (points().length < 2) return "Your next import starts the line.";
    const [at, now] = [points()[0].at, Date.now() / 1000];
    const day = dayTitle(at, now);
    return `Nothing gained since ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : updated(at, now)}.`;
  });
  return (
    <View style={{ paddingTop: 4, paddingBottom: 12 }}>
      <Text style={[type.labelMedium, { color: colors().textMedium }]}>{props.builderBase ? "Builder Base" : "Home Village"}</Text>
      <If
        when={points().length > 1 && newest().gained > 0}
        else={
          <View style={{ flexDirection: largeText() ? "column" : "row", alignItems: largeText() ? "stretch" : "center", gap: 16, paddingBottom: 12 }}>
            <View style={{ flex: largeText() ? undefined : 1, gap: 4 }}>
              <Large text={amount(props.history.levels)} />
              <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{`levels so far. ${none()}`}</Text>
            </View>
            <View style={{ width: 112, height: 112 }}>
              <HallPicture point={newest()} size={112} />
            </View>
          </View>
        }
      >
        <Line points={points()} width={contentWidth(props.most)} hall={hallName()} short={props.builderBase ? "BH" : "TH"} />
      </If>
    </View>
  );
}

function Large(props: { text: string }) {
  return (
    <Text maxFontSizeMultiplier={LARGEST} style={[type.displaySmall, { fontSize: 44, lineHeight: 54, fontWeight: 400, color: colors().textHigh }]}>
      {props.text}
    </Text>
  );
}

function HallPicture(props: { point: Point; size: number }) {
  const art = createArtwork(() => props.point.hallArt && artUrl(props.point.hallArt));
  return (
    <Image src={art.url() ?? imageOff} onError={() => art.fail()} fadeDuration={0} style={{ width: props.size, height: props.size, objectFit: "contain" }} />
  );
}

function Line(props: { points: Point[]; width: number; hall: string; short: string }) {
  const first = computed(() => props.points[0]);
  const last = computed(() => props.points[props.points.length - 1]);
  /** The import under the finger. */
  const touched = signal<Point | null>(null);
  const shown = computed(() => touched() ?? last());

  /** Imports of one day are told apart by their time. */
  const day = (at: number, sentence = false) => {
    const now = Date.now() / 1000;
    const title = dayTitle(at, now);
    if (dayTitle(first().at, now) === dayTitle(last().at, now)) return moment(at).time;
    if (title === "Today" || title === "Yesterday") return sentence ? title.toLowerCase() : title;
    return updated(at, now);
  };

  const span = computed(() => props.width - END);
  const x = (p: Point) => ((p.at - first().at) / Math.max(1, last().at - first().at)) * span();
  const room = (p: Point) => day(p.at).length * LETTER * Math.min(fontScale(), LARGEST) + 4;
  /** The new halls, without those too close to a newer one. */
  const halls = computed(() => {
    const found: { point: Point; x: number; named: boolean }[] = [];
    for (let i = props.points.length - 1; i > 0; i--) {
      const point = props.points[i];
      const before = props.points[i - 1].hall;
      const at = x(point);
      if (point.hall === null || before === null || point.hall === before) continue;
      if (found.length && found[found.length - 1].x - at < NAME) continue;
      found.push({ point, x: at, named: at - NAME / 2 >= room(first()) && at + NAME / 2 <= props.width - room(last()) });
    }
    return found;
  });
  /** The line draws itself once, when the page opens. */
  const drawn = createDrawIn(() => "");
  const part = (inputRange: number[], outputRange: number[]) => drawn.interpolate({ inputRange, outputRange });
  const top = computed(() => (halls().length ? HALL + 4 : 0));

  const pick = (e: { locationX: number }) => {
    let nearest = first();
    for (const p of props.points) if (Math.abs(x(p) - e.locationX) <= Math.abs(x(nearest) - e.locationX)) nearest = p;
    if (nearest !== touched()) touched.set(nearest);
  };
  const spoken = computed(() =>
    [
      `${plural(last().gained, "level")} gained since ${day(first().at, true)}`,
      ...halls().map((h) => `${props.hall} ${h.point.hall} on ${day(h.point.at, true)}`).reverse(),
    ].join(". "),
  );

  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
        <Large text={`+${amount(shown().gained)}`} />
        <Text style={[type.bodyMedium, { flex: 1, color: colors().textMedium }]}>
          {`${shown().gained === 1 ? "level" : "levels"} ${touched() ? `by ${day(shown().at, true)}` : `since ${day(first().at, true)}`}`}
        </Text>
      </View>
      <View role="image" accessible accessibilityLabel={spoken()} style={{ width: props.width, height: top() + HEIGHT, marginTop: 10 }}>
        <Canvas
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          draw={(cx, { height }) => {
            const highest = Math.max(1, last().gained);
            const y = (p: Point) => top() + END + (1 - p.gained / highest) * (height - top() - END - 16);
            const at = props.points.map((p) => [x(p), y(p)] as const);
            const green = colors().ready;
            for (const h of halls()) {
              cx.beginPath();
              cx.moveTo(h.x, top());
              cx.lineTo(h.x, height);
              cx.strokeStyle = colors().outline;
              cx.lineWidth = 1;
              cx.stroke();
            }
            // Smooth, and between two imports never above or below both.
            const trace = () => {
              cx.beginPath();
              cx.moveTo(...at[0]);
              for (let i = 1; i < at.length; i++) {
                const [[ax, ay], [bx, by]] = [at[i - 1], at[i]];
                const middle = (ax + bx) / 2;
                cx.bezierCurveTo(middle, ay * 0.6 + by * 0.4, middle, ay * 0.4 + by * 0.6, bx, by);
              }
            };
            cx.save();
            cx.beginPath();
            cx.rect(0, 0, part([0, 1], [0, props.width]), height);
            cx.clip();
            trace();
            cx.lineTo(span(), height);
            cx.lineTo(0, height);
            cx.closePath();
            const fill = cx.createLinearGradient(0, top(), 0, height);
            fill.addColorStop(0, mix(green, 28));
            fill.addColorStop(1, mix(green, 0));
            cx.fillStyle = fill;
            cx.fill();
            trace();
            cx.strokeStyle = green;
            cx.lineWidth = 2.5;
            cx.lineCap = "round";
            cx.lineJoin = "round";
            cx.stroke();
            cx.restore();
            const [markX, markY] = [x(shown()), y(shown())];
            if (touched()) {
              cx.beginPath();
              cx.moveTo(markX, markY);
              cx.lineTo(markX, height);
              cx.lineWidth = 1;
              cx.stroke();
            }
            for (const [radius, color] of [[6, colors().background], [4.5, green]] as const) {
              cx.beginPath();
              cx.arc(markX, markY, touched() ? radius : part([0, 0.85, 1], [0, 0, radius]), 0, 2 * Math.PI);
              cx.fillStyle = color;
              cx.fill();
            }
          }}
        />
        <Each of={halls()} key={(h) => h.point.at}>
          {(h) => (
            <View style={{ position: "absolute", top: 0, left: Math.max(0, Math.min(props.width - HALL, h().x - HALL / 2)) }}>
              <HallPicture point={h().point} size={HALL} />
            </View>
          )}
        </Each>
        {/* Over all of it, so that a touch is measured from the left end. Up and down still scrolls the page. */}
        <View
          testID="levels-line"
          onTouchStart={pick}
          onTouchMove={pick}
          onTouchEnd={() => touched.set(null)}
          onTouchCancel={() => touched.set(null)}
          onMoveShouldSetResponder={(_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy)}
          onResponderGrant={() => true}
          onResponderTerminationRequest={() => false}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
        />
      </View>
      {/* The line's label says all of this. */}
      <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 6 }}>
        <Text maxFontSizeMultiplier={LARGEST} style={[type.bodySmall, { color: colors().textMedium }]}>{day(first().at)}</Text>
        <Each of={halls().filter((h) => h.named)} key={(h) => h.point.at}>
          {(h) => (
            <Text
              maxFontSizeMultiplier={LARGEST}
              style={[type.labelMedium, { position: "absolute", top: 6, left: h().x - NAME / 2, width: NAME, textAlign: "center", color: colors().textMedium }]}
            >
              {`${props.short}${h().point.hall}`}
            </Text>
          )}
        </Each>
        <Text maxFontSizeMultiplier={LARGEST} style={[type.bodySmall, { color: colors().textMedium }]}>{day(last().at)}</Text>
      </View>
    </View>
  );
}

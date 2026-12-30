import { computed, createAnimatedValue, effect, fontScale, reduceMotion, Text, untracked, View, type AnimatedValue } from "nsh";
import { Lock } from "nsh-icon-lucide";
import { plural } from "./BuilderStrip";
import { Note } from "./controls";
import { amount, artUrl, duration, spokenDuration, type Overview, type Tab, type Upgrade } from "./data";
import { GlassRing, type Part } from "./GlassRing";
import { Artwork, ResourceIcon } from "./Icon";
import { largeText, narrow } from "./layout";
import { smoothly } from "./motion";
import { colors, pressRow, radius, ripple, type } from "./theme";
import { price, StillNeeded, stillNeeded } from "./UpgradeRow";

type Category = Overview["categories"][number];
export type Picked = Category["id"] | null;

export const CATEGORIES: Record<Category["id"], { title: string; opens: Tab | "heroes"; color: number }> = {
  defenses: { title: "Defenses", opens: "defenses", color: 0 },
  army: { title: "Army", opens: "army", color: 1 },
  heroes: { title: "Heroes", opens: "heroes", color: 2 },
};
const SIZE = 148;
/** On a narrow phone, so that "Defenses" and "100%" fit on one line beside it. */
const SMALL = 128;
/** Between two parts, in points along the middle of the ring. */
const GAP = 4;
/** What a part measures at least there. */
const LEAST = 8;
const THICKNESS = 18;
/** How far beside the ring a finger still means it. */
const REACH = 14;
/** What can be seen of the parts that aren't picked. */
const DIMMED = 0.28;
/** From this text size on, the rows stand below the ring: beside it, "≈ 120 builder days" no longer fits on a line. */
const STACKED = 1.15;

/** How much of a part can be seen: less while another one is picked. */
function createShows(dimmed: () => boolean): AnimatedValue {
  const to = computed(() => (dimmed() ? DIMMED : 1));
  const shows = createAnimatedValue(untracked(to));
  effect(() => {
    const value = to();
    if (untracked(reduceMotion)) return shows.set(value);
    shows.timing(value, { duration: 200, easing: "easeOut" });
  });
  return shows;
}

/**
 * The levels of the village as a ring: each part is as long as its category has levels, and filled as far as
 * they are done. The rows beside it name the parts. Pressing a part or its row picks it: the others grow dim, and what it
 * still needs shows below. The ring draws itself in for each village (`of`).
 */
export function ProgressChart(props: { categories: Category[]; percent: number; of: string; picked: Picked; onPick: (id: Picked) => void; onOpen: (upgrade: Upgrade) => void }) {
  const size = computed(() => (narrow() ? SMALL : SIZE));
  const picked = computed(() => props.categories.find((c) => c.id === props.picked) ?? null);
  const pick = (id: Picked) => {
    if (id !== props.picked) smoothly(() => props.onPick(id));
  };
  const toggle = (id: Category["id"]) => pick(props.picked === id ? null : id);
  const dimmed = (id: Category["id"]) => () => picked() !== null && picked()!.id !== id;
  const shows = { defenses: createShows(dimmed("defenses")), army: createShows(dimmed("army")), heroes: createShows(dimmed("heroes")) };
  /** Where each category lies on the ring, in radians from its top. */
  const arcs = computed(() => {
    const all = props.categories.reduce((sum, c) => sum + c.maximum, 0);
    let at = 0;
    return props.categories.map((category) => {
      const from = at;
      at += (category.maximum / all) * 2 * Math.PI;
      return { category, from, to: at };
    });
  });
  const parts = computed(() => {
    const radius = (size() - THICKNESS) / 2;
    const gap = GAP / radius;
    return arcs().flatMap(({ category: c, ...arc }): Part[] => {
      const from = arc.from + gap / 2;
      const to = arc.to - gap / 2;
      const part = { color: colors().chart[CATEGORIES[c.id].color], shows: shows[c.id] };
      if (c.current <= 0) return [{ ...part, from, to, left: true }];
      if (c.current >= c.maximum) return [{ ...part, from, to, left: false }];
      // Neither side gets so short that it would be a splinter.
      const least = Math.min(LEAST / radius, (to - from - gap) / 2);
      const split = Math.min(to - least - gap, Math.max(from + least, from + ((to - from) * c.current) / c.maximum - gap / 2));
      return [{ ...part, from, to: split, left: false }, { ...part, from: split + gap, to, left: true }];
    });
  });
  /** The part under the finger, or all of them for the middle. */
  const pressRing = ({ x, y }: { x: number; y: number }) => {
    const [dx, dy] = [x - size() / 2, y - size() / 2];
    const away = Math.hypot(dx, dy);
    if (away > size() / 2 + REACH) return;
    if (away < size() / 2 - THICKNESS - REACH) return pick(null);
    const angle = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
    const arc = arcs().find((a) => angle < a.to);
    if (arc) toggle(arc.category.id);
  };
  const stacked = computed(() => fontScale() >= STACKED);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: stacked() ? "column" : "row", alignItems: "center", gap: narrow() ? 8 : 12 }}>
        <GlassRing parts={parts()} of={props.of} size={size()} thickness={THICKNESS} accessibilityLabel={`${props.percent}% of all levels done`} onPress={pressRing}>
          <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" }}>
            <Text maxFontSizeMultiplier={1.3} style={[type.headlineLarge, { fontWeight: 400, color: colors().textHigh }]}>{`${picked()?.percent ?? props.percent}%`}</Text>
            {/* As wide as the ring, or it would slide in from the side with the rest of the page. Large text leaves no room for it, and the picked row is marked too. */}
            <If when={!stacked()}>
              <Text style={[type.bodySmall, { alignSelf: "stretch", textAlign: "center", color: colors().textMedium }]}>{picked() ? CATEGORIES[picked()!.id].title : "All"}</Text>
            </If>
          </View>
        </GlassRing>
        <View style={{ flex: stacked() ? undefined : 1, alignSelf: "stretch", justifyContent: "center", gap: 4 }}>
          <Each of={props.categories} key={(c) => c.id}>
            {(c) => <CategoryRow category={c()} picked={picked()?.id === c().id} onPress={() => toggle(c().id)} />}
          </Each>
        </View>
      </View>
      <If when={picked()}>
        {(c) => (
          <If when={c().costs.length || c().next.length || c().locks.length}>
            <View style={{ gap: 4 }}>
              <If when={c().costs.length}>
                <View accessible accessibilityLabel={stillNeeded(c().costs)} style={{ paddingVertical: 4 }}>
                  <StillNeeded costs={c().costs} />
                </View>
              </If>
              <Each of={c().next} key={(u) => u.id}>
                {(u) => <NextRow item={u()} onOpen={() => props.onOpen(u())} />}
              </Each>
              <Each of={c().locks}>
                {(lock) => (
                  <View style={{ paddingVertical: 4 }}>
                    <Note icon={Lock} text={lock()} />
                  </View>
                )}
              </Each>
            </View>
          </If>
        )}
      </If>
    </View>
  );
}

function CategoryRow(props: { category: Category; picked: boolean; onPress: () => void }) {
  const about = computed(() => CATEGORIES[props.category.id]);
  const remain = computed(() => {
    const { current, maximum, running, daysLeft } = props.category;
    if (running > 0) return `${running} running`;
    if (current >= maximum) return "Max";
    if (daysLeft !== null) return `≈ ${plural(daysLeft, "builder day")}`;
    return `${plural(maximum - current, "level")} left`;
  });
  return (
    <View
      role="button"
      accessibilityLabel={`${about().title} progress, ${props.category.percent}%, ${amount(props.category.current)} of ${amount(props.category.maximum)} levels. ${remain()}`}
      accessibilityState={{ expanded: props.picked }}
      onPress={props.onPress}
      android={ripple()}
      style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: narrow() ? 8 : 10, paddingVertical: 6, paddingHorizontal: narrow() ? 4 : 8, borderRadius: radius.lg, backgroundColor: props.picked ? colors().surface2 : "transparent" }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors().chart[about().color].base }} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
          <Text style={[type.titleSmall, { flex: 1, color: colors().textHigh }]}>{about().title}</Text>
          <Text style={[type.numeralMedium, { color: colors().textHigh }]}>{`${props.category.percent}%`}</Text>
        </View>
        <Text style={[type.bodySmall, { color: props.category.running > 0 ? colors().upgrading : colors().textMedium }]}>{remain()}</Text>
      </View>
    </View>
  );
}

/** One of the upgrades that take the shortest: its next level, time and cost. */
function NextRow(props: { item: Upgrade; onOpen: () => void }) {
  const name = computed(() => (props.item.copies > 1 ? `${props.item.name} × ${props.item.copies}` : props.item.name));
  const each = computed(() => (props.item.copies > 1 ? " each" : ""));
  return (
    <View
      role="button"
      accessibilityLabel={`${name()}, level ${props.item.level} to ${props.item.next}. ${price(props.item.cost, props.item.resource)}, ${spokenDuration(props.item.seconds ?? 0)}${each()}`}
      onPress={props.onOpen}
      android={ripple()}
      style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 }]}
    >
      <Artwork url={props.item.art && artUrl(props.item.art)} size={44} corner={radius.md} bare />
      <View style={{ flex: 1, flexDirection: largeText() ? "column" : "row", alignItems: largeText() ? "stretch" : "center", columnGap: 12 }}>
        <View style={{ flex: largeText() ? undefined : 1 }}>
          <Text style={[type.titleSmall, { color: colors().textHigh }]}>{name()}</Text>
          <Text style={[type.bodySmall, { color: colors().textMedium }]}>{`Level ${props.item.level} → ${props.item.next}`}</Text>
        </View>
        <View style={{ alignItems: largeText() ? "flex-start" : "flex-end" }}>
          <Text style={[type.numeralBody, { color: colors().textHigh }]}>{duration(props.item.seconds ?? 0)}</Text>
          <If when={props.item.cost !== null}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <If when={props.item.resource}>
                {(resource) => <ResourceIcon url={props.item.resourceArt && artUrl(props.item.resourceArt)} size={16} name={resource()} />}
              </If>
              <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{`${amount(props.item.cost ?? 0)}${each()}`}</Text>
            </View>
          </If>
        </View>
      </View>
    </View>
  );
}

import { computed, fontScale, Text, View } from "nsh";
import { ChevronRight } from "nsh-icon-lucide";
import { plural } from "./BuilderStrip";
import { amount, type Overview, type Tab } from "./data";
import { GlassRing, type Part } from "./GlassRing";
import { Icon } from "./Icon";
import { narrow } from "./layout";
import { colors, pressRow, ripple, type } from "./theme";

type Category = Overview["categories"][number];

const CATEGORIES: Record<Category["id"], { title: string; opens: Tab | "heroes"; color: number }> = {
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
/** From this text size on, the rows stand below the ring: beside it, "≈ 120 builder days" no longer fits on a line. */
const STACKED = 1.15;

/**
 * The levels of the village as a ring: each part is as long as its category has levels, and filled as far as
 * they are done. The rows beside it name the parts and open them. It draws itself in for each village (`of`).
 */
export function ProgressChart(props: { categories: Category[]; percent: number; of: string; onDetails: (page: Tab | "heroes") => void }) {
  const size = computed(() => (narrow() ? SMALL : SIZE));
  const parts = computed(() => {
    const all = props.categories.reduce((sum, c) => sum + c.maximum, 0);
    const radius = (size() - THICKNESS) / 2;
    const gap = GAP / radius;
    let at = 0;
    return props.categories.flatMap((c): Part[] => {
      const from = at + gap / 2;
      at += (c.maximum / all) * 2 * Math.PI;
      const to = at - gap / 2;
      const color = colors().chart[CATEGORIES[c.id].color];
      if (c.current <= 0) return [{ from, to, color, left: true }];
      if (c.current >= c.maximum) return [{ from, to, color, left: false }];
      // Neither side gets so short that it would be a splinter.
      const least = Math.min(LEAST / radius, (to - from - gap) / 2);
      const split = Math.min(to - least - gap, Math.max(from + least, from + ((to - from) * c.current) / c.maximum - gap / 2));
      return [{ from, to: split, color, left: false }, { from: split + gap, to, color, left: true }];
    });
  });
  const stacked = computed(() => fontScale() >= STACKED);
  return (
    <View style={{ flexDirection: stacked() ? "column" : "row", alignItems: "center", gap: narrow() ? 16 : 20 }}>
      <GlassRing parts={parts()} of={props.of} size={size()} thickness={THICKNESS} accessibilityLabel={`${props.percent}% of all levels done`}>
        <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" }}>
          <Text maxFontSizeMultiplier={1.3} style={[type.headlineLarge, { fontWeight: 400, color: colors().textHigh }]}>{`${props.percent}%`}</Text>
        </View>
      </GlassRing>
      <View style={{ flex: stacked() ? undefined : 1, alignSelf: "stretch", justifyContent: "center" }}>
        <Each of={props.categories} key={(c) => c.id}>
          {(c) => <CategoryRow category={c()} onDetails={props.onDetails} />}
        </Each>
      </View>
    </View>
  );
}

function CategoryRow(props: { category: Category; onDetails: (page: Tab | "heroes") => void }) {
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
      onPress={() => props.onDetails(about().opens)}
      android={ripple()}
      style={[pressRow, { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }]}
    >
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colors().chart[about().color].base }} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={[type.titleSmall, { flex: 1, color: colors().textHigh }]}>{about().title}</Text>
          <Text style={[type.numeralMedium, { color: colors().textHigh }]}>{`${props.category.percent}%`}</Text>
        </View>
        <Text style={[type.bodySmall, { color: props.category.running > 0 ? colors().upgrading : colors().textMedium }]}>{remain()}</Text>
      </View>
      <Icon icon={ChevronRight} tone="low" size={16} />
    </View>
  );
}

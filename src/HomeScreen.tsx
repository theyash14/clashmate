import { computed, createAnimatedValue, effect, platform, reduceMotion, safeArea, Scroll, Text, untracked, View, type JSX } from "nsh";
import { BackHandler } from "nsh/mobile";
import { Crown, Hammer, House, Timer } from "nsh-icon-lucide";
import { loadArtworkAhead } from "./ahead";
import { village } from "./data";
import { HeroesScreen } from "./HeroesScreen";
import { Icon } from "./Icon";
import { OverviewScreen } from "./OverviewScreen";
import { builderBase, page, tab, type Page } from "./place";
import { officialState, refreshOfficial, type Failure } from "./player";
import { refreshFailed, Snackbar } from "./Snackbar";
import { settled } from "./controls";
import { colors, radius, sliding, type } from "./theme";
import { BAR, barBottom, barSide, RAIL, railed } from "./layout";
import { TimersScreen } from "./TimersScreen";
import { UpgradesScreen } from "./UpgradesScreen";

/** The top-level pages with their navigation bar. */
export function HomeScreen(props: {
  top: boolean;
  onImport: () => void;
  onReminders: () => void;
  onHistory: () => void;
  onSettings: () => void;
}) {
  /** The page the app opened on shows at once. */
  const first = untracked(page);
  // Made on the first visit, then kept with its search and place in the list.
  const visited = new Set<Page>();
  const upgrades = computed(() => visited.add(page()).has("upgrades"));
  const heroes = computed(() => visited.add(page()).has("heroes"));
  const timers = computed(() => visited.add(page()).has("timers"));
  loadArtworkAhead();
  // Each failure is said once, on the page that shows the stats.
  let said: Failure | null = null;
  effect(() => {
    const { failure } = officialState();
    if (!failure || failure === said || !props.top || page() !== "overview") return;
    said = failure;
    const tag = untracked(village)?.tag;
    if (tag) queueMicrotask(() => refreshFailed(() => void refreshOfficial(tag)));
  });
  BackHandler.on("press", () => {
    if (!props.top || page() === "overview") return false;
    page.set("overview");
    return true;
  });
  return (
    <View style={{ flex: 1, flexDirection: railed() ? "row-reverse" : "column", backgroundColor: colors().background }}>
      <View style={{ flex: 1 }}>
        <PageView id="overview" still={first === "overview"}>
          <OverviewScreen
            builderBase={builderBase}
            onImport={props.onImport}
            onSettings={props.onSettings}
            onHistory={props.onHistory}
            onTimers={() => page.set("timers")}
            onDetails={(t) => {
              if (t === "heroes") return page.set("heroes");
              tab.set(t);
              page.set("upgrades");
            }}
          />
        </PageView>
        <If when={upgrades()}>
          <PageView id="upgrades" still={first === "upgrades"}>
            <UpgradesScreen
              tab={tab}
              builderBase={builderBase}
              shown={props.top && page() === "upgrades"}
              onImport={props.onImport}
              onReminders={props.onReminders}
            />
          </PageView>
        </If>
        <If when={heroes()}>
          <PageView id="heroes" still={first === "heroes"}>
            <HeroesScreen builderBase={builderBase} onImport={props.onImport} onReminders={props.onReminders} />
          </PageView>
        </If>
        <If when={timers()}>
          <PageView id="timers" still={first === "timers"}>
            <TimersScreen builderBase={builderBase} onImport={props.onImport} onReminders={props.onReminders} />
          </PageView>
        </If>
        <Snackbar />
      </View>
      <If when={railed()} else={<Bar />}>
        <Rail />
      </If>
    </View>
  );
}

/** Where a page starts its fade: from nothing, the screen would be empty for a moment. */
const FAINT = 0.4;

/** A page of the bar: it stays while another shows, and fades in when it is chosen. With `still` it is there at first. */
function PageView(props: { id: Page; still: boolean; children: JSX.Element }) {
  const shown = computed(() => page() === props.id);
  const opacity = createAnimatedValue(untracked(() => props.still) ? 1 : FAINT);
  effect(() => {
    if (!shown()) opacity.set(FAINT);
    else if (untracked(reduceMotion)) opacity.set(1);
    else opacity.timing(1, { duration: 150, easing: "easeOut" });
  });
  return <View style={{ flex: 1, display: shown() ? "flex" : "none", opacity }}>{props.children}</View>;
}

/** The labels fit side by side up to this text size, as in Android's own bars; a screen reader has them in full. */
const BAR_TEXT = 1.3;

const DESTINATIONS: { id: Page; icon: string; title: string }[] = [
  { id: "overview", icon: House, title: "Overview" },
  { id: "upgrades", icon: Hammer, title: "Upgrades" },
  { id: "heroes", icon: Crown, title: "Heroes" },
  { id: "timers", icon: Timer, title: "Timers" },
];

/** The mark of the chosen page: one for all of them, which slides from the last to the next. */
function Mark() {
  const at = computed(() => DESTINATIONS.findIndex((d) => d.id === page()));
  const ready = settled();
  return (
    <View
      style={[
        railed()
          ? { position: "absolute", left: 0, right: 0, top: 0, translate: [0, at() * 68] }
          : { position: "absolute", left: 0, top: 0, width: "25%", translate: `${at() * 100}% 0` },
        { height: 32, alignItems: "center" },
        ready() ? sliding() : undefined,
      ]}
    >
      <View style={{ width: 56, height: 32, borderRadius: radius.full, backgroundColor: railed() ? colors().accentContainer : colors().glassSelected }} />
    </View>
  );
}

function Destinations() {
  return (
    <>
      <Mark />
      <Each of={DESTINATIONS}>
        {(d) => <Destination icon={d().icon} title={d().title} selected={page() === d().id} onPress={() => page.set(d().id)} />}
      </Each>
    </>
  );
}

/** Android blurs what is behind a view from version 12 (API 31); before that the bar is solid. */
const BLURS = platform.os !== "android" || Number(platform.version) >= 31;

/** Clear glass over the page, which scrolls under it. Android 12 has no glass and shows the same colour over a blur. */
function Bar() {
  return (
    <View
      role="tablist"
      style={{
        position: "absolute",
        left: barSide(),
        right: barSide(),
        bottom: barBottom(),
        minHeight: BAR,
        flexDirection: "row",
        paddingHorizontal: 8,
        paddingVertical: 9,
        borderRadius: BAR / 2,
        backgroundColor: BLURS ? colors().glass : colors().surface1,
        backdropFilter: BLURS ? "blur(16px)" : undefined,
        glassEffect: BLURS ? "clear" : "none",
        outlineWidth: 1,
        outlineColor: colors().glassEdge,
        boxShadow: `0 6px 20px ${colors().glassShadow}`,
      }}
    >
      <View style={{ flex: 1, flexDirection: "row" }}>
        <Destinations />
      </View>
    </View>
  );
}

/** The destinations; it scrolls where the screen is low, as on a phone on its side. */
function Rail() {
  return (
    <View style={{ width: RAIL, backgroundColor: colors().surface1 }}>
      <Scroll
        scrollbar={false}
        style={{ flex: 1 }}
        contentStyle={{ paddingTop: 8 + safeArea().top, paddingBottom: 12 + safeArea().bottom }}
      >
        <View role="tablist" style={{ gap: 12 }}>
          <Destinations />
        </View>
      </Scroll>
    </View>
  );
}

function Destination(props: { icon: string; title: string; selected: boolean; onPress: () => void }) {
  return (
    <View
      role="tab"
      accessibilityLabel={`${props.title} page`}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      android={{ ripple: { color: railed() ? colors().surface3 : colors().glassSelected, borderless: true, radius: 36 } }}
      style={{ flex: railed() ? undefined : 1, minHeight: 56, alignItems: "center", gap: 4 }}
    >
      <View
        style={{
          width: 56,
          height: 32,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon icon={props.icon} tone={props.selected ? "onAccentContainer" : railed() ? "low" : "glass"} />
      </View>
      <Text
        maxFontSizeMultiplier={BAR_TEXT}
        style={[
          type.labelMedium,
          { color: props.selected ? colors().textHigh : railed() ? colors().textLow : colors().glassText },
          !railed() && { textShadow: `0 0 4px ${colors().glassHalo}` },
        ]}
      >
        {props.title}
      </Text>
    </View>
  );
}

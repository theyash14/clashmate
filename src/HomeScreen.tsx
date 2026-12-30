import { computed, createAnimatedValue, effect, reduceMotion, untracked, View, type JSX } from "nsh";
import { BackHandler } from "nsh/mobile";
import { Crown, Hammer, House, Timer } from "nsh-icon-lucide";
import { loadArtworkAhead } from "./ahead";
import { village } from "./data";
import { HeroesScreen } from "./HeroesScreen";
import { OverviewScreen } from "./OverviewScreen";
import { builderBase, page, type Page, tab } from "./place";
import { type Failure, officialState, refreshOfficial } from "./player";
import { TimersScreen } from "./TimersScreen";
import { railed } from "./ui/layout";
import { Navigation } from "./ui/Navigation";
import { say, Snackbar } from "./ui/Snackbar";
import { colors } from "./ui/theme";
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
    if (tag) queueMicrotask(() => say({ text: "Couldn’t refresh official stats", action: { label: "Retry", run: () => void refreshOfficial(tag) } }, true));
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
      <Navigation of={PAGES} chosen={page()} onChoose={(id) => page.set(id)} />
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

const PAGES: { id: Page; icon: string; title: string }[] = [
  { id: "overview", icon: House, title: "Overview" },
  { id: "upgrades", icon: Hammer, title: "Upgrades" },
  { id: "heroes", icon: Crown, title: "Heroes" },
  { id: "timers", icon: Timer, title: "Timers" },
];

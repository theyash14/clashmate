import { computed, effect, List, safeArea, Scroll, signal, Text, View, type ListRef, type Signal } from "nsh";
import { BackHandler } from "nsh/mobile";
import { Bell, ChevronRight, ClipboardPaste, FlaskConical, Info, PawPrint, Search, SlidersHorizontal, Ticket, X } from "nsh-icon-lucide";
import { arrangement, FilterSheet, untouched, UPGRADE_CHOICES } from "./arrange";
import { Outdated, plural, QueueStrip } from "./BuilderStrip";
import { catalogPhase, syncCatalog } from "./catalog";
import { artUrl, type CostLeft, goldPass, listUpgrades, type Queue, type Section, type Tab, TABS, type Upgrade, village } from "./data";
import { GoldPassSheet } from "./GoldPassSheet";
import { createSheet } from "./sheet";
import { Bar } from "./ui/Bar";
import { Action, IconButton, PressRow } from "./ui/Button";
import { PartChip } from "./ui/Choice";
import { CollapsingHeader, createCollapse } from "./ui/CollapsingHeader";
import { Icon, prefetchArtwork } from "./ui/Icon";
import { SearchInput } from "./ui/Input";
import { largeText, pageBottom, pageGutter } from "./ui/layout";
import { MoreMenu } from "./ui/Menu";
import { createFade } from "./ui/motion";
import { Note } from "./ui/Note";
import { ScrollTabs } from "./ui/ScrollTabs";
import { VillageSwitch } from "./ui/Segments";
import { colors, tabColor, type } from "./ui/theme";
import { stillNeeded, StillNeeded, UpgradeRow } from "./UpgradeRow";

const TITLES: Partial<Record<Section, string>> = {
  defenses: "Defenses",
  guardians: "Guardians",
  resources: "Resources",
  helpers: "Helpers",
  troops: "Troops",
  darkTroops: "Dark troops",
  spells: "Spells",
  sieges: "Siege machines",
  pets: "Pets",
  armyBuildings: "Army buildings",
  traps: "Traps",
  walls: "Walls",
  results: "Results",
};

/** Shorter words for the buttons of the Army tab's parts; "results" stands for all of them. */
const CHIPS: Partial<Record<Section, string>> = { results: "All", sieges: "Siege", armyBuildings: "Buildings" };

/** A row of the list; the first of its section brings the heading. */
interface Item {
  id: string;
  upgrade: Upgrade;
  heading: { title: string; count: number; queue: Queue | null } | null;
}

/** The Upgrades screen, read from SQLite again on each change. */
export function UpgradesScreen(props: {
  tab: Signal<Tab>;
  builderBase: Signal<boolean>;
  /** `false` while another page shows in its place. */
  shown: boolean;
  onImport: () => void;
  onReminders: () => void;
}) {
  const tab = props.tab;
  const searching = signal(false);
  const query = signal("");
  const hasBuilderBase = computed(() => (village()?.builderHall ?? null) !== null);
  const builderBase = computed(() => props.builderBase() && hasBuilderBase());
  const page = computed(() => listUpgrades(builderBase(), tab(), query(), arrangement()));
  /** The parts of the Army tab, which is long, and the one picked from them; the others hide. */
  const parts = computed(() => {
    const all = tab() === "army" && !query().trim() ? [...new Set(page().rows.map((u) => u.section))] : [];
    return all.length > 1 ? all : [];
  });
  const picked = signal<Section | null>(null);
  const part = computed(() => parts().find((p) => p === picked()) ?? null);
  const rows = computed(() => (part() ? page().rows.filter((u) => u.section === part()) : page().rows));
  /** The Laboratory upgrades neither pets nor buildings. */
  const lab = computed(() => (part() === "pets" || part() === "armyBuildings" ? null : page().lab));
  /** The heading of a row: how far it is where the tab or button names its kind already, else its kind. */
  const headingOf = (u: Upgrade) => {
    const named = !query().trim() && (u.section === tab() || u.section === part());
    // Any other order mixes them.
    if (!named || arrangement().sort !== "upgrading") return TITLES[u.section] ?? "";
    return u.state === "running" ? "Upgrading" : u.state === "max" ? "At the maximum" : "Next up";
  };
  const items = computed(() => {
    const counts = new Map<string, number>();
    for (const u of rows()) counts.set(headingOf(u), (counts.get(headingOf(u)) ?? 0) + u.copies);
    let before: Upgrade | null = null;
    return rows().map((upgrade): Item => {
      const title = headingOf(upgrade);
      const heading = (!before || headingOf(before) !== title) && {
        title,
        count: counts.get(title) ?? 0,
        queue: upgrade.section === "pets" && before?.section !== "pets" ? page().pets : null,
      };
      before = upgrade;
      return { id: upgrade.id, upgrade, heading: heading || null };
    });
  });
  /** Of the whole tab, so not for a part of it. */
  const summary = computed(() => {
    const { walls, progress } = page();
    if (part()) return null;
    if (walls) return { percent: Math.floor((walls.maxed / walls.total) * 100), title: `${walls.maxed} of ${walls.total} walls maxed`, detail: null, costs: walls.costs };
    if (!progress) return null;
    const { percent, left, days, worker, costs } = progress;
    return {
      percent,
      title: left ? `${plural(left, "level")} left` : "All at the maximum",
      detail: days && `${plural(days, "day")} of ${worker === "Builder" ? "builder" : worker} time`,
      costs,
    };
  });
  const arranging = signal(false);
  const passing = signal(false);
  /** The boost of what this tab is mostly about. */
  const boost = computed(() => {
    const { builder, research } = goldPass();
    const [name, percent] = tab() === "army" ? ["Research Boost", research] : ["Builder Boost", builder];
    return percent ? `${name}: next upgrades ${percent}% off` : null;
  });
  const collapse = createCollapse();
  const fade = createFade(() => `${builderBase()} ${tab()} ${part()}`);
  const sheet = createSheet(rows, { builderBase, onImport: () => props.onImport() });
  const now = sheet.now;

  let list: ListRef | undefined;
  const toTop = () => list?.scrollToOffset({ offset: 0, animated: false });
  // The other village starts at its top.
  effect(() => {
    builderBase();
    toTop();
  });
  const stopSearching = () => {
    searching.set(false);
    query.set("");
    toTop();
  };
  BackHandler.on("press", () => {
    if (!props.shown || !searching()) return false;
    stopSearching();
    return true;
  });

  const unresolved = computed(() => village()?.unresolved.filter((u) => u.builder === builderBase()) ?? []);

  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: pageGutter(720), paddingRight: pageGutter(720) - 12 }}>
        <If
          when={searching()}
          else={
            <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>
              Upgrades
            </Text>
          }
        >
          <SearchInput
            label="Search upgrades"
            value={query()}
            onChange={(text) => {
              query.set(text);
              toTop();
            }}
          />
        </If>
        <If
          when={searching()}
          else={
            <>
              <If when={village()}>
                <IconButton
                  icon={SlidersHorizontal}
                  label="Sort and filter"
                  active={!untouched(arrangement(), UPGRADE_CHOICES)}
                  onPress={() => arranging.set(true)}
                />
              </If>
              <MoreMenu
                items={[
                  { icon: Search, label: "Search upgrades", onSelect: () => searching.set(true) },
                  { icon: ClipboardPaste, label: "Import player data", onSelect: props.onImport },
                  ...(village() ? [{ icon: Ticket, label: "Gold Pass", onSelect: () => passing.set(true) }] : []),
                  { icon: Bell, label: "Notifications", onSelect: props.onReminders },
                ]}
              />
            </>
          }
        >
          <IconButton icon={X} label="Close search" onPress={stopSearching} />
        </If>
      </View>

      <View style={{ flex: 1, overflow: "hidden" }}>
        <CollapsingHeader
          collapse={collapse}
          folding={
            <If when={hasBuilderBase()}>
              <View style={{ marginHorizontal: pageGutter(720), marginBottom: 4 }}>
                <VillageSwitch builderBase={builderBase()} onChange={(on) => props.builderBase.set(on)} />
              </View>
            </If>
          }
        >
          <ScrollTabs
            of={TABS}
            chosen={query().trim() ? null : tab()}
            side={pageGutter(720)}
            onChoose={(id) => {
              stopSearching();
              tab.set(id);
            }}
          />
        </CollapsingHeader>
        <List
          ref={(node) => (list = node)}
          testID="upgrades"
          scrollValue={collapse.scroll}
          each={items()}
          keyExtractor={(i) => i.id}
          estimatedItemSize={104}
          keyboardDismissMode="on-drag"
          onPrefetch={({ first, last }) => {
            for (const { art } of rows().slice(first, last + 1)) if (art) prefetchArtwork(artUrl(art));
          }}
          style={{ flex: 1, opacity: fade }}
          contentStyle={{ paddingHorizontal: pageGutter(720), paddingTop: 8 + collapse.height(), paddingBottom: 32 + pageBottom() }}
          header={
            <View style={{ gap: 12, paddingBottom: 8 }}>
              <Outdated now={now()} />
              <If when={summary()}>
                {(of) => <Summary percent={of().percent} title={of().title} detail={of().detail || null} costs={of().costs} color={tabColor(tab())} />}
              </If>
              <If when={boost()}>
                {(text) => (
                  <PressRow
                    label={`${text()}. Change`}
                    onPress={() => passing.set(true)}
                    style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}
                  >
                    <Icon icon={Ticket} size={20} tone="medium" />
                    <Text style={[type.bodyMedium, { flex: 1, color: colors().textHigh }]}>{text()}</Text>
                    <Icon icon={ChevronRight} size={18} tone="low" />
                  </PressRow>
                )}
              </If>
              <If when={village()?.catalogReady && unresolved().length}>
                {(n) => (
                  <Note
                    icon={Info}
                    text={`${builderBase() ? "Builder Base" : "Home Village"}: ${n() === 1 ? "1 item isn’t" : `${n()} items aren’t`} in the game data, so this page leaves ${n() === 1 ? "it" : "them"} out.`}
                  />
                )}
              </If>
              <If when={parts().length}>
                <Parts
                  of={parts()}
                  picked={part()}
                  onPick={(p) => {
                    picked.set(p);
                    toTop();
                  }}
                />
              </If>
              <If when={lab()}>
                {(lab) => (
                  <QueueStrip
                    icon={FlaskConical}
                    name={builderBase() ? "Star Laboratory" : "Laboratory"}
                    short={builderBase() ? "Star Lab" : "Lab"}
                    queue={lab()}
                    now={now()}
                  />
                )}
              </If>
            </View>
          }
          empty={
            <View style={{ gap: 16, paddingVertical: 24 }}>
              <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
                {!village()
                  ? "Import your player data to see your upgrades."
                  : village()?.catalogReady === false
                  ? "Your upgrades show here once the game data has downloaded."
                  : query().trim()
                    ? `Nothing matches “${query().trim()}”.`
                    : arrangement().show.length < UPGRADE_CHOICES.show.length
                      ? "Nothing matches your filters."
                      : "Nothing here in your last import."}
              </Text>
              <If when={!village()}>
                <Action icon={ClipboardPaste} label="Import player data" primary onPress={props.onImport} />
              </If>
              <If when={village()?.catalogReady === false}>
                <Action
                  label={catalogPhase() === "loading" ? "Downloading game data" : "Download game data"}
                  disabled={catalogPhase() === "loading"}
                  onPress={() => void syncCatalog(true)}
                />
              </If>
            </View>
          }
        >
          {(item) => (
            <View>
              <If when={item().heading}>
                {(heading) => (
                  <>
                    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingTop: 20, paddingBottom: 4 }}>
                      <Text role="header" accessibilityLabel={`${heading().title}, ${heading().count}`} style={[type.titleMedium, { color: colors().textHigh }]}>{heading().title}</Text>
                      <Text importantForAccessibility="no" style={[type.numeralSmall, { color: colors().textLow }]}>{`${heading().count}`}</Text>
                    </View>
                    <If when={heading().queue}>
                      {(queue) => <QueueStrip icon={PawPrint} name="Pet House" short="Pet House" queue={queue()} now={now()} />}
                    </If>
                  </>
                )}
              </If>
              <UpgradeRow
                item={item().upgrade}
                now={now()}
                onOpen={() => sheet.open(item().upgrade)}
                onStart={() => sheet.start(item().upgrade)}
              />
            </View>
          )}
        </List>
      </View>

      <GoldPassSheet open={passing()} onClose={() => passing.set(false)} />
      <sheet.Sheet />
      <FilterSheet
        open={arranging()}
        value={arrangement()}
        choices={UPGRADE_CHOICES}
        onClose={() => arranging.set(false)}
        onApply={(to) => {
          arrangement.set(to);
          toTop();
        }}
      />
    </View>
  );
}

/** Buttons for all parts of a tab or one of them, in a line that scrolls from edge to edge. */
function Parts(props: { of: Section[]; picked: Section | null; onPick: (part: Section | null) => void }) {
  return (
    <Scroll
      horizontal
      scrollbar={false}
      role="radiogroup"
      accessibilityLabel="Parts of the army"
      style={{ flexGrow: 0, marginHorizontal: -pageGutter(720) }}
      contentStyle={{ flexDirection: "row", gap: 8, paddingHorizontal: pageGutter(720) }}
    >
      <Each of={[null, ...props.of]} key={(part) => part ?? "all"}>
        {(part) => (
          <PartChip
            title={CHIPS[part() ?? "results"] ?? TITLES[part() ?? "results"] ?? ""}
            checked={props.picked === part()}
            onPress={() => props.onPick(part())}
          />
        )}
      </Each>
    </Scroll>
  );
}

/** How far the tab is: a large percentage, what is left, a bar, and what that still costs. */
function Summary(props: { percent: number; title: string; detail: string | null; costs: CostLeft[]; color: string }) {
  return (
    <View
      accessible
      accessibilityLabel={[`${props.percent}%`, props.title, props.detail, stillNeeded(props.costs)].filter(Boolean).join(", ")}
      style={{ gap: 12, paddingVertical: 8 }}
    >
      <View style={{ flexDirection: "row", flexWrap: largeText() ? "wrap" : "nowrap", alignItems: "center", columnGap: 16 }}>
        <Text maxFontSizeMultiplier={1.3} style={[type.displaySmall, { fontSize: 48, lineHeight: 52, fontWeight: 400, color: colors().textHigh }]}>
          {`${props.percent}%`}
        </Text>
        <View style={{ flexShrink: 1 }}>
          <Text style={[type.titleSmall, { color: colors().textHigh }]}>{props.title}</Text>
          <If when={props.detail}>
            {(detail) => <Text style={[type.bodySmall, { color: colors().textMedium }]}>{detail()}</Text>}
          </If>
        </View>
      </View>
      <Bar percent={props.percent} color={props.color} height={8} moves />
      <If when={props.costs.length}>
        <StillNeeded costs={props.costs} />
      </If>
    </View>
  );
}

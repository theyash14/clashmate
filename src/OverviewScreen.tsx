import { batch, cleanup, computed, createAnimatedValue, effect, Image, linkedSignal, reduceMotion, safeArea, Scroll, signal, Text, View, type ScrollRef, type ViewRef } from "nsh";
import { ChevronDown, ClipboardPaste, History, Info, Settings as SettingsIcon } from "nsh-icon-lucide";
import { BuilderStrip, Outdated } from "./BuilderStrip";
import { catalogPhase, syncCatalog } from "./catalog";
import { createTimerClock } from "./clock";
import { amount, artUrl, dayTitle, duration, goldPass, moment, overview, type Overview, type Profile, spokenDuration, type Tab, updated, village } from "./data";
import { FocusCard } from "./FocusCard";
import { hasBuilderBase, inBuilderBase, showBuilderBase, spot } from "./place";
import { failureText, officialState, refreshOfficial } from "./player";
import { DeleteProfileDialog, ProfilesSheet } from "./ProfileSheets";
import { CATEGORIES, type Picked, ProgressChart } from "./ProgressChart";
import { GoldPassHint } from "./PotionStrip";
import { createSheet } from "./sheet";
import { TimerRow } from "./TimerRow";
import { removed } from "./timers";
import { TimerSheet } from "./TimerSheets";
import { Action, IconButton, PressRow, TextAction } from "./ui/Button";
import { Artwork, artworkLoaded, createArtwork, Icon, ResourceIcon, sharpSize } from "./ui/Icon";
import { largeText, pageBottom, pageGutter, twoColumns } from "./ui/layout";
import { createFade } from "./ui/motion";
import { Note } from "./ui/Note";
import { PULL, RefreshIndicator } from "./ui/RefreshIndicator";
import { VillageSwitch } from "./ui/Segments";
import { colors, radius, type } from "./ui/theme";
import { UpdateButton, UpdateSheet } from "./UpdateSheet";

/** The timers that show before "View all". */
const FIRST_TIMERS = 4;
/** Room that a page gets below its end while a part of the progress opens or closes: more than either ever takes. */
const ROOM = 2000;
/** How long the page glides to what opened, or to its new end, in milliseconds. */
const GLIDE = 240;

/** Builders, timers, progress and official stats of one village. */
export function OverviewScreen(props: {
  onImport: () => void;
  onSettings: () => void;
  onHistory: () => void;
  onDetails: (page: Tab | "heroes") => void;
  onTimers: () => void;
}) {
  const data = computed(() => overview(inBuilderBase()));
  const switching = signal(false);
  const deleting = signal<Profile | null>(null);
  const updating = signal(false);
  const fade = createFade(() => inBuilderBase());
  /** The part of the progress that shows more; another village starts with none. */
  const picking = signal<{ of: string; id: Picked }>({ of: "", id: null });
  const shownVillage = computed(() => `${village()?.tag} ${inBuilderBase()}`);
  const picked = computed(() => (picking().of === shownVillage() ? picking().id : null));
  const room = signal(0);
  let top: ViewRef | undefined;
  let progress: ViewRef | undefined;
  let end: ViewRef | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    clearTimeout(settling);
    stop();
  });
  /** Shows what a part opens above the bar. A page that gets too short for where it stands glides to its new end: without the room it would jump. */
  const pick = async (id: Picked) => {
    clearTimeout(settling);
    settling = setTimeout(() => room.set(0), 500);
    batch(() => {
      room.set(ROOM);
      picking.set({ of: shownVillage(), id });
    });
    stop();
    const [last, page, first, shown] = await Promise.all([end?.measure(), scroll?.measure(), top?.measure(), progress?.measure()]);
    if (!last || !page || !first || !shown || picked() !== id) return;
    const below = (m: typeof last) => m.pagePosition.y + m.bounds.size.height - page.pagePosition.y - page.bounds.size.height;
    const from = page.pagePosition.y - first.pagePosition.y;
    // Only the room that it needs, so that nobody can scroll into the empty rest.
    const missing = Math.max(0, -below(last));
    room.set(missing);
    const by = missing ? -missing : id ? Math.max(0, Math.min(below(shown), shown.pagePosition.y - page.pagePosition.y)) : 0;
    if (!by) return;
    closing = by < 0;
    // By hand: after a fling, Android's own animated scroll (`reveal` or `scrollTo`) runs far past its goal.
    const start = performance.now();
    const step = () => {
      const part = reduceMotion() ? 1 : Math.min(1, (performance.now() - start) / GLIDE);
      scroll?.scrollTo({ y: from + by * (1 - (1 - part) ** 3), animated: false });
      if (part < 1) gliding = requestAnimationFrame(step);
    };
    step();
  };
  const sheet = createSheet(() => (data()?.categories ?? []).flatMap((c) => c.next), { builderBase: inBuilderBase, onImport: () => props.onImport() });
  let scroll: ScrollRef | undefined;
  /** The frame that moves the page on. A finger stops it, unless the page is getting shorter: it would jump then. */
  let gliding = 0;
  let closing = false;
  const stop = () => cancelAnimationFrame(gliding);
  // The other village starts at its top.
  effect(() => {
    inBuilderBase();
    stop();
    scroll?.scrollTo({ y: 0, animated: false });
  });

  const league = createArtwork(() => village()?.leagueIcon ?? null);
  /** The league's icon, or the Town Hall until there is one. */
  const avatar = computed(() => {
    const hall = village()?.hallArt;
    return league.url() ?? (hall ? artUrl(hall) : null);
  });

  const pull = createAnimatedValue(0);
  const player = computed(() => village()?.tag);
  /** Only a pull shows its mark: the refresh when the app opens stays quiet. It goes with its profile. */
  const pulled = linkedSignal(() => (player(), false));
  const refresh = () => {
    const tag = village()?.tag;
    if (!tag) return;
    pulled.set(true);
    void refreshOfficial(tag).then(() => {
      if (village()?.tag === tag) pulled.set(false);
    });
  };

  const { now } = createTimerClock(() => data()?.timers ?? []);

  /** The timer whose sheet is open; closed again on another page or profile. */
  const timerId = linkedSignal<number | null>(() => (spot(), null));
  const openTimer = (of: Overview["timers"][number]) => timerId.set(of.id);
  const timer = computed(() => data()?.timers.find((t) => t.id === timerId()) ?? null);
  // A removed timer stays in its sheet while that closes.
  let last: Overview["timers"][number] | null = null;
  const shownTimer = computed(() => (last = timer() ?? last));

  const hallName = computed(() => (data()?.hall ? `${inBuilderBase() ? "Builder" : "Town"} Hall ${data()?.hall}` : ""));

  return (
    <View onTouchStartCapture={() => closing || stop()} style={{ flex: 1, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingHorizontal: pageGutter(1040) - 12 }}>
        <PressRow
          label={`Profiles, ${village()?.name ?? "none yet"}`}
          onPress={() => switching.set(true)}
          style={{ flexShrink: 1, marginHorizontal: 0, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 }}
        >
          <If when={village()}>
            <Artwork url={avatar()} size={40} corner={radius.md} bare />
          </If>
          <View style={{ flexShrink: 1 }}>
            <Text maxFontSizeMultiplier={1.4} style={[type.titleLarge, { color: colors().textHigh, numberOfLines: 1 }]}>{village()?.name ?? "ClashMate"}</Text>
            <If when={hallName()}>
              <Text maxFontSizeMultiplier={1.4} style={[type.bodySmall, { color: colors().textMedium, numberOfLines: 1 }]}>{hallName()}</Text>
            </If>
          </View>
          <Icon icon={ChevronDown} tone="medium" size={20} />
        </PressRow>
        <View style={{ flex: 1 }} />
        <UpdateButton onPress={() => updating.set(true)} />
        <If when={village()}>
          <IconButton icon={ClipboardPaste} label="Import player data" onPress={props.onImport} />
        </If>
        <IconButton icon={History} label="History" onPress={props.onHistory} />
        <IconButton icon={SettingsIcon} label="Settings" onPress={props.onSettings} />
      </View>
      <View style={{ flex: 1 }}>
        <Scroll
          ref={(node) => (scroll = node)}
          testID="overview"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: pageGutter(1040), paddingBottom: 24 + pageBottom() + room(), gap: 24 }}
          refreshing={pulled()}
          onRefresh={village() ? refresh : undefined}
          pullValue={pull}
          refreshIndicator={{ height: PULL }}
        >
          <View ref={(node) => (top = node)} style={{ position: "absolute", top: 0, left: 0, width: 1, height: 1 }} />
          <If when={village()} else={<Welcome onImport={props.onImport} />}>
            <If when={goldPass().ask || goldPass().guess}><GoldPassHint /></If>
            <Outdated now={now()} />
            <If when={hasBuilderBase()}>
              <VillageSwitch builderBase={inBuilderBase()} onChange={(on) => showBuilderBase(on)} />
            </If>
            {/* The stats stand under the timers when there are two columns, else after the progress. */}
            <View style={{ flexDirection: twoColumns() ? "row" : "column", gap: 24, opacity: fade }}>
              <View style={{ flex: twoColumns() ? 1 : undefined, gap: 24 }}>
                <If when={data()}>
                  {(d) => (
                    <View style={{ gap: 12 }}>
                      <BuilderStrip builders={d().builders} now={now()} below={d().timers[0]?.endsAt ?? null} />
                      <If when={d().timers[0]}>{(timer) => <Next timer={timer()} now={now()} onOpen={() => openTimer(timer())} />}</If>
                      <If when={d().timers.length > 1}>
                        <Timers timers={d().timers} now={now()} onOpen={openTimer} onAll={props.onTimers} />
                      </If>
                    </View>
                  )}
                </If>
                <If when={twoColumns()}>
                  <Stats stats={data()?.stats ?? null} now={now()} />
                </If>
              </View>
              <View style={{ flex: twoColumns() ? 1 : undefined }}>
                <Reach ref={(node) => (progress = node)} />
                <SectionHeader
                  title="Progress"
                  detail=""
                  action="Details"
                  of={picked() ? CATEGORIES[picked()!].title : undefined}
                  onAction={() => props.onDetails(CATEGORIES[picked() ?? "defenses"].opens)}
                />
                <If when={village()?.catalogReady === false}>
                  <If when={catalogPhase() !== "loading"} else={<Placeholder label="Downloading game data" rows={4} art={72} />}>
                    <View style={{ gap: 16 }}>
                      <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
                        Your import is saved. Progress shows here once the game data has downloaded.
                      </Text>
                      <Action label="Download game data" onPress={() => void syncCatalog(true)} />
                    </View>
                  </If>
                </If>
                <If when={data()?.categories.length}>
                  <ProgressChart categories={data()?.categories ?? []} percent={data()?.percent ?? 0} of={shownVillage()} picked={picked()} onPick={(id) => void pick(id)} onOpen={sheet.open} />
                </If>
              </View>
            </View>
            <If when={!twoColumns()}>
              <View style={{ opacity: fade }}>
                <Stats stats={data()?.stats ?? null} now={now()} />
              </View>
            </If>
            <View style={{ height: 0, marginTop: -24 }}>
              <Reach ref={(node) => (end = node)} />
            </View>
          </If>
        </Scroll>
        <RefreshIndicator pull={pull} refreshing={pulled()} />
      </View>
      <sheet.Sheet />
      <TimerSheet
        open={timer() !== null}
        timer={shownTimer()}
        now={now()}
        onClose={() => timerId.set(null)}
        onRemove={() => {
          const id = timerId();
          timerId.set(null);
          if (id !== null) removed(`t${id}`);
        }}
      />
      <ProfilesSheet
        open={switching()}
        now={now()}
        onClose={() => switching.set(false)}
        onImport={() => {
          switching.set(false);
          props.onImport();
        }}
        onDelete={(profile) => {
          switching.set(false);
          deleting.set(profile);
        }}
      />
      <UpdateSheet open={updating()} onClose={() => updating.set(false)} />
      <DeleteProfileDialog profile={deleting()} onClose={() => deleting.set(null)} />
    </View>
  );
}

/** What has to show of the view it stands in: all of it, clear of the bar. */
function Reach(props: { ref: (node: ViewRef) => void }) {
  return <View ref={props.ref} style={{ position: "absolute", top: 0, right: 0, bottom: -(24 + pageBottom()), left: 0 }} />;
}

/** Where rows are on their way for the first time. */
function Placeholder(props: { label: string; rows: number; art: number }) {
  const bar = (width: number) => (
    <View style={{ width, height: 12, borderRadius: radius.full, backgroundColor: colors().surface2 }} />
  );
  return (
    <View
      role="progressbar"
      accessibilityLabel={props.label}
      style={{ gap: 16, padding: 16, borderRadius: radius.xl, backgroundColor: colors().surface1 }}
    >
      <Each of={Array.from({ length: props.rows }, (_, i) => i)} key={(i) => i}>
        {() => (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ width: props.art, height: props.art, borderRadius: radius.md, backgroundColor: colors().surface2 }} />
            <View style={{ flex: 1, gap: 8 }}>
              {bar(160)}
              {bar(96)}
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** For a profile without any import, as one moved from the Kotlin app can be. */
function Welcome(props: { onImport: () => void }) {
  return (
    <View style={{ gap: 16 }}>
      <Text role="header" style={[type.headlineLarge, { color: colors().textHigh }]}>No player data yet</Text>
      <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
        Copy your player data in the game, then import it to see your builders, timers and progress.
      </Text>
      <Action icon={ClipboardPaste} label="Import player data" primary onPress={props.onImport} />
    </View>
  );
}

function SectionHeader(props: { title: string; detail: string; action?: string | null; /** What the action is for, when not all of it. */ of?: string; onAction?: () => void }) {
  return (
    <View style={{ minHeight: 48, flexDirection: "row", flexWrap: largeText() ? "wrap" : "nowrap", alignItems: "center", gap: 8 }}>
      <Text role="header" accessibilityLabel={[props.title, props.detail].filter(Boolean).join(", ")} style={[type.titleMedium, { flexShrink: 1, color: colors().textHigh }]}>{props.title}</Text>
      <Text importantForAccessibility="no" style={[type.numeralSmall, { flexGrow: 1, flexShrink: 1, color: colors().textLow }]}>{props.detail}</Text>
      <If when={props.action}>
        {(action) => <TextAction end label={action()} accessibilityLabel={`${action()}, ${props.of ?? props.title}`} onPress={() => props.onAction?.()} />}
      </If>
    </View>
  );
}

/** What finishes first, or already has: the one thing that stands out on the page. */
function Next(props: { timer: Overview["timers"][number]; now: number; onOpen: () => void }) {
  const ready = computed(() => props.timer.endsAt <= props.now);
  const step = computed(() => (props.timer.from === null ? "" : `Level ${props.timer.from} → ${props.timer.to}`));
  const left = computed(() => duration(props.timer.endsAt - props.now));
  const when = computed(() => {
    const { time } = moment(props.timer.endsAt);
    const day = dayTitle(props.timer.endsAt, props.now);
    return `${day === "Today" ? "Today" : moment(props.timer.endsAt).day} at ${time}`;
  });
  return (
    <FocusCard
      label={ready() ? "Finished" : "Next to finish"}
      time={ready() ? "Ready" : left()}
      ready={ready()}
      title={props.timer.title}
      detail={[step(), ready() ? "" : when()].filter(Boolean).join(" · ")}
      art={props.timer.art}
      endsAt={props.timer.endsAt}
      seconds={props.timer.seconds}
      faster={props.timer.faster}
      now={props.now}
      accessibilityLabel={`${ready() ? "Finished" : "Next to finish"}: ${props.timer.title}, ${step()}. ${ready() ? "Ready" : `${spokenDuration(props.timer.endsAt - props.now)} left`}`}
      onPress={props.onOpen}
    />
  );
}

/** The timers after the first: what has finished too, then what still runs. */
function Timers(props: { timers: Overview["timers"]; now: number; onOpen: (timer: Overview["timers"][number]) => void; onAll: () => void }) {
  const finished = (t: Overview["timers"][number]) => t.endsAt <= props.now;
  const parts = computed(() => {
    const rest = props.timers.slice(1);
    const shown = props.timers.slice(1, FIRST_TIMERS);
    const part = (title: string, of: (t: Overview["timers"][number]) => boolean) => ({
      title,
      count: rest.filter(of).length,
      timers: shown.filter(of),
    });
    return [
      part("Also finished", finished),
      part(finished(props.timers[0]) ? "In progress" : "Also running", (t) => !finished(t)),
    ].filter((p) => p.timers.length > 0);
  });
  return (
    <Each of={parts()} key={(p) => p.title}>
      {(p, at) => (
        <View>
          <SectionHeader
            title={p().title}
            detail={`${p().count}`}
            action={at() === 0 && props.timers.length > FIRST_TIMERS ? "View all" : null}
            onAction={props.onAll}
          />
          <Each of={p().timers} key={(t) => t.id}>
            {(t, i) => (
              <View style={{ borderTopWidth: i() > 0 ? 1 : 0, borderColor: colors().outlineSubtle }}>
                <TimerRow timer={t()} now={props.now} onOpen={() => props.onOpen(t())} />
              </View>
            )}
          </Each>
        </View>
      )}
    </Each>
  );
}

function Stats(props: { stats: Overview["stats"]; now: number }) {
  return (
    <View style={{ gap: 12 }}>
      <SectionHeader
        title="Player stats"
        detail={!props.stats ? "" : officialState().loading ? "Refreshing" : `Updated ${updated(props.stats.updatedAt, props.now)}`}
        action={officialState().loading ? null : "Refresh"}
        onAction={() => {
          const tag = village()?.tag;
          if (tag) void refreshOfficial(tag);
        }}
      />
      <If
        when={props.stats}
        else={
          <If when={!officialState().loading} else={<Placeholder label="Loading official stats" rows={3} art={40} />}>
            <Note
              icon={Info}
              text={((f) => (f ? failureText(f) : "No stats yet."))(officialState().failure)}
            />
          </If>
        }
      >
        {(stats) => <Poster stats={stats()} />}
      </If>
    </View>
  );
}

/** How wide the picture of the league stands beside its name. */
const PICTURE = 164;

/** The league with its troop, the player's records and the clan. */
function Poster(props: { stats: NonNullable<Overview["stats"]> }) {
  const troop = createArtwork(() => (props.stats.picture ? artUrl(props.stats.picture) : null));
  const icon = createArtwork(() => (troop.url() ? null : props.stats.leagueIcon));
  const picture = computed(() => troop.url() ?? icon.url());
  const side = computed(() => (picture() ? sharpSize(picture()!, troop.url() ? PICTURE : PICTURE / 2) : null));
  const badge = createArtwork(() => props.stats.clanBadge);
  const trophies = computed(() => `${amount(props.stats.trophies)} trophies`);
  const records = computed(() => {
    const s = props.stats;
    const record = (label: string, n: number | null, art: string) => (n === null ? [] : [{ label, value: amount(n), art: artUrl(art) }]);
    return [
      ...record("Best trophies", s.bestTrophies, "bot/icons/trophy.png"),
      ...record("War stars", s.warStars, "bot/icons/war_star.png"),
      ...record("Capital gold given", s.capitalGold, "resources/capital_gold.webp"),
    ];
  });
  return (
    <View style={{ gap: 24 }}>
      <View style={{ flexDirection: largeText() ? "column-reverse" : "row", alignItems: largeText() ? "stretch" : "center" }}>
        <View accessible accessibilityLabel={[props.stats.league, trophies()].filter(Boolean).join(", ")} style={{ flex: largeText() ? undefined : 1, gap: 4 }}>
          {/* Beside the picture, the longest names just fit a narrow phone. */}
          <Text maxFontSizeMultiplier={largeText() ? undefined : 1.15} style={[type.headlineLarge, { color: colors().textHigh }]}>
            {/* The kind of league on its own line, as "Titan" over "League 25". */}
            {props.stats.league?.replace(" League", "\nLeague") ?? trophies()}
          </Text>
          <If when={props.stats.league}>
            <Text style={[type.bodyLarge, { color: colors().textMedium }]}>{trophies()}</Text>
          </If>
        </View>
        <If when={picture()}>
          {(url) => (
            <View style={{ width: PICTURE, height: PICTURE, marginRight: largeText() ? 0 : -16, alignSelf: "center", alignItems: "center", justifyContent: "center" }}>
              <Image
                testID={troop.url() ? "league-troop" : "league-icon"}
                src={url()}
                fadeDuration={0}
                onLoad={({ size }) => artworkLoaded(picture(), size)}
                onError={troop.url() ? troop.fail : icon.fail}
                style={{
                  width: side() ?? PICTURE / 2,
                  height: side() ?? PICTURE / 2,
                  opacity: side() === null ? 0 : 1,
                  objectFit: "contain",
                }}
              />
            </View>
          )}
        </If>
      </View>
      <View style={{ flexDirection: largeText() ? "column" : "row", flexWrap: largeText() ? "nowrap" : "wrap", justifyContent: records().length > 2 ? "space-between" : "flex-start", columnGap: 12, rowGap: 16 }}>
        <Each of={records()} key={(r) => r.label}>
          {(r) => (
            <View accessible accessibilityLabel={`${r().label}, ${r().value}`} style={{ gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <ResourceIcon url={r().art} size={22} />
                <Text style={[type.headlineSmallLight, { color: colors().textHigh }]}>{r().value}</Text>
              </View>
              <Text style={[type.bodySmall, { color: colors().textMedium }]}>{r().label}</Text>
            </View>
          )}
        </Each>
      </View>
      <If when={props.stats.clan}>
        {(clan) => (
          <View accessible style={{ flexDirection: largeText() ? "column" : "row", alignItems: largeText() ? "stretch" : "center", justifyContent: "space-between", columnGap: 12, rowGap: 4 }}>
            <View style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <If when={badge.url()}>
                {(url) => <Image testID="clan-badge" src={url()} fadeDuration={0} onError={badge.fail} style={{ width: 32, height: 32, objectFit: "contain" }} />}
              </If>
              <Text style={[type.titleMedium, { flexShrink: 1, color: colors().textHigh }]}>{clan()}</Text>
            </View>
            <If when={props.stats.warOptedIn !== null}>
              <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{`Opted ${props.stats.warOptedIn ? "in to" : "out of"} clan war`}</Text>
            </If>
          </View>
        )}
      </If>
    </View>
  );
}

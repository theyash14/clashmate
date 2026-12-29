import { cleanup, computed, effect, safeArea, Scroll, signal, Text, View, type ScrollRef, type Signal } from "nsh";
import { Bell, ClipboardPaste, Plus, SlidersHorizontal, TimerOff } from "nsh-icon-lucide";
import { BuilderStrip, Outdated } from "./BuilderStrip";
import { arrangeTimers, FilterSheet, timerArrangement, TIMER_CHOICES, untouched } from "./arrange";
import { Action, IconButton, MoreMenu, TextAction, VillageSwitch } from "./controls";
import { artUrl, changed, comingDay, duration, moment, overview, village, type Timer } from "./data";
import { Artwork, Icon } from "./Icon";
import { Figure } from "./SheetHead";
import { removed, started } from "./Snackbar";
import { createFade, smoothly } from "./motion";
import { page } from "./place";
import { colors, divider, finishing, pressRow, radius, ripple, type } from "./theme";
import { largeText, low, pageBottom, pageGutter } from "./layout";
import { spokenTimer, TimerRow } from "./TimerRow";
import { StartTimerSheet, TimerSheet } from "./TimerSheets";
import { Progress, TimeText } from "./UpgradeRow";

const seconds = () => Math.floor(Date.now() / 1000);

/** How long a finished timer stays in its place: its green takes 600 ms, and then it can be read. */
const HOLD = 1500;

/** The timers of one village: what is ready, then the next to finish, large, and the rest by the day they end. */
export function TimersScreen(props: { builderBase: Signal<boolean>; onImport: () => void; onReminders: () => void }) {
  const hasBuilderBase = computed(() => (village()?.builderHall ?? null) !== null);
  const builderBase = computed(() => props.builderBase() && hasBuilderBase());
  const data = computed(() => overview(builderBase()));
  const timers = computed(() => data()?.timers ?? []);
  const starting = signal(false);
  const fade = createFade(() => builderBase());
  let scroll: ScrollRef | undefined;
  // The other village starts at its top.
  effect(() => {
    builderBase();
    scroll?.scrollTo({ y: 0, animated: false });
  });

  const now = signal(seconds());
  const clock = setInterval(() => {
    const before = now();
    now.set(seconds());
    const over = timers().filter((t) => t.endsAt > before && t.endsAt <= now());
    if (!over.length) return;
    // One that ended while the app was away is ready at once.
    if (page() === "timers" && now() - before <= 2) hold(over.map((t) => t.id));
    // A finished timer frees its builder.
    changed();
  }, 1000);
  /** Those that finished before the player's eyes: they turn green in their place, then move to the ready ones. */
  const held = signal<ReadonlySet<number>>(new Set());
  let moving: ReturnType<typeof setTimeout> | undefined;
  const hold = (ids: number[]) => {
    held.update((old) => new Set([...old, ...ids]));
    clearTimeout(moving);
    moving = setTimeout(() => {
      if (page() === "timers") smoothly(() => held.set(new Set()));
      else held.set(new Set());
    }, HOLD);
  };
  cleanup(() => {
    clearInterval(clock);
    clearTimeout(moving);
  });

  const arranging = signal(false);
  const listed = computed(() => arrangeTimers(timers(), now()));
  const ready = computed(() => listed().filter((t) => t.endsAt <= now() && !held().has(t.id)));
  const running = computed(() => listed().filter((t) => t.endsAt > now() || held().has(t.id)));

  const selectedId = signal<number | null>(null);
  const found = computed(() => timers().find((t) => t.id === selectedId()) ?? null);
  // A removed timer stays in its sheet while that closes.
  let last: Timer | null = null;
  const selected = computed(() => (last = found() ?? last));

  return (
    <View style={{ flex: 1, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: pageGutter(640), paddingRight: pageGutter(640) - 12 }}>
        <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>Timers</Text>
        <If when={timers().length > 0}>
          <IconButton
            icon={SlidersHorizontal}
            label="Sort and filter"
            active={!untouched(timerArrangement(), TIMER_CHOICES)}
            onPress={() => arranging.set(true)}
          />
        </If>
        <MoreMenu
          items={[
            ...(village()?.catalogReady ? [{ icon: Plus, label: "Start a timer", onSelect: () => starting.set(true) }] : []),
            { icon: ClipboardPaste, label: "Import player data", onSelect: props.onImport },
            { icon: Bell, label: "Notifications", onSelect: props.onReminders },
          ]}
        />
      </View>
      <Scroll ref={(node) => (scroll = node)} testID="timers" style={{ flex: 1 }} contentStyle={{ paddingHorizontal: pageGutter(640), paddingBottom: 24 + pageBottom(), gap: 12 }}>
        <If when={data()}>
          {(d) => (
            <View style={{ gap: 12 }}>
              <If when={hasBuilderBase()}>
                <VillageSwitch builderBase={builderBase()} onChange={(on) => props.builderBase.set(on)} />
              </If>
              <View style={{ opacity: fade }}>
                <BuilderStrip builders={d().builders} now={now()} />
              </View>
            </View>
          )}
        </If>
        <Outdated now={now()} />
        <View style={{ gap: 12, opacity: fade }}>
          <If when={timers().length === 0}>
            <None onImport={props.onImport} onStart={village()?.catalogReady ? () => starting.set(true) : undefined} />
          </If>
          <If when={timers().length > 0 && listed().length === 0}>
            <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
              Nothing matches your filters.
            </Text>
          </If>
          <Part title="Ready" timers={ready()} now={now()} onOpen={(t) => selectedId.set(t.id)} />
          {/* By name, the days have no order. */}
          <If
            when={timerArrangement().sort === "time"}
            else={<Part title="In progress" timers={running()} now={now()} onOpen={(t) => selectedId.set(t.id)} />}
          >
            <If when={running()[0]}>{(t) => <Next timer={t()} now={now()} onOpen={() => selectedId.set(t().id)} />}</If>
            <If when={running().length > 1}>
              <Later timers={running().slice(1)} now={now()} onOpen={(t) => selectedId.set(t.id)} />
            </If>
          </If>
        </View>
      </Scroll>
      <TimerSheet
        open={found() !== null}
        timer={selected()}
        now={now()}
        onClose={() => selectedId.set(null)}
        onRemove={() => {
          const id = selectedId();
          selectedId.set(null);
          if (id !== null) removed(`t${id}`);
        }}
      />
      <StartTimerSheet
        open={starting()}
        builderBase={builderBase()}
        builders={data()?.builders ?? null}
        now={now()}
        onClose={() => {
          starting.set(false);
          now.set(seconds());
        }}
        onStart={started}
        onImport={() => {
          starting.set(false);
          props.onImport();
        }}
      />
      <FilterSheet
        open={arranging()}
        value={timerArrangement()}
        choices={TIMER_CHOICES}
        onClose={() => arranging.set(false)}
        onApply={(to) => timerArrangement.set(to)}
      />
    </View>
  );
}

const levels = (timer: Timer) => (timer.from === null ? "" : `Level ${timer.from} → ${timer.to}`);

/** The next upgrade to finish: its time, what it is and when it is done. */
export function Next(props: { timer: Timer; now: number; onOpen?: () => void }) {
  const over = computed(() => props.timer.endsAt <= props.now);
  const label = computed(() => (over() ? "Finished" : "Next to finish"));
  const done = computed(() => {
    const day = comingDay(props.timer.endsAt, props.now);
    return `Done ${/^To/.test(day) ? day.toLowerCase() : day} at ${moment(props.timer.endsAt).time}`;
  });
  return (
    <View
      accessible
      role={props.onOpen ? "button" : undefined}
      accessibilityLabel={`${label()}: ${spokenTimer(props.timer, props.now)}. ${done()}`}
      onPress={() => props.onOpen?.()}
      android={ripple(props.onOpen !== undefined)}
      style={[pressRow, { gap: 12, paddingVertical: 8 }]}
    >
      <View style={{ flexDirection: largeText() ? "column-reverse" : "row", alignItems: largeText() ? "stretch" : "center" }}>
        <View style={{ flex: largeText() ? undefined : 1, gap: 4 }}>
          <Text style={[type.labelMedium, { color: colors().textMedium }]}>{label()}</Text>
          <Text maxFontSizeMultiplier={1.4} style={[type.displaySmall, { fontWeight: 400, color: over() ? colors().ready : colors().textHigh }, over() ? finishing() : undefined]}>
            {over() ? "Ready" : duration(props.timer.endsAt - props.now)}
          </Text>
          <Text style={[type.titleMedium, { color: colors().textHigh }]}>{props.timer.title}</Text>
          <If when={levels(props.timer)}>
            {(text) => <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{text()}</Text>}
          </If>
        </View>
        <View style={{ width: 136, height: 136, alignSelf: "center", alignItems: "center", justifyContent: "center" }}>
          <Figure art={props.timer.art} size={128} />
        </View>
      </View>
      <If when={props.timer.seconds}>
        <Progress item={props.timer} now={props.now} height={6} />
      </If>
      <Text style={[type.bodySmall, { color: colors().textMedium }]}>{done()}</Text>
    </View>
  );
}

/** The width of a day's mark. */
const MARK = 12;

/** What finishes after that, soonest first, on a line with a mark for each day. */
function Later(props: { timers: Timer[]; now: number; onOpen: (timer: Timer) => void }) {
  const rows = computed(() =>
    props.timers.map((timer, i, all) => {
      const day = comingDay(timer.endsAt, props.now);
      const before = all[i - 1];
      return { timer, day: before && comingDay(before.endsAt, props.now) === day ? null : day, last: i === all.length - 1 };
    }),
  );
  return (
    <View>
      <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>After that</Text>
        <Text style={[type.numeralSmall, { color: colors().textLow }]}>{`${props.timers.length}`}</Text>
      </View>
      <Each of={rows()} key={(r) => r.timer.id}>
        {(row, i) => (
          <View style={{ flexDirection: "row", gap: 16 }}>
            <View style={{ width: MARK, alignItems: "center" }}>
              {/* From the first mark to the last row. */}
              <If when={rows().length > 1 && !(row().last && row().day === null)}>
                <View
                  style={{
                    position: "absolute",
                    top: i() === 0 ? MARK : 0,
                    bottom: row().last ? undefined : 0,
                    height: row().last ? MARK / 2 : undefined,
                    width: 2,
                    backgroundColor: colors().outline,
                  }}
                />
              </If>
              <If when={row().day}>
                <View
                  style={{
                    marginTop: 2,
                    width: MARK,
                    height: MARK,
                    borderRadius: radius.full,
                    borderWidth: 2,
                    borderColor: colors().upgrading,
                    backgroundColor: colors().background,
                  }}
                />
              </If>
            </View>
            <View style={{ flex: 1, paddingBottom: 8 }}>
              <If when={row().day}>
                {(day) => <Text style={[type.labelMedium, { color: colors().textMedium }]}>{day()}</Text>}
              </If>
              <View
                role="button"
                accessibilityLabel={`${spokenTimer(row().timer, props.now)}, ${comingDay(row().timer.endsAt, props.now)} at ${moment(row().timer.endsAt).time}`}
                onPress={() => props.onOpen(row().timer)}
                android={ripple()}
                style={[pressRow, { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }]}
              >
                <Artwork url={row().timer.art && artUrl(row().timer.art!)} size={44} corner={radius.md} bare />
                <View style={{ flex: 1 }}>
                  <Text style={[type.titleSmall, { color: colors().textHigh, numberOfLines: largeText() ? 4 : 2 }]}>{row().timer.title}</Text>
                  <If when={levels(row().timer)}>
                    {(text) => <Text style={[type.bodySmall, { color: colors().textMedium }]}>{text()}</Text>}
                  </If>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <TimeText endsAt={row().timer.endsAt} now={props.now} />
                  <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{moment(row().timer.endsAt).time}</Text>
                </View>
              </View>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** Timers under a title, with lines between them. */
function Part(props: { title: string; timers: Timer[]; now: number; onOpen: (timer: Timer) => void }) {
  return (
    <If when={props.timers.length > 0}>
      <View>
        <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>{props.title}</Text>
          <Text style={[type.numeralSmall, { color: colors().textLow }]}>{`${props.timers.length}`}</Text>
        </View>
        <Each of={props.timers} key={(t) => t.id}>
          {(t, i) => (
            <View style={divider(i() > 0)}>
              <TimerRow timer={t()} now={props.now} onOpen={() => props.onOpen(t())} />
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

function None(props: { onImport: () => void; onStart?: () => void }) {
  return (
    <If
      when={low()}
      else={
        <View style={{ alignItems: "center", gap: 16, paddingVertical: 32 }}>
          <View
            style={{
              width: 96,
              height: 96,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.xl,
              backgroundColor: colors().surface2,
            }}
          >
            <Icon icon={TimerOff} size={40} tone="medium" />
          </View>
          <Text role="header" style={[type.headlineSmall, { color: colors().textHigh, textAlign: "center" }]}>No timers running</Text>
          <Text style={[type.bodyMedium, { color: colors().textMedium, textAlign: "center", paddingHorizontal: 24 }]}>{HELP}</Text>
          <NoneActions {...props} />
        </View>
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 24 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>No timers running</Text>
          <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{HELP}</Text>
        </View>
        <View style={{ flexShrink: 1 }}>
          <NoneActions {...props} />
        </View>
      </View>
    </If>
  );
}

const HELP = "Start an upgrade in the game, then import again.";

function NoneActions(props: { onImport: () => void; onStart?: () => void }) {
  return (
    <>
      <Action icon={ClipboardPaste} label="Import player data" primary onPress={props.onImport} />
      <If when={props.onStart}>
        <TextAction label="Start a timer" onPress={() => props.onStart?.()} />
      </If>
    </>
  );
}

import { cleanup, computed, effect, safeArea, Scroll, signal, Text, View, type ScrollRef, type Signal } from "nsh";
import { Bell, ClipboardPaste, Plus, SlidersHorizontal, TimerOff } from "nsh-icon-lucide";
import { BuilderStrip, Outdated } from "./BuilderStrip";
import { arrangeTimers, FilterSheet, timerArrangement, TIMER_CHOICES, untouched } from "./arrange";
import { Action, IconButton, MoreMenu, TextAction, VillageSwitch } from "./controls";
import { changed, overview, village, type Timer } from "./data";
import { Icon } from "./Icon";
import { removed, started } from "./Snackbar";
import { colors, divider, radius, type } from "./theme";
import { low, pageBottom, pageGutter } from "./layout";
import { TimerRow } from "./TimerRow";
import { StartTimerSheet, TimerSheet } from "./TimerSheets";

const seconds = () => Math.floor(Date.now() / 1000);

/** The timers of one village: what is ready, then what is in progress, soonest first. */
export function TimersScreen(props: { builderBase: Signal<boolean>; onImport: () => void; onReminders: () => void }) {
  const hasBuilderBase = computed(() => (village()?.builderHall ?? null) !== null);
  const builderBase = computed(() => props.builderBase() && hasBuilderBase());
  const data = computed(() => overview(builderBase()));
  const timers = computed(() => data()?.timers ?? []);
  const starting = signal(false);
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
    // A finished timer frees its builder.
    if (timers().some((t) => t.endsAt > before && t.endsAt <= now())) changed();
  }, 1000);
  cleanup(() => clearInterval(clock));

  const arranging = signal(false);
  const listed = computed(() => arrangeTimers(timers(), now()));
  const ready = computed(() => listed().filter((t) => t.endsAt <= now()));
  const running = computed(() => listed().filter((t) => t.endsAt > now()));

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
              <BuilderStrip builders={d().builders} now={now()} />
            </View>
          )}
        </If>
        <Outdated now={now()} />
        <If when={timers().length === 0}>
          <None onImport={props.onImport} onStart={village()?.catalogReady ? () => starting.set(true) : undefined} />
        </If>
        <If when={timers().length > 0 && listed().length === 0}>
          <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
            Nothing matches your filters.
          </Text>
        </If>
        <Part title="Ready" timers={ready()} now={now()} onOpen={(t) => selectedId.set(t.id)} />
        <Part title="In progress" timers={running()} now={now()} onOpen={(t) => selectedId.set(t.id)} />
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

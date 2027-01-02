import { computed, signal, Text, View } from "nsh";
import { AppSettings, Haptics } from "nsh/mobile";
import { Bell, BellOff, Info, Timer as TimerIcon } from "nsh-icon-lucide";
import { artUrl, duration, finishes, moment, type Overview, spokenDuration, type Timer, timerChoices, type Upgrade } from "./data";
import { allowed, permitted, setReminder, switches } from "./reminders";
import { Fact, Facts, levelsLeft, SheetHead } from "./SheetHead";
import { Action, PressRow, TextAction } from "./ui/Button";
import { Artwork } from "./ui/Icon";
import { NumberField } from "./ui/Input";
import { smoothly } from "./ui/motion";
import { Note } from "./ui/Note";
import { Panel, PanelContent } from "./ui/Panel";
import { SwitchRow } from "./ui/Settings";
import { colors, divider, radius, type } from "./ui/theme";
import { progress, Progress } from "./UpgradeRow";

/** What a press on a timer opens: time left, progress, its reminder, and removal of one started here. */
export function TimerSheet(props: { open: boolean; timer: Timer | null; now: number; onClose: () => void; onRemove: () => void }) {
  return (
    <Panel open={props.open} label={props.timer?.name ?? "Timer"} onClose={props.onClose}>
      <If when={props.timer}>
        {(timer) => (
          <PanelContent>
            <TimerDetails timer={timer()} now={props.now} onRemove={props.onRemove} />
          </PanelContent>
        )}
      </If>
    </Panel>
  );
}

/** Of a timer on any screen. */
export function TimerDetails(props: { timer: Timer; now: number; onRemove: () => void }) {
  const over = computed(() => props.timer.endsAt <= props.now);
  const at = computed(() => moment(props.timer.endsAt));
  const percent = computed(() => Math.floor(progress(props.timer, props.now)));
  const finish = computed(() => (over() ? "Finished" : "Finishes"));
  return (
    <>
      <SheetHead
        name={props.timer.name}
        level={props.timer.from}
        to={props.timer.to}
        detail={levelsLeft(props.timer.from, props.timer.hallMax)}
        art={props.timer.art}
      />
      <Facts>
        <Fact
          label="Time left"
          value={over() ? "Ready" : duration(props.timer.endsAt - props.now)}
          spoken={over() ? "Ready" : `Time left, ${spokenDuration(props.timer.endsAt - props.now)}`}
        />
        <If when={props.timer.seconds}>
          <Fact label="Progress" value={`${percent()}%`} spoken={`Progress, ${percent()}%`} />
        </If>
        <Fact label={finish()} value={`${at().weekday} ${at().time}`} spoken={`${finish()}, ${at().weekday} ${at().time}`} />
      </Facts>
      <If when={over() || props.timer.seconds}>
        <Progress item={props.timer} now={props.now} />
      </If>
      <If
        when={over()}
        else={
          <If when={props.timer.id}>
            {(id) => (
              <Reminder
                on={props.timer.reminder}
                detail={`${at().weekday}, ${at().day} at ${at().time}`}
                onChange={(on) => setReminder(id(), on)}
              />
            )}
          </If>
        }
      >
        <Note icon={Info} text="Import again to see the new level." />
      </If>
      <If when={!over() && props.timer.faster.some((f) => f.until > props.now) ? props.timer.saved : null}>
        {(saved) => <Note icon={Info} text={`The ${saved().by} saves ${duration(saved().seconds)} here. The game shows a longer time while it runs.`} />}
      </If>
      <If
        when={props.timer.imported}
        else={<TextAction label="Remove timer" danger onPress={props.onRemove} />}
      >
        <If when={!over()}>
          <Note icon={Info} text="From your last import. A new import updates or removes it." />
        </If>
      </If>
    </>
  );
}

/** The switch of a timer's reminder. `onChange` resolves with `false` when notifications are not allowed. */
function Reminder(props: { on: boolean; detail?: string; onChange: (on: boolean) => Promise<boolean> }) {
  const refused = signal(false);
  return (
    <View style={{ gap: 12 }}>
      <SwitchRow
        icon={Bell}
        label="Remind me when it’s done"
        detail={props.detail}
        checked={props.on}
        onChange={async (on) => refused.set(!(await props.onChange(on)))}
      />
      <If when={(refused() || props.on) && !allowed()}>
        <Blocked />
      </If>
      <If when={props.on && allowed() && !switches().timerFinished}>
        <Note icon={Info} text="“Timer finished” is off in Notifications, so you won’t get this reminder." />
      </If>
    </View>
  );
}

/** Notifications are off for the app: only Android's settings turn them on. */
function Blocked() {
  return (
    <View style={{ gap: 12 }}>
      <Note icon={BellOff} text="Notifications are off. Allow them in Android settings to get reminders." />
      <Action label="Open Android settings" onPress={() => AppSettings.open()} />
    </View>
  );
}

const DAY = 86_400;

/** Starts a timer for an upgrade that already runs in the game: first which one, then the time left. */
export function StartTimerSheet(props: {
  open: boolean;
  builderBase: boolean;
  builders: Overview["builders"] | null;
  now: number;
  onClose: () => void;
  /** With the seconds that are left, and whether a reminder comes at the end. */
  onStart: (item: Upgrade, seconds: number, remind: boolean) => void;
  onImport: () => void;
}) {
  return (
    <Panel open={props.open} label="Start timer" onClose={props.onClose}>
      <Start {...props} />
    </Panel>
  );
}

function Start(props: {
  builderBase: boolean;
  builders: Overview["builders"] | null;
  now: number;
  onClose: () => void;
  /** With the seconds that are left, and whether a reminder comes at the end. */
  onStart: (item: Upgrade, seconds: number, remind: boolean) => void;
  onImport: () => void;
}) {
  const chosen = signal<Upgrade | null>(null);
  const choices = computed(() => timerChoices(props.builderBase));
  return (
    <PanelContent of={chosen()?.id}>
      <If
        when={chosen()}
        else={
          <>
            <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Start timer</Text>
            <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
              {choices().length ? "Which upgrade is running in the game?" : "Nothing can be upgraded right now."}
            </Text>
            <View>
              <Each of={choices()} key={(u) => u.id}>
              {(u, i) => (
                  <View style={divider(i() > 0)}>
                    <Choice item={u()} onPick={() => smoothly(() => chosen.set(u()), false)} />
                  </View>
                )}
              </Each>
            </View>
          </>
        }
      >
        {(item) => (
          <StartTime
            item={item()}
            builders={props.builders}
            now={props.now}
            onChange={() => smoothly(() => chosen.set(null), false)}
            onStart={(seconds, remind) => {
              props.onStart(item(), seconds, remind);
              props.onClose();
            }}
            onImport={props.onImport}
          />
        )}
      </If>
    </PanelContent>
  );
}

const named = (u: Upgrade) => (u.copies > 1 ? `${u.name} × ${u.copies}` : u.name);

function Choice(props: { item: Upgrade; onPick: () => void }) {
  return (
    <PressRow
      label={`${named(props.item)}, level ${props.item.level}`}
      onPress={props.onPick}
      style={{ minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
    >
      <Artwork url={props.item.art && artUrl(props.item.art)} size={44} corner={radius.md} bare />
      <Text style={[type.titleSmall, { flex: 1, color: colors().textHigh }]}>{named(props.item)}</Text>
      <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{`${props.item.level} → ${props.item.next}`}</Text>
    </PressRow>
  );
}

/** The time left of `item`, then its timer. */
export function StartTime(props: {
  item: Upgrade;
  builders: Overview["builders"] | null;
  now: number;
  /** Another upgrade can be chosen. */
  onChange?: () => void;
  onStart: (seconds: number, remind: boolean) => void;
  onImport: () => void;
}) {
  // The whole upgrade at first.
  const whole = props.item.seconds ?? 0;
  const days = signal(Math.floor(whole / DAY));
  const hours = signal(Math.floor(whole / 3600) % 24);
  const minutes = signal(Math.floor(whole / 60) % 60);
  const remind = signal(false);
  const left = computed(() => days() * DAY + hours() * 3600 + minutes() * 60);
  const minute = computed(() => Math.floor(props.now / 60));
  /** Read again each minute, as a potion has less of it left then. */
  const end = computed(() => (minute(), finishes(props.item.id, left())) ?? props.now + left());
  const sooner = computed(() => end() < props.now + left() - 60);
  const at = computed(() => moment(sooner() ? end() : props.now + left()));
  const busy = computed(() => {
    const b = props.builders;
    return props.item.usesBuilder && b !== null && b.total !== null && b.busy >= b.total ? b.total : null;
  });
  return (
    <>
      <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Start timer</Text>
      <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
        {`${props.item.name} · ${props.item.level} → ${props.item.next}. Change the time left if the upgrade began earlier in the game.`}
      </Text>
      <View style={{ gap: 8 }}>
        <Text style={[type.labelMedium, { color: colors().textMedium }]}>Time left</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <NumberField label="Time left, days" unit="days" value={days()} max={99} onChange={(n) => days.set(n)} />
          <NumberField label="Time left, hours" unit="hours" value={hours()} max={23} onChange={(n) => hours.set(n)} />
          <NumberField label="Time left, minutes" unit="minutes" value={minutes()} max={59} onChange={(n) => minutes.set(n)} />
        </View>
      </View>
      <View
        style={[divider(), { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 }]}
      >
        <Text style={[type.bodyMedium, { flexGrow: 1, flexShrink: 0, color: colors().textMedium }]}>Finishes</Text>
        <Text style={[type.numeralBody, { flexShrink: 1, textAlign: "right", color: colors().textHigh }]}>{`${at().weekday}, ${at().day} · ${at().time}`}</Text>
      </View>
      <If when={sooner()}>
        <Note icon={Info} text="Enter the time that the game shows. The potion that runs is counted already." />
      </If>
      <Reminder
        on={remind()}
        onChange={async (on) => {
          const may = await permitted(on);
          if (may) remind.set(on);
          return may;
        }}
      />
      <If when={busy()}>
        {(total) => (
          <Note
            icon={Info}
            text={`${total() === 1 ? "Your builder is" : `All ${total()} builders are`} busy in ClashMate. If one finished in the game, import new data first. You can still start this timer.`}
          />
        )}
      </If>
      <Action
        icon={TimerIcon}
        label="Start timer"
        testID="start-timer"
        primary
        disabled={left() === 0}
        onPress={() => {
          Haptics.impact("light");
          props.onStart(left(), remind());
        }}
      />
      <If when={props.onChange}>
        <TextAction label="Choose another upgrade" onPress={() => props.onChange?.()} />
      </If>
      <If when={busy()}>
        <TextAction label="Import player data" onPress={props.onImport} />
      </If>
    </>
  );
}

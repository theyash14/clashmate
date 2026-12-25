import { computed, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { Haptics } from "nsh/mobile";
import { Bell, Info, Timer as TimerIcon } from "nsh-icon-lucide";
import { Action, Blocked, Note, SwitchRow, TextAction } from "./controls";
import { artUrl, duration, moment, timerChoices, type Overview, type Timer, type Upgrade } from "./data";
import { Artwork, ResourceIcon } from "./Icon";
import { Panel, PanelContent } from "./Panel";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";
import { largeText } from "./layout";
import { allowed, permitted, setReminder, switches } from "./reminders";
import { Progress, progress } from "./UpgradeRow";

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
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Artwork url={props.timer.art && artUrl(props.timer.art)} size={96} corner={radius.xl} bare />
        <View style={{ flex: 1, gap: 4 }}>
          <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>{props.timer.name}</Text>
          <If when={props.timer.from !== null}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 }}>
              <Text style={[type.headlineMedium, { color: colors().textHigh, fontVariant: ["tabular-nums"] }]}>
                {`${props.timer.from} → ${props.timer.to}`}
              </Text>
              <If when={props.timer.hallMax}>
                {(max) => <Text style={[type.numeralMedium, { color: colors().textLow }]}>{`/ ${max()}`}</Text>}
              </If>
            </View>
          </If>
        </View>
      </View>
      <Figures>
        <Stat label="Time left" value={over() ? "Ready" : duration(props.timer.endsAt - props.now)} />
        <If when={props.timer.seconds}>
          <Stat label="Progress" value={`${Math.floor(progress(props.timer, props.now))}%`} />
        </If>
        <Stat label={over() ? "Finished" : "Finishes"} value={`${at().weekday} ${at().time}`} />
      </Figures>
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
      <If when={refused() || (props.on && !allowed())}>
        <Blocked />
      </If>
      <If when={props.on && allowed() && !switches().timerFinished}>
        <Note icon={Info} text="“Timer finished” is off in Notifications, so you won’t get this reminder." />
      </If>
    </View>
  );
}

/** Up to three facts beside each other, under a line. */
export function Figures(props: { children?: JSX.Element }) {
  return (
    <View style={[divider(), { paddingTop: 16, flexDirection: "row", flexWrap: largeText() ? "wrap" : "nowrap", gap: 12 }]}>
      {props.children}
    </View>
  );
}

/** One fact. `resource` names what a cost is in, for where the label doesn't. */
export function Stat(props: { label: string; value: string; art?: string | null; resource?: string | null }) {
  return (
    <View
      accessible
      accessibilityLabel={`${props.label}, ${props.value}${props.resource ? ` ${props.resource}` : ""}`}
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: largeText() ? "40%" : 0,
        gap: 4,
      }}
    >
      <Text style={[type.labelMedium, { color: colors().textMedium }]}>{props.label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 4 }}>
        <If when={props.art || props.resource}>
          <ResourceIcon url={props.art ? artUrl(props.art) : null} size={20} name={props.resource} />
        </If>
        <Text style={[type.numeralMedium, { color: colors().textHigh, numberOfLines: largeText() ? 2 : 1, flexShrink: 1 }]}>{props.value}</Text>
      </View>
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
    <PanelContent>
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
                    <Choice item={u()} onPick={() => chosen.set(u())} />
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
            onChange={() => chosen.set(null)}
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
    <View
      role="button"
      accessibilityLabel={`${named(props.item)}, level ${props.item.level}`}
      onPress={props.onPick}
      android={ripple()}
      style={[pressRow, { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }]}
    >
      <Artwork url={props.item.art && artUrl(props.item.art)} size={44} corner={radius.md} bare />
      <Text style={[type.titleSmall, { flex: 1, color: colors().textHigh }]}>{named(props.item)}</Text>
      <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{`${props.item.level} → ${props.item.next}`}</Text>
    </View>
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
  const at = computed(() => moment(props.now + left()));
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
          <Field unit="days" value={days()} max={99} onChange={(n) => days.set(n)} />
          <Field unit="hours" value={hours()} max={23} onChange={(n) => hours.set(n)} />
          <Field unit="minutes" value={minutes()} max={59} onChange={(n) => minutes.set(n)} />
        </View>
      </View>
      <View
        style={[divider(), { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 }]}
      >
        <Text style={[type.bodyMedium, { flexGrow: 1, flexShrink: 0, color: colors().textMedium }]}>Finishes</Text>
        <Text style={[type.numeralBody, { flexShrink: 1, textAlign: "right", color: colors().textHigh }]}>{`${at().weekday}, ${at().day} · ${at().time}`}</Text>
      </View>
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
            text={`All ${total()} builders are busy in ClashMate. If one finished in the game, import new data first. You can still start this timer.`}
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

/** A number of up to two digits, kept within its unit. */
function Field(props: { unit: string; value: number; max: number; onChange: (value: number) => void }) {
  const focused = signal(false);
  const text = signal(String(props.value));
  return (
    <View style={{ flex: 1, gap: 4, alignItems: "center" }}>
      <Input
        accessibilityLabel={`Time left, ${props.unit}`}
        value={text()}
        keyboardType="number-pad"
        maxLength={2}
        selectTextOnFocus
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          text.set(String(props.value));
        }}
        onChange={(e) => {
          const digits = e.value.replace(/\D/g, "");
          const n = Math.min(props.max, Number(digits));
          text.set(digits && String(n));
          props.onChange(n);
        }}
        style={[
          type.headlineMedium,
          {
            alignSelf: "stretch",
            minHeight: 56,
            textAlign: "center",
            borderRadius: radius.lg,
            borderWidth: 2,
            borderColor: focused() ? colors().accent : colors().surface2,
            backgroundColor: colors().surface2,
            color: colors().textHigh,
            caretColor: colors().accent,
          },
        ]}
      />
      <Text style={[type.labelMedium, { color: focused() ? colors().accent : colors().textMedium }]}>{props.unit}</Text>
    </View>
  );
}

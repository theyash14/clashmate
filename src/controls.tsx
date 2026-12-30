import { computed, effect, signal, Text, View, type JSX } from "nsh";
import { Menu, MenuItem, Switch } from "nsh/base";
import { AppSettings } from "nsh/mobile";
import { BellOff, ChevronRight, EllipsisVertical, Hammer, House } from "nsh-icon-lucide";
import { Icon } from "./Icon";
import { colors, divider, motion, PRESSED, pressing, sliding, pressRow, radius, ripple, type } from "./theme";
import { largeText } from "./layout";

/** A line of explanation after its icon; `strong` for what went wrong. */
export function Note(props: { icon: string; text: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Icon icon={props.icon} size={18} tone="medium" />
      <Text style={[type.bodySmall, { flex: 1, color: props.strong ? colors().textHigh : colors().textMedium }]}>{props.text}</Text>
    </View>
  );
}

/** A button as wide as its surface; `primary` once per surface. */
export function Action(props: {
  label: string;
  icon?: string;
  primary?: boolean;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  const tone = computed(() => (props.primary ? "onAccent" : "high"));
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityState={{ disabled: props.disabled ?? false }}
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
      activeStyle={{ opacity: 0.85, ...PRESSED }}
      style={{
        ...pressing(),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minHeight: 48,
        paddingHorizontal: 24,
        borderRadius: radius.full,
        opacity: props.disabled ? 0.5 : 1,
        backgroundColor: props.primary ? colors().accent : colors().surface2,
      }}
    >
      <If when={props.icon}>{(icon) => <Icon icon={icon()} size={20} tone={tone()} />}</If>
      <Text style={[type.labelLarge, { flexShrink: 1, textAlign: "center", color: props.primary ? colors().onAccent : colors().textHigh }]}>{props.label}</Text>
    </View>
  );
}

/** The icon buttons of a top bar. */
export function IconButton(props: { icon: string; label: string; active?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      android={{ ripple: { color: colors().surface3, borderless: true, radius: 24 } }}
      style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
    >
      <Icon icon={props.icon} tone={props.active ? "accent" : "high"} />
    </View>
  );
}

/** What a top bar, or a row, has no room for. */
export function MoreMenu(props: { label?: string; end?: boolean; items: { icon: string; label: string; danger?: boolean; onSelect: () => void }[] }) {
  return (
    <Menu
      presentation="popover"
      align="end"
      popupStyle={{ minWidth: 208, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: colors().surface2 }}
      trigger={
        <View accessible role="button" accessibilityLabel={props.label ?? "More options"} android={{ ripple: { color: colors().surface3, borderless: true, radius: 24 } }} style={{ width: 48, height: 48, alignItems: props.end ? "flex-end" : "center", justifyContent: "center" }}>
          <Icon icon={EllipsisVertical} tone="high" />
        </View>
      }
    >
      <Each of={props.items} key={(i) => i.label}>
        {(i) => (
          <MenuItem
            onSelect={() => i().onSelect()}
            class="active:bg-surface-3"
            style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 }}
          >
            <Icon icon={i().icon} size={20} tone={i().danger ? "error" : "medium"} />
            <Text style={[type.bodyMedium, { color: i().danger ? colors().error : colors().textHigh }]}>{i().label}</Text>
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}

/** A quiet button: only its label. */
export function TextAction(props: { label: string; danger?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityState={{ disabled: props.disabled ?? false }}
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
      activeStyle={{ opacity: 0.6 }}
      style={{ minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, opacity: props.disabled ? 0.5 : 1 }}
    >
      <Text style={[type.labelLarge, { color: props.danger ? colors().error : colors().accent }]}>{props.label}</Text>
    </View>
  );
}

/** A setting that is on or off, with its whole row to press. */
export function SwitchRow(props: { icon?: string; label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      checked={props.checked}
      disabled={props.disabled ?? false}
      onChange={(e) => props.onChange(e.checked)}
      accessibilityLabel={[props.label, props.detail].filter(Boolean).join(", ")}
      style={[divider(), { flexDirection: "row-reverse", alignItems: "center", gap: 16, minHeight: 64, paddingVertical: 8, opacity: props.disabled ? 0.5 : 1 }]}
      trackStyle={{
        width: 52,
        height: 32,
        padding: 4,
        justifyContent: "center",
        borderRadius: radius.full,
        backgroundColor: props.checked ? colors().accent : colors().surface3,
      }}
      thumbStyle={{
        width: 24,
        height: 24,
        borderRadius: radius.full,
        backgroundColor: props.checked ? colors().onAccent : colors().textMedium,
        transform: [{ translateX: props.checked ? 20 : 0 }],
        ...motion("transform"),
      }}
    >
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 16 }}>
        <If when={props.icon}>{(icon) => <Icon icon={icon()} tone="medium" />}</If>
        <View style={{ flex: 1 }}>
          <Text style={[type.bodyLarge, { color: colors().textHigh }]}>{props.label}</Text>
          <If when={props.detail}>
            {(detail) => <Text style={[type.bodySmall, { color: colors().textLow }]}>{detail()}</Text>}
          </If>
        </View>
      </View>
    </Switch>
  );
}

/** Rows that belong together: a title, the rows with a thin line between them, and a line about them. */
export function Group(props: { title?: string; note?: string; children?: JSX.Element }) {
  return (
    <View style={{ gap: 8 }}>
      <If when={props.title}>
        {(title) => (
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>{title()}</Text>
        )}
      </If>
      {/* As wide as the ripple of a pressed row, which reaches a little past the text. */}
      <View style={{ marginHorizontal: -8, paddingHorizontal: 8, overflow: "hidden" }}>
        {/* Every row has a line above it; the first one is cut off. */}
        <View style={{ marginTop: -1 }}>{props.children}</View>
      </View>
      <If when={props.note}>
        {(note) => <Text style={[type.bodySmall, { color: colors().textLow }]}>{note()}</Text>}
      </If>
    </View>
  );
}

/** A row of a `Group`: a value, or with `onPress` something that opens. */
export function SettingRow(props: {
  icon?: string;
  title: string;
  detail?: string;
  value?: string;
  danger?: boolean;
  /** A screen reader says what changes in it. */
  live?: boolean;
  onPress?: () => void;
}) {
  const Value = (value: { text: string }) => (
    <Text style={[type.numeralBody, { color: props.onPress ? colors().accent : colors().textMedium }]}>{value.text}</Text>
  );
  return (
    <View style={divider()}>
      <View
        role={props.onPress ? "button" : undefined}
        accessible
        accessibilityLiveRegion={props.live ? "polite" : "none"}
        accessibilityLabel={[props.title, props.value, props.detail].filter(Boolean).join(", ")}
        onPress={() => props.onPress?.()}
        android={ripple(props.onPress !== undefined)}
        style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 8 }]}
      >
        <If when={props.icon}>{(icon) => <Icon icon={icon()} tone={props.danger ? "error" : "medium"} />}</If>
        <View style={{ flex: 1 }}>
          <Text style={[type.bodyLarge, { color: props.danger ? colors().error : colors().textHigh }]}>{props.title}</Text>
          <If when={props.detail}>
            {(detail) => <Text style={[type.bodySmall, { color: colors().textLow }]}>{detail()}</Text>}
          </If>
          {/* Beside large text it would break the title. */}
          <If when={largeText() ? props.value : undefined}>{(value) => <Value text={value()} />}</If>
        </View>
        <If when={largeText() ? undefined : props.value}>{(value) => <Value text={value()} />}</If>
        <If when={props.onPress && !props.value}>
          <Icon icon={ChevronRight} size={18} tone="low" />
        </If>
      </View>
    </View>
  );
}

/**
 * False until a view has been on screen for a moment. A percentage in `translate` counts only once the view has a size,
 * so a transition that is there from the start would slide it in from 0.
 */
export function settled() {
  const there = signal(false);
  effect(() => {
    const timer = setTimeout(() => there.set(true), 100);
    return () => clearTimeout(timer);
  });
  return there;
}

/** How much is done, from 0 to 100. With `moves` a change slides; not in a list, which reuses its rows for other items. */
export function Bar(props: { percent: number; color: string; height: number; moves?: boolean | number }) {
  const ready = settled();
  return (
    <View style={{ height: props.height, borderRadius: radius.full, overflow: "hidden", backgroundColor: colors().surface3 }}>
      <View
        style={[
          { height: props.height, borderRadius: radius.full, backgroundColor: props.color, translate: `${props.percent - 100}% 0` },
          props.moves && ready() ? motion("transform", props.moves === true ? 180 : props.moves) : undefined,
        ]}
      />
    </View>
  );
}

/** The mark of one choice of several. */
export function RadioMark(props: { checked: boolean }) {
  return (
    <View
      style={{
        width: 20,
        height: 20,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.full,
        borderWidth: 2,
        borderColor: props.checked ? colors().accent : colors().textLow,
      }}
    >
      <View
        style={{ width: 10, height: 10, borderRadius: radius.full, backgroundColor: props.checked ? colors().accent : "transparent" }}
      />
    </View>
  );
}

/** Notifications are off for the app: only Android's settings turn them on. */
export function Blocked() {
  return (
    <View style={{ gap: 12 }}>
      <Note icon={BellOff} text="Notifications are off. Allow them in Android settings to get reminders." />
      <Action label="Open Android settings" onPress={() => AppSettings.open()} />
    </View>
  );
}

/** Choices side by side; the mark slides to the one `at` this place, from 0. */
function Segments(props: { role: "tablist" | "radiogroup"; count: number; at: number; children?: JSX.Element }) {
  const ready = settled();
  return (
    <View role={props.role} style={{ padding: 4, borderRadius: radius.lg, backgroundColor: colors().surface1 }}>
      <View style={{ flexDirection: "row" }}>
        <View
          style={[
            {
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: `${100 / props.count}%`,
              borderRadius: radius.sm,
              backgroundColor: colors().surface3,
              translate: `${props.at * 100}% 0`,
            },
            ready() ? sliding() : undefined,
          ]}
        />
        {props.children}
      </View>
    </View>
  );
}

/** Home Village or Builder Base. */
export function VillageSwitch(props: { builderBase: boolean; onChange: (builderBase: boolean) => void }) {
  return (
    <Segments role="tablist" count={2} at={props.builderBase ? 1 : 0}>
      <Segment icon={House} title="Home Village" selected={!props.builderBase} onPress={() => props.onChange(false)} />
      <Segment icon={Hammer} title="Builder Base" selected={props.builderBase} onPress={() => props.onChange(true)} />
    </Segments>
  );
}

/** One of a few settings, where a tap changes it at once. With a `name` where a page has more than one. */
export function Choices<T extends string>(props: { name?: string; of: { id: T; title: string }[]; chosen: T; onChange: (id: T) => void }) {
  return (
    <Segments role="radiogroup" count={props.of.length} at={props.of.findIndex((c) => c.id === props.chosen)}>
      <Each of={props.of}>
        {(c) => <Segment radio title={c().title} spoken={props.name && `${props.name}, ${c().title}`} selected={props.chosen === c().id} onPress={() => props.onChange(c().id)} />}
      </Each>
    </Segments>
  );
}

/** A part of `Segments`. */
function Segment(props: { icon?: string; title: string; spoken?: string; radio?: boolean; selected: boolean; onPress: () => void }) {
  return (
    <View
      role={props.radio ? "radio" : "tab"}
      accessibilityLabel={props.spoken ?? props.title}
      accessibilityState={props.radio ? { checked: props.selected } : { selected: props.selected }}
      onPress={props.onPress}
      android={ripple()}
      style={{
        flex: 1,
        minHeight: 48,
        flexDirection: "row",
        gap: 8,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.sm,
      }}
    >
      <If when={largeText() ? undefined : props.icon}>
        {(icon) => <Icon icon={icon()} size={18} tone={props.selected ? "accent" : "low"} />}
      </If>
      <Text style={[type.titleSmall, { flexShrink: 1, textAlign: "center", color: props.selected ? colors().textHigh : colors().textLow }]}>
        {props.title}
      </Text>
    </View>
  );
}

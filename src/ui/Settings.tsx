import { Text, View, type JSX } from "nsh";
import { Switch } from "nsh/base";
import { ChevronRight } from "nsh-icon-lucide";
import { ListRow } from "./Button";
import { Icon } from "./Icon";
import { largeText } from "./layout";
import { colors, divider, motion, radius, type } from "./theme";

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
      <ListRow
        label={[props.title, props.value, props.detail].filter(Boolean).join(", ")}
        live={props.live}
        onPress={props.onPress}
        style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 8 }}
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
      </ListRow>
    </View>
  );
}

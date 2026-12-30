import { computed, Text, View, type JSX, type StyleProp, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { Icon } from "./Icon";
import { CARD_PRESSED, colors, PRESSED, pressing, pressRow, radius, ripple, type } from "./theme";

/** A button as wide as its surface; `primary` once per surface, `danger` for what deletes. */
export function Action(props: {
  label: string;
  icon?: string;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  const look = computed(() => {
    if (props.danger) return { surface: colors().error, text: colors().onError };
    return props.primary ? { surface: colors().accent, text: colors().onAccent } : { surface: colors().surface2, text: colors().textHigh };
  });
  return (
    <Button
      testID={props.testID}
      disabled={props.disabled ?? false}
      onPress={props.onPress}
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
        backgroundColor: look().surface,
      }}
    >
      <If when={props.icon}>{(icon) => <Icon icon={icon()} size={20} tone={props.primary ? "onAccent" : "high"} />}</If>
      <Text style={[type.labelLarge, { flexShrink: 1, textAlign: "center", color: look().text }]}>{props.label}</Text>
    </Button>
  );
}

/** A quiet button: only its label. With `end` that ends where the button does; `inverse` is for a message. */
export function TextAction(props: {
  label: string;
  accessibilityLabel?: string;
  danger?: boolean;
  inverse?: boolean;
  end?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      accessibilityLabel={props.accessibilityLabel}
      disabled={props.disabled ?? false}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.6 }}
      style={{
        minHeight: 48,
        alignItems: "center",
        justifyContent: "center",
        paddingLeft: 12,
        paddingRight: props.end ? 0 : 12,
        opacity: props.disabled ? 0.5 : 1,
      }}
    >
      <Text style={[type.labelLarge, { color: props.danger ? colors().error : props.inverse ? colors().inverseAccent : colors().accent }]}>
        {props.label}
      </Text>
    </Button>
  );
}

/** The icon buttons of a top bar. */
export function IconButton(props: { icon: string; label: string; active?: boolean; onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={props.label}
      onPress={props.onPress}
      android={{ ripple: { color: colors().surface3, borderless: true, radius: 24 } }}
      style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
    >
      <Icon icon={props.icon} tone={props.active ? "accent" : "high"} />
    </Button>
  );
}

/** A small filled button among the icons of a top bar; `compact` leaves only its icon. */
export function PillButton(props: { icon: string; label: string; accessibilityLabel: string; compact: boolean; onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.85 }}
      style={{ minHeight: 48, justifyContent: "center", alignItems: "center", minWidth: 48, paddingHorizontal: 4 }}
    >
      <View style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: props.compact ? 0 : 12, borderRadius: radius.full, backgroundColor: colors().accent }}>
        <If when={!props.compact} else={<Icon icon={props.icon} size={18} tone="onAccent" />}>
          <Text style={[type.labelLarge, { color: colors().onAccent, numberOfLines: 1 }]}>{props.label}</Text>
        </If>
      </View>
    </Button>
  );
}

/**
 * A row of a page, card or sheet that can be pressed: its ripple reaches a little past the content. The caller lays out what is
 * in it. `card` gives way under the finger as a card does. `picked` is for a row that shows more elsewhere while it is picked.
 *
 * `checked` makes it one of a set of which one is chosen, where a press on the chosen one counts too, as it closes the
 * sheet around it. A `Radio` reports nothing then.
 */
export function PressRow(props: {
  label: string;
  card?: boolean;
  picked?: boolean;
  checked?: boolean;
  /** A screen reader says what changes in it. */
  live?: boolean;
  onPress: () => void;
  style: StyleProp<ViewStyle>;
  children?: JSX.Element;
}) {
  return (
    <Button
      role={props.checked === undefined ? "button" : "radio"}
      accessibilityLabel={props.label}
      accessibilityState={props.checked === undefined ? undefined : { checked: props.checked }}
      accessibilityLiveRegion={props.live ? "polite" : "none"}
      expanded={props.picked}
      onPress={props.onPress}
      android={ripple()}
      activeStyle={props.card ? CARD_PRESSED : undefined}
      style={[pressRow, props.picked && { backgroundColor: colors().surface2 }, props.card && pressing(), props.style]}
    >
      {props.children}
    </Button>
  );
}

/** A `PressRow`, or without `onPress` the same row to read: Android calls a view pressable whatever its press does. */
export function ListRow(props: { label: string; live?: boolean; onPress?: () => void; style: StyleProp<ViewStyle>; children?: JSX.Element }) {
  return (
    <If
      when={props.onPress !== undefined}
      else={
        <View accessible accessibilityLabel={props.label} accessibilityLiveRegion={props.live ? "polite" : "none"} style={[pressRow, props.style]}>
          {props.children}
        </View>
      }
    >
      <PressRow label={props.label} live={props.live} onPress={() => props.onPress?.()} style={props.style}>
        {props.children}
      </PressRow>
    </If>
  );
}

/** A card that opens something. */
export function PressCard(props: { label: string; onPress: () => void; children?: JSX.Element }) {
  return (
    <Button
      accessibilityLabel={props.label}
      onPress={props.onPress}
      android={ripple()}
      activeStyle={CARD_PRESSED}
      style={{ ...pressing(), gap: 16, padding: 20, borderRadius: radius.xl, backgroundColor: colors().surface1 }}
    >
      {props.children}
    </Button>
  );
}

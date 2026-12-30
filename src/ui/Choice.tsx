import { Text, View, type JSX } from "nsh";
import { Button, Checkbox, Radio, RadioGroup as BaseRadioGroup } from "nsh/base";
import { Check } from "nsh-icon-lucide";
import { Icon } from "./Icon";
import { colors, pressRow, radius, ripple, type } from "./theme";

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

/** The set around `RadioRow`s. */
export function RadioGroup(props: { children?: JSX.Element }) {
  return <BaseRadioGroup axis="vertical">{props.children}</BaseRadioGroup>;
}

/** One of a `RadioGroup`, as a row with its mark at the end. */
export function RadioRow(props: { title: string; checked: boolean; onChoose: () => void }) {
  return (
    <Radio
      accessibilityLabel={props.title}
      checked={props.checked}
      onChange={props.onChoose}
      android={ripple()}
      style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16 }]}
    >
      <Text style={[type.bodyLarge, { flex: 1, color: colors().textHigh }]}>{props.title}</Text>
      <RadioMark checked={props.checked} />
    </Radio>
  );
}

/** A number to choose, beside others of the same width. A press on the chosen one counts too, so it is no `Radio`. */
export function NumberTile(props: { value: number; label: string; checked: boolean; onPress: () => void }) {
  return (
    <Button
      role="radio"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.checked }}
      onPress={props.onPress}
      android={ripple()}
      style={{
        flex: 1,
        minHeight: 56,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.lg,
        backgroundColor: props.checked ? colors().accent : colors().surface2,
      }}
    >
      <Text style={[type.titleMedium, { color: props.checked ? colors().onAccent : colors().textHigh }]}>{`${props.value}`}</Text>
    </Button>
  );
}

/** What can be seen of a chip; the target around it is higher. */
function Pill(props: { chosen: boolean; children?: JSX.Element; look: { height: number; gap: number; left: number; right: number; rest: string } }) {
  return (
    <View
      style={{
        minHeight: props.look.height,
        flexDirection: "row",
        alignItems: "center",
        gap: props.look.gap,
        paddingLeft: props.look.left,
        paddingRight: props.look.right,
        borderRadius: radius.full,
        backgroundColor: props.chosen ? colors().accentContainer : props.look.rest,
      }}
    >
      {props.children}
    </View>
  );
}

const TARGET = { minHeight: 48, justifyContent: "center" } as const;
const chipText = (chosen: boolean) => ({ color: chosen ? colors().onAccentContainer : colors().textMedium });

/** One of the filters over a list; the chosen one has a check. */
export function FilterChip(props: { title: string; selected: boolean; onPress: () => void }) {
  return (
    <Button selected={props.selected} onPress={props.onPress} activeStyle={{ opacity: 0.6 }} style={TARGET}>
      <Pill chosen={props.selected} look={{ height: 32, gap: 4, left: props.selected ? 12 : 16, right: 16, rest: colors().surface1 }}>
        <If when={props.selected}>
          <Icon icon={Check} size={18} tone="onAccentContainer" />
        </If>
        <Text style={[type.labelLarge, chipText(props.selected)]}>{props.title}</Text>
      </Pill>
    </Button>
  );
}

/** One of the parts of a page. A press on the chosen one counts too, as it goes back to the top, so it is no `Radio`. */
export function PartChip(props: { title: string; checked: boolean; onPress: () => void }) {
  return (
    <Button role="radio" accessibilityState={{ checked: props.checked }} onPress={props.onPress} style={TARGET}>
      <Pill chosen={props.checked} look={{ height: 36, gap: 0, left: 14, right: 14, rest: colors().surface1 }}>
        <Text style={[type.labelLarge, chipText(props.checked)]}>{props.title}</Text>
      </Pill>
    </Button>
  );
}

/** One of several things that can all be on. */
export function CheckChip(props: { title: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox
      accessibilityLabel={props.title}
      checked={props.checked}
      onChange={(e) => props.onChange(e.checked)}
      activeStyle={{ opacity: 0.6 }}
      style={TARGET}
      // The check stands inside the pill, beside the title.
      indicatorStyle={{ display: "none" }}
    >
      <Pill chosen={props.checked} look={{ height: 32, gap: 6, left: 12, right: 12, rest: colors().surface2 }}>
        <If when={props.checked}>
          <Icon icon={Check} size={16} tone="onAccentContainer" />
        </If>
        <Text style={[type.labelMedium, chipText(props.checked)]}>{props.title}</Text>
      </Pill>
    </Checkbox>
  );
}

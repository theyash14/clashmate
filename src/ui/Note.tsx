import { Text, View } from "nsh";
import { Icon } from "./Icon";
import { colors, type } from "./theme";

/** A line of explanation after its icon; `strong` for what went wrong. */
export function Note(props: { icon: string; text: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Icon icon={props.icon} size={18} tone="medium" />
      <Text style={[type.bodySmall, { flex: 1, color: props.strong ? colors().textHigh : colors().textMedium }]}>{props.text}</Text>
    </View>
  );
}

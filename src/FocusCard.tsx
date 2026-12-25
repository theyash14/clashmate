import { Text, View } from "nsh";
import { artUrl } from "./data";
import { Artwork } from "./Icon";
import { colors, finishing, radius, ripple, type } from "./theme";
import { Progress } from "./UpgradeRow";

/** The one thing that stands out on a page: an upgrade with its time, large. */
export function FocusCard(props: {
  /** What it is, above the time. */
  label: string;
  time: string;
  ready?: boolean;
  title: string;
  detail: string;
  /** Path of the artwork. */
  art: string | null;
  placeholder?: string;
  /** For the bar; without `seconds` there is none. */
  endsAt: number;
  seconds: number | null;
  now: number;
  accessibilityLabel: string;
  onPress?: () => void;
}) {
  return (
    <View
      accessible
      role={props.onPress ? "button" : undefined}
      accessibilityLabel={props.accessibilityLabel}
      onPress={() => props.onPress?.()}
      android={ripple(props.onPress !== undefined)}
      style={{ gap: 16, padding: 20, borderRadius: radius.xl, backgroundColor: colors().surface1 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[type.labelMedium, { color: colors().textMedium }]}>{props.label}</Text>
          <Text maxFontSizeMultiplier={1.4} style={[type.displaySmall, { color: props.ready ? colors().ready : colors().textHigh }, finishing()]}>
            {props.time}
          </Text>
          <Text style={[type.titleSmall, { paddingTop: 4, color: colors().textHigh }]}>{props.title}</Text>
          <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{props.detail}</Text>
        </View>
        <Artwork url={props.art && artUrl(props.art)} placeholder={props.placeholder} size={112} corner={radius.lg} bare />
      </View>
      <If when={!props.ready && props.seconds}>
        <Progress item={{ endsAt: props.endsAt, seconds: props.seconds }} now={props.now} height={6} />
      </If>
    </View>
  );
}

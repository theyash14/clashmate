import { computed, Text, View } from "nsh";
import { artUrl, spokenDuration, type Timer } from "./data";
import { Artwork } from "./Icon";
import { colors, pressRow, radius, ripple, type } from "./theme";
import { largeText } from "./layout";
import { Progress, TimeText } from "./UpgradeRow";

/** What a screen reader says for a timer. */
export function spokenTimer({ title, from, to, endsAt }: Timer, now: number): string {
  const levels = from === null ? "" : `, level ${from} to ${to}`;
  return `${title}${levels}, ${endsAt > now ? `${spokenDuration(endsAt - now)} left` : "ready"}`;
}

/** One timer of a card; with `onOpen` it also shows how far the upgrade is. */
export function TimerRow(props: { timer: Timer; now: number; onOpen?: () => void }) {
  const running = computed(() => props.timer.endsAt > props.now);
  return (
    <View
      accessible
      role={props.onOpen ? "button" : undefined}
      accessibilityLabel={spokenTimer(props.timer, props.now)}
      onPress={() => props.onOpen?.()}
      android={ripple(props.onOpen !== undefined)}
      style={[
        pressRow,
        { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
      ]}
    >
      <Artwork url={props.timer.art && artUrl(props.timer.art)} size={44} corner={radius.md} bare />
      {/* The bar goes below the time too, so that the bars of all rows have one length and can be compared. */}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[type.titleSmall, { color: colors().textHigh, numberOfLines: largeText() ? 4 : 2 }]}>{props.timer.title}</Text>
            <If when={props.timer.from !== null}>
              <Text style={[type.numeralSmall, { color: colors().textLow }]}>{`${props.timer.from} → ${props.timer.to}`}</Text>
            </If>
          </View>
          <TimeText endsAt={props.timer.endsAt} now={props.now} />
        </View>
        <If when={props.onOpen && running() && props.timer.seconds}>
          <View testID="timer-bar">
            <Progress item={props.timer} now={props.now} />
          </View>
        </If>
      </View>
    </View>
  );
}

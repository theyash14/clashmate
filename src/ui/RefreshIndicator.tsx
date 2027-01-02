// Adapted from shadcn-nsh's refresh-indicator (https://github.com/aningdev/shadcn-nsh), MIT License,
// Copyright (c) 2026 aningdev: its movement, with ClashMate's colours and icon in place of its theme.
import { reduceMotion, View, type AnimatedValue } from "nsh";
import { RefreshCw } from "nsh-icon-lucide";
import { Icon } from "./Icon";
import { colors, radius } from "./theme";

/** How far a pull has to go to refresh, and the room the mark keeps; the scroll view takes the same height. */
export const PULL = 72;

/** The mark of a pull to refresh, over the top of a scroll view that feeds `pull`. All of it moves without the app's code. */
export function RefreshIndicator(props: { pull: AnimatedValue; refreshing: boolean }) {
  const along = (from: number, to: number) => props.pull.interpolate({ inputRange: [0, PULL], outputRange: [from, to] });
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{ pointerEvents: "none", position: "absolute", top: 0, left: 0, right: 0, height: PULL, alignItems: "center", justifyContent: "center" }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: radius.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors().surface2,
          opacity: props.pull.interpolate({ inputRange: [0, PULL / 2], outputRange: [0, 1] }),
          transform: [{ translateY: along(-24, 0) }, { scale: along(0.6, 1) }],
        }}
      >
        <View style={{ transform: [{ rotate: props.pull.interpolate({ inputRange: [0, PULL], outputRange: ["-180deg", "0deg"] }) }] }}>
          <View testID={props.refreshing ? "pulled" : undefined} class={props.refreshing && !reduceMotion() ? "animate-spin" : ""}>
            <Icon icon={RefreshCw} tone="accent" size={20} />
          </View>
        </View>
      </View>
    </View>
  );
}

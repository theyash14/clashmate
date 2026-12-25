// After shadcn-nsh's collapsing-header (https://github.com/aningdev/shadcn-nsh), MIT License,
// Copyright (c) 2026 aningdev: the same scroll link, for a header that folds away its first part and keeps its last.
import { computed, createAnimatedValue, signal, View, type AnimatedValue, type JSX } from "nsh";
import { colors } from "./theme";

/** What a header that folds shares with the list under it. */
export function createCollapse() {
  const scroll: AnimatedValue = createAnimatedValue(0);
  /** The height of the part that folds away, and of the whole header, as they were laid out. */
  const folds = signal(0);
  const height = signal(0);
  return { scroll, folds, height };
}

/**
 * Lies over the top of a list that feeds `collapse.scroll` and leaves `collapse.height` free above its first row.
 * As the list scrolls, `folding` slides up out of the parent, which clips it, and the rest stays in reach.
 */
export function CollapsingHeader(props: { collapse: ReturnType<typeof createCollapse>; folding: JSX.Element; children: JSX.Element }) {
  const { scroll, folds, height } = props.collapse;
  const range = computed(() => Math.max(1, folds()));
  return (
    <View
      onLayout={({ bounds }) => height.set(bounds.size.height)}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1,
        backgroundColor: colors().background,
        transform: [{ translateY: scroll.interpolate({ inputRange: [0, range()], outputRange: [0, -folds()] }) }],
      }}
    >
      <View
        onLayout={({ bounds }) => folds.set(bounds.size.height)}
        style={{ opacity: scroll.interpolate({ inputRange: [0, range()], outputRange: [1, 0] }) }}
      >
        {props.folding}
      </View>
      {props.children}
    </View>
  );
}

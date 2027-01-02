import { effect, signal, View } from "nsh";
import { colors, motion, radius } from "./theme";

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
          // From outside: as long as the view has no size, its percentage counts as 0, and the bar would be full.
          { position: "absolute", left: "-100%", width: "100%", height: props.height, borderRadius: radius.full, backgroundColor: props.color, translate: `${props.percent}% 0` },
          props.moves && ready() ? motion("transform", props.moves === true ? 180 : props.moves) : undefined,
        ]}
      />
    </View>
  );
}

import { cleanup, computed, Scroll, signal, Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { colors, radius, ripple, SLIDE, sliding, type } from "./theme";

/** How wide the line under the chosen tab is. */
const LINE = 24;

/** Tabs in a line that scrolls from edge to edge, `side` from both; one line slides under the chosen one. With `null` none is. */
export function ScrollTabs<T extends string>(props: { of: readonly { id: T; title: string }[]; chosen: T | null; side: number; onChoose: (id: T) => void }) {
  /** Where each name stands. */
  const places = signal<Record<string, { x: number; width: number }>>({});
  // While none is chosen the line stays where it was, or it would come back from the first tab.
  let last: { x: number; width: number } | undefined;
  const place = computed(() => (last = (props.chosen === null ? undefined : places()[props.chosen]) ?? last));
  /** The line slides only after a tap: it takes its place at once when the page opens or comes back. */
  const slides = signal(false);
  let ending: ReturnType<typeof setTimeout> | undefined;
  const slide = () => {
    slides.set(true);
    clearTimeout(ending);
    ending = setTimeout(() => slides.set(false), SLIDE + 100);
  };
  cleanup(() => clearTimeout(ending));
  return (
    <Scroll
      horizontal
      scrollbar={false}
      // With the keyboard up, the first tap would only put that away.
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, minHeight: 48 }}
      contentStyle={{ flexDirection: "row", paddingHorizontal: props.side - 12 }}
    >
      <Tabs orientation="horizontal" style={{ flexDirection: "row" }}>
        <Each of={props.of} key={(t) => t.id}>
          {(t) => (
            <Tab
              selected={props.chosen === t().id}
              onPress={() => {
                slide();
                props.onChoose(t().id);
              }}
              onLayout={({ bounds }) => {
                // It has no width while its page is hidden.
                if (bounds.size.width > 0) places.update((old) => ({ ...old, [t().id]: { x: bounds.origin.x, width: bounds.size.width } }));
              }}
              android={ripple()}
              style={{ minHeight: 48, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderRadius: radius.lg }}
            >
              <Text style={[type.titleSmall, { color: props.chosen === t().id ? colors().textHigh : colors().textLow }]}>{t().title}</Text>
            </Tab>
          )}
        </Each>
        <View
          style={[
            {
              position: "absolute",
              left: 0,
              bottom: 4,
              width: LINE,
              height: 3,
              borderRadius: radius.full,
              backgroundColor: colors().accent,
              opacity: place() && props.chosen !== null ? 1 : 0,
              translate: [place() ? place()!.x + (place()!.width - LINE) / 2 : 0, 0],
            },
            slides() ? sliding() : undefined,
          ]}
        />
      </Tabs>
    </Scroll>
  );
}

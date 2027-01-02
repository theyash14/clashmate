import { computed, platform, safeArea, Scroll, Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { settled } from "./Bar";
import { Icon } from "./Icon";
import { BAR, barBottom, barSide, RAIL, railed } from "./layout";
import { colors, PRESSED, pressing, radius, sliding, type } from "./theme";

/** The labels fit side by side up to this text size, as in Android's own bars; a screen reader has them in full. */
const BAR_TEXT = 1.3;
/** Android blurs what is behind a view from version 12 (API 31); before that the bar is solid. */
const BLURS = platform.os !== "android" || Number(platform.version) >= 31;

interface Pages<T extends string> {
  of: { id: T; icon: string; title: string }[];
  chosen: T;
  onChoose: (id: T) => void;
}

/** The pages of the app: a bar that floats over the end of the page, or a rail beside it where there is room. */
export function Navigation<T extends string>(props: Pages<T>) {
  return (
    <If when={railed()} else={<Glass {...props} />}>
      <Rail {...props} />
    </If>
  );
}

/** Clear glass over the page, which scrolls under it. Android 12 has no glass and shows the same colour over a blur. */
function Glass<T extends string>(props: Pages<T>) {
  return (
    <View
      style={{
        position: "absolute",
        left: barSide(),
        right: barSide(),
        bottom: barBottom(),
        minHeight: BAR,
        flexDirection: "row",
        paddingHorizontal: 8,
        paddingVertical: 9,
        borderRadius: BAR / 2,
        backgroundColor: BLURS ? colors().glass : colors().surface1,
        backdropFilter: BLURS ? "blur(16px)" : undefined,
        glassEffect: BLURS ? "clear" : "none",
        outlineWidth: 1,
        outlineColor: colors().glassEdge,
        boxShadow: `0 6px 20px ${colors().glassShadow}`,
      }}
    >
      <Tabs orientation="horizontal" style={{ flex: 1, flexDirection: "row" }}>
        <Destinations {...props} />
      </Tabs>
    </View>
  );
}

/** It scrolls where the screen is low, as on a phone on its side. */
function Rail<T extends string>(props: Pages<T>) {
  return (
    <View style={{ width: RAIL, backgroundColor: colors().surface1 }}>
      <Scroll
        scrollbar={false}
        style={{ flex: 1 }}
        contentStyle={{ paddingTop: 8 + safeArea().top, paddingBottom: 12 + safeArea().bottom }}
      >
        <Tabs orientation="vertical" style={{ gap: 12 }}>
          <Destinations {...props} />
        </Tabs>
      </Scroll>
    </View>
  );
}

function Destinations<T extends string>(props: Pages<T>) {
  return (
    <>
      <Mark at={props.of.findIndex((d) => d.id === props.chosen)} />
      <Each of={props.of} key={(d) => d.id}>
        {(d) => <Destination icon={d().icon} title={d().title} selected={props.chosen === d().id} onPress={() => props.onChoose(d().id)} />}
      </Each>
    </>
  );
}

/** The mark of the chosen page: one for all of them, which slides from the last to the next. */
function Mark(props: { at: number }) {
  const ready = settled();
  return (
    <View
      style={[
        railed()
          ? { position: "absolute", left: 0, right: 0, top: 0, translate: [0, props.at * 68] }
          : { position: "absolute", left: 0, top: 0, width: "25%", translate: `${props.at * 100}% 0` },
        { height: 32, alignItems: "center" },
        ready() ? sliding() : undefined,
      ]}
    >
      <View style={{ width: 56, height: 32, borderRadius: radius.full, backgroundColor: railed() ? colors().accentContainer : colors().glassSelected }} />
    </View>
  );
}

function Destination(props: { icon: string; title: string; selected: boolean; onPress: () => void }) {
  const color = computed(() => {
    if (props.selected) return colors().textHigh;
    return railed() ? colors().textLow : colors().glassText;
  });
  return (
    <Tab
      accessibilityLabel={`${props.title} page`}
      selected={props.selected}
      onPress={props.onPress}
      // Over the glass, Android's ripple can stay after the finger is gone.
      android={{ ripple: railed() ? { color: colors().surface3, borderless: true, radius: 36 } : undefined }}
      activeStyle={railed() ? undefined : PRESSED}
      style={[{ flex: railed() ? undefined : 1, minHeight: 56, alignItems: "center", gap: 4 }, pressing()]}
    >
      <View style={{ width: 56, height: 32, alignItems: "center", justifyContent: "center" }}>
        <Icon icon={props.icon} tone={props.selected ? "onAccentContainer" : railed() ? "low" : "glass"} />
      </View>
      <Text
        maxFontSizeMultiplier={BAR_TEXT}
        style={[type.labelMedium, { color: color() }, !railed() && { textShadow: `0 0 4px ${colors().glassHalo}` }]}
      >
        {props.title}
      </Text>
    </Tab>
  );
}

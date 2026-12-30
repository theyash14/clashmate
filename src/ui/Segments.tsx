import { Text, View, type JSX } from "nsh";
import { Radio, RadioGroup, Tab, Tabs } from "nsh/base";
import { Hammer, House } from "nsh-icon-lucide";
import { settled } from "./Bar";
import { Icon } from "./Icon";
import { largeText } from "./layout";
import { colors, radius, ripple, sliding, type } from "./theme";

/** The box around choices side by side. */
const track = () => ({ padding: 4, borderRadius: radius.lg, backgroundColor: colors().surface1 });

/** Choices side by side; the mark slides to the one `at` this place, from 0. It never goes past it, as NSH's own indicator would. */
function Line(props: { count: number; at: number; children?: JSX.Element }) {
  const ready = settled();
  return (
    <View style={{ flexDirection: "row" }}>
      <View
        style={[
          {
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `${100 / props.count}%`,
            borderRadius: radius.sm,
            backgroundColor: colors().surface3,
            translate: `${props.at * 100}% 0`,
          },
          ready() ? sliding() : undefined,
        ]}
      />
      {props.children}
    </View>
  );
}

const segment = {
  flex: 1,
  minHeight: 48,
  flexDirection: "row",
  gap: 8,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: radius.sm,
} as const;

/** What a segment shows. */
function Name(props: { icon?: string; title: string; selected: boolean }) {
  return (
    <>
      <If when={largeText() ? undefined : props.icon}>
        {(icon) => <Icon icon={icon()} size={18} tone={props.selected ? "accent" : "low"} />}
      </If>
      <Text style={[type.titleSmall, { flexShrink: 1, textAlign: "center", color: props.selected ? colors().textHigh : colors().textLow }]}>
        {props.title}
      </Text>
    </>
  );
}

/** Home Village or Builder Base. */
export function VillageSwitch(props: { builderBase: boolean; onChange: (builderBase: boolean) => void }) {
  const Village = (of: { icon: string; title: string; builder: boolean }) => (
    <Tab
      accessibilityLabel={of.title}
      selected={props.builderBase === of.builder}
      onPress={() => props.onChange(of.builder)}
      android={ripple()}
      style={segment}
    >
      <Name icon={of.icon} title={of.title} selected={props.builderBase === of.builder} />
    </Tab>
  );
  return (
    <Tabs orientation="horizontal" style={track()}>
      <Line count={2} at={props.builderBase ? 1 : 0}>
        <Village icon={House} title="Home Village" builder={false} />
        <Village icon={Hammer} title="Builder Base" builder />
      </Line>
    </Tabs>
  );
}

/** One of a few settings, where a tap changes it at once. With a `name` where a page has more than one. */
export function Choices<T extends string>(props: { name?: string; of: { id: T; title: string }[]; chosen: T; onChange: (id: T) => void }) {
  return (
    <RadioGroup axis="horizontal" style={track()}>
      <Line count={props.of.length} at={props.of.findIndex((c) => c.id === props.chosen)}>
        <Each of={props.of} key={(c) => c.id}>
          {(c) => (
            <Radio
              accessibilityLabel={props.name ? `${props.name}, ${c().title}` : c().title}
              checked={props.chosen === c().id}
              onChange={() => props.onChange(c().id)}
              android={ripple()}
              style={segment}
            >
              <Name title={c().title} selected={props.chosen === c().id} />
            </Radio>
          )}
        </Each>
      </Line>
    </RadioGroup>
  );
}

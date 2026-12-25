import { signal, Text, View } from "nsh";
import { Check } from "nsh-icon-lucide";
import { Action, RadioMark, TextAction } from "./controls";
import type { Arrangement, Show, Sort, Timer } from "./data";
import { Icon } from "./Icon";
import { Panel, PanelContent } from "./Panel";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";

interface Choices<S extends string, F extends string> {
  /** The first one is where a list starts. */
  sort: { id: S; title: string; detail?: string }[];
  /** A list starts with all of them. */
  show: { id: F; title: string }[];
}

export const UPGRADE_CHOICES: Choices<Sort, Show> = {
  sort: [
    { id: "upgrading", title: "Upgrading first" },
    { id: "time", title: "Shortest time" },
    { id: "cost", title: "Lowest cost" },
    { id: "name", title: "Name" },
  ],
  show: [
    { id: "upgrading", title: "Upgrading" },
    { id: "available", title: "Available" },
    { id: "maxed", title: "Maxed" },
  ],
};

type TimerSort = "time" | "name";
type TimerShow = "ready" | "running";
/** A timer always has a time and never a cost. */
export const TIMER_CHOICES: Choices<TimerSort, TimerShow> = {
  sort: [
    { id: "time", title: "Shortest time" },
    { id: "name", title: "Name" },
  ],
  show: [
    { id: "ready", title: "Ready" },
    { id: "running", title: "In progress" },
  ],
};

const start = <S extends string, F extends string>(of: Choices<S, F>): Arrangement<S, F> => ({
  sort: of.sort[0].id,
  show: of.show.map((s) => s.id),
});

/** Of the Upgrades and Heroes screens, until the app closes. */
export const arrangement = signal(start(UPGRADE_CHOICES));
export const timerArrangement = signal(start(TIMER_CHOICES));

export const untouched = <S extends string, F extends string>(by: Arrangement<S, F>, of: Choices<S, F>) =>
  by.sort === of.sort[0].id && by.show.length === of.show.length;

/** They come soonest first. */
export function arrangeTimers(timers: Timer[], now: number) {
  const { sort, show } = timerArrangement();
  const shown = timers.filter((t) => show.includes(t.endsAt <= now ? "ready" : "running"));
  return sort === "name" ? shown.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })) : shown;
}

/** The order of a list and what it shows; nothing changes before Apply. */
export function FilterSheet<S extends string, F extends string>(props: {
  open: boolean;
  value: Arrangement<S, F>;
  choices: Choices<S, F>;
  onClose: () => void;
  onApply: (value: Arrangement<S, F>) => void;
}) {
  return (
    <Panel open={props.open} label="Sort and filter" onClose={props.onClose}>
      <Fields
        value={props.value}
        choices={props.choices}
        onApply={(value) => {
          props.onApply(value);
          props.onClose();
        }}
      />
    </Panel>
  );
}

function Fields<S extends string, F extends string>(props: {
  value: Arrangement<S, F>;
  choices: Choices<S, F>;
  onApply: (value: Arrangement<S, F>) => void;
}) {
  const draft = signal(props.value);
  const toggle = (id: F) =>
    draft.update(({ sort, show }) => ({ sort, show: show.includes(id) ? show.filter((s) => s !== id) : [...show, id] }));
  return (
    <PanelContent>
      <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Sort and filter</Text>
      <View role="radiogroup">
        <Text role="header" style={[type.labelMedium, { color: colors().textMedium }]}>Sort by</Text>
        <Each of={props.choices.sort}>
          {(s, i) => (
            <View style={divider(i() > 0)}>
              <View
                role="radio"
                accessibilityLabel={s().title}
                accessibilityState={{ checked: draft().sort === s().id }}
                onPress={() => draft.update(({ show }) => ({ sort: s().id, show }))}
                android={ripple()}
                style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[type.bodyLarge, { color: colors().textHigh }]}>{s().title}</Text>
                  <If when={s().detail}>
                    {(detail) => <Text style={[type.bodySmall, { color: colors().textMedium }]}>{detail()}</Text>}
                  </If>
                </View>
                <RadioMark checked={draft().sort === s().id} />
              </View>
            </View>
          )}
        </Each>
      </View>
      <View style={{ gap: 4 }}>
        <Text role="header" style={[type.labelMedium, { color: colors().textMedium }]}>Show</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 8 }}>
          <Each of={props.choices.show}>
            {(s) => <Chip title={s().title} checked={draft().show.includes(s().id)} onPress={() => toggle(s().id)} />}
          </Each>
        </View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
        <TextAction label="Reset" onPress={() => draft.set(start(props.choices))} />
        <Action label="Apply" primary onPress={() => props.onApply(draft())} />
      </View>
    </PanelContent>
  );
}

function Chip(props: { title: string; checked: boolean; onPress: () => void }) {
  return (
    <View
      role="checkbox"
      accessibilityLabel={props.title}
      accessibilityState={{ checked: props.checked }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.6 }}
      style={{ minHeight: 48, justifyContent: "center" }}
    >
      <View
        style={{
          minHeight: 32,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 12,
          borderRadius: radius.full,
          backgroundColor: props.checked ? colors().accentContainer : colors().surface2,
        }}
      >
        <If when={props.checked}>
          <Icon icon={Check} size={16} tone="onAccentContainer" />
        </If>
        <Text style={[type.labelMedium, { color: props.checked ? colors().onAccentContainer : colors().textMedium }]}>{props.title}</Text>
      </View>
    </View>
  );
}

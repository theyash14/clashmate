import { signal, Text, View } from "nsh";
import type { Arrangement, Show, Sort, Timer } from "./data";
import { Action, TextAction } from "./ui/Button";
import { CheckChip, RadioGroup, RadioRow } from "./ui/Choice";
import { Panel, PanelContent } from "./ui/Panel";
import { colors, divider, type } from "./ui/theme";

interface Choices<S extends string, F extends string> {
  /** The first one is where a list starts. */
  sort: { id: S; title: string }[];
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

const arrangements = { upgrades: signal(start(UPGRADE_CHOICES)), timers: signal(start(TIMER_CHOICES)) };

/** Of the Upgrades and Heroes screens, until the app closes. */
export const arrangement = () => arrangements.upgrades();
export const setArrangement = (to: Arrangement) => arrangements.upgrades.set(to);

export const timerArrangement = () => arrangements.timers();
export const setTimerArrangement = (to: Arrangement<TimerSort, TimerShow>) => arrangements.timers.set(to);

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
      <RadioGroup>
        <Text role="header" style={[type.labelMedium, { color: colors().textMedium }]}>Sort by</Text>
        <Each of={props.choices.sort} key={(s) => s.id}>
          {(s, i) => (
            <View style={divider(i() > 0)}>
              <RadioRow title={s().title} checked={draft().sort === s().id} onChoose={() => draft.update(({ show }) => ({ sort: s().id, show }))} />
            </View>
          )}
        </Each>
      </RadioGroup>
      <View style={{ gap: 4 }}>
        <Text role="header" style={[type.labelMedium, { color: colors().textMedium }]}>Show</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 8 }}>
          <Each of={props.choices.show} key={(s) => s.id}>
            {(s) => <CheckChip title={s().title} checked={draft().show.includes(s().id)} onChange={() => toggle(s().id)} />}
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

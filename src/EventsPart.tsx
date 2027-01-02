import { computed, effect, linkedSignal, Text, View } from "nsh";
import { Bell, CalendarDays, Castle, Medal, Swords } from "nsh-icon-lucide";
import { changed, comingDay, duration, events, type GameEvent, moment } from "./data";
import { spot } from "./place";
import { allowed, setSwitch, type SwitchKey } from "./reminders";
import { Fact, Facts } from "./SheetHead";
import { PressRow } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { Panel, PanelContent } from "./ui/Panel";
import { SwitchRow } from "./ui/Settings";
import { colors, divider, type } from "./ui/theme";

const EVENTS: Record<GameEvent["id"], { title: string; icon: string; key: SwitchKey }> = {
  raidWeekend: { title: "Raid Weekend", icon: Castle, key: "event_raid_weekend" },
  clanGames: { title: "Clan Games", icon: Medal, key: "event_clan_games" },
  warLeague: { title: "Clan War League sign-up", icon: Swords, key: "event_war_league" },
  season: { title: "Season end", icon: CalendarDays, key: "event_season" },
};

const at = (time: number, now: number) => `${comingDay(time, now)} at ${moment(time).time}`;
/** "Today" and "Tomorrow" inside a sentence. */
const inside = (text: string) => text.replace(/^To/, "to");

/** The season always runs: what counts is its end. */
const runs = (event: GameEvent, now: number) => event.id !== "season" && event.startsAt <= now;
const next = (event: GameEvent, now: number) => (event.id === "season" || event.startsAt <= now ? event.endsAt : event.startsAt);

/** The game's regular events under the timers, each with its next date. */
export function EventsPart(props: { now: number }) {
  const listed = computed(() => [...events()].sort((a, b) => Number(runs(b, props.now)) - Number(runs(a, props.now)) || next(a, props.now) - next(b, props.now)));
  const opened = linkedSignal<GameEvent["id"] | null>(() => (spot(), null));
  const found = computed(() => events().find((e) => e.id === opened()) ?? null);
  // It stays in its sheet while that closes.
  let last: GameEvent | null = null;
  const shown = computed(() => (last = found() ?? last));
  // One that is over makes room for the next.
  effect(() => {
    if (events().some((e) => e.endsAt <= props.now)) queueMicrotask(changed);
  });
  return (
    <View>
      <View style={{ minHeight: 48, justifyContent: "center" }}>
        <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>Events</Text>
      </View>
      <Each of={listed()} key={(e) => e.id}>
        {(event, i) => {
          const about = computed(() => EVENTS[event().id]);
          const live = computed(() => runs(event(), props.now));
          const when = computed(() => live() ? `Until ${inside(at(event().endsAt, props.now))}` : at(next(event(), props.now), props.now));
          const left = computed(() => duration(next(event(), props.now) - props.now));
          return (
            <View style={divider(i() > 0)}>
              <PressRow
                label={`${about().title}. ${when()}${event().remind ? ". Reminder on" : ""}`}
                onPress={() => opened.set(event().id)}
                style={{ minHeight: 60, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 8 }}
              >
                <Icon icon={about().icon} tone="medium" />
                <View style={{ flex: 1 }}>
                  <Text style={[type.titleSmall, { color: colors().textHigh }]}>{about().title}</Text>
                  <Text style={[type.bodySmall, { color: colors().textMedium }]}>{when()}</Text>
                </View>
                <If when={event().remind && allowed()}>
                  <Icon icon={Bell} size={16} tone="low" />
                </If>
                <Text style={[type.numeralMedium, { color: live() ? colors().upgrading : colors().textMedium }]}>{live() ? `${left()} left` : `in ${left()}`}</Text>
              </PressRow>
            </View>
          );
        }}
      </Each>
      <Panel open={found() !== null} label={shown() ? EVENTS[shown()!.id].title : "Event"} onClose={() => opened.set(null)}>
        <If when={shown()}>
          {(event) => (
            <PanelContent>
              <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>{EVENTS[event().id].title}</Text>
              <Facts>
                <Fact label={event().startsAt <= props.now ? "Started" : "Starts"} value={short(event().startsAt)} spoken={`Starts, ${short(event().startsAt)}`} />
                <Fact label="Ends" value={short(event().endsAt)} spoken={`Ends, ${short(event().endsAt)}`} />
              </Facts>
              <SwitchRow
                icon={Bell}
                label="Remind me"
                detail={event().id === "season" ? "The day before it ends" : "Each time it starts"}
                checked={event().remind && allowed()}
                onChange={(on) => void setSwitch(EVENTS[event().id].key, on)}
              />
            </PanelContent>
          )}
        </If>
      </Panel>
    </View>
  );
}

const short = (time: number) => `${moment(time).day}, ${moment(time).time}`;

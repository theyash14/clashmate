import { computed, signal, Text, View } from "nsh";
import { Info, X } from "nsh-icon-lucide";
import { artUrl, duration, type Potion, skipSeason, spokenDuration } from "./data";
import { GoldPassArt, GoldPassSheet } from "./GoldPassSheet";
import { attempt } from "./ui/Snackbar";
import { IconButton, PressRow } from "./ui/Button";
import { Artwork } from "./ui/Icon";
import { Note } from "./ui/Note";
import { colors, radius, type } from "./ui/theme";

/** The potions that run, with what they do and how long. `timers`: there are times below that count them. */
export function PotionStrip(props: { potions: Potion[]; timers: boolean; now: number }) {
  const running = computed(() => props.potions.filter((p) => p.endsAt > props.now));
  return (
    <If when={running().length > 0}>
      <View style={{ gap: 4 }}>
        <Each of={running()} key={(p) => p.name}>
          {(potion) => (
            <View
              accessible
              accessibilityLabel={`${potion().name}. ${potion().what}, ${spokenDuration(potion().endsAt - props.now)} left`}
              style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              {/* As wide as the icon of the builders above, so that the texts stand in one line. */}
              <View style={{ width: 24, alignItems: "center" }}>
                <Artwork url={artUrl(potion().art)} size={40} corner={radius.md} bare />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.titleSmall, { color: colors().textHigh }]}>{potion().name}</Text>
                <Text style={[type.bodySmall, { color: colors().textMedium }]}>{potion().what}</Text>
              </View>
              <Text style={[type.numeralMedium, { color: colors().upgrading }]}>{`${duration(potion().endsAt - props.now)} left`}</Text>
            </View>
          )}
        </Each>
        <If when={props.timers}>
          <Note icon={Info} text={`The times below count ${running().length > 1 ? "them" : "it"} already. The game shows longer ones while a potion runs.`} />
        </If>
      </View>
    </If>
  );
}

/** For a player who had boosts last season: they are off now. */
export function NewSeason() {
  const open = signal(false);
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <PressRow
          label="A new season has started. Set your Gold Pass boosts again"
          onPress={() => open.set(true)}
          style={{ flex: 1, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
        >
          <GoldPassArt size={40} />
          <View style={{ flex: 1 }}>
            <Text style={[type.titleSmall, { color: colors().textHigh }]}>A new season has started</Text>
            <Text style={[type.bodySmall, { color: colors().textMedium }]}>Set your Gold Pass boosts again</Text>
          </View>
        </PressRow>
        {/* Its icon stands under those of the page's head. */}
        <View style={{ marginRight: -12 }}>
          <IconButton icon={X} label="Not this season" onPress={() => void attempt("This could not be saved.", () => skipSeason())} />
        </View>
      </View>
      <GoldPassSheet open={open()} onClose={() => open.set(false)} />
    </View>
  );
}

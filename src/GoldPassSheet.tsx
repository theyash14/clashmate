import { Image, Text, View } from "nsh";
import { Info } from "nsh-icon-lucide";
import goldPassArt from "../assets/art/gold_pass.webp";
import { goldPass, moment, setGoldPass, village } from "./data";
import { Action } from "./ui/Button";
import { Note } from "./ui/Note";
import { Panel, PanelContent } from "./ui/Panel";
import { Choices } from "./ui/Segments";
import { colors, type } from "./ui/theme";

const STEPS = [0, 10, 15, 20].map((n) => ({ id: String(n), title: n ? `${n}%` : "Off" }));

/** The boosts of the Gold Pass, as the player has them in the game. */
export function GoldPassSheet(props: { open: boolean; onClose: () => void }) {
  return (
    <Panel open={props.open} label="Gold Pass" onClose={props.onClose}>
      <PanelContent>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Gold Pass</Text>
            <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{`Set the boosts that ${village()?.name ?? "this village"} has in the game. Costs and times then match.`}</Text>
          </View>
          <GoldPassArt size={72} />
        </View>
        <If when={goldPass().guess}>
          {(guess) => (
            <Action
              label={`Set ${[guess().builder && `Builder Boost to ${guess().builder}%`, guess().research && `Research Boost to ${guess().research}%`].filter(Boolean).join(", ")}`}
              primary
              onPress={() => setGoldPass(guess().builder, guess().research)}
            />
          )}
        </If>
        <Boost title="Builder Boost" detail="Buildings and heroes" value={goldPass().builder} onChange={(n) => setGoldPass(n, goldPass().research)} />
        <Boost title="Research Boost" detail="Laboratory and Pet House" value={goldPass().research} onChange={(n) => setGoldPass(goldPass().builder, n)} />
        <Note icon={Info} text={`Both turn off when the season ends, on ${moment(goldPass().until).day}.`} />
      </PanelContent>
    </Panel>
  );
}

/** The shield of the Gold Pass. */
export function GoldPassArt(props: { size: number }) {
  return <Image src={goldPassArt} fadeDuration={0} style={{ width: props.size, height: props.size, objectFit: "contain" }} />;
}

function Boost(props: { title: string; detail: string; value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <View>
        <Text style={[type.titleMedium, { color: colors().textHigh }]}>{props.title}</Text>
        <Text style={[type.bodySmall, { color: colors().textMedium }]}>{props.detail}</Text>
      </View>
      <Choices name={props.title} of={STEPS} chosen={String(props.value)} onChange={(id) => props.onChange(Number(id))} />
    </View>
  );
}

import { computed, Text, View } from "nsh";
import { Info, Lock, Timer } from "nsh-icon-lucide";
import { Action, Note } from "./controls";
import { amount, artUrl, duration, spokenDuration, levelsAfter, type Level, type Overview, type Timer as RunningTimer, type Upgrade } from "./data";
import { Artwork, Icon } from "./Icon";
import { Panel, PanelContent } from "./Panel";
import { colors, divider, radius, type } from "./theme";
import { Figures, StartTime, Stat, TimerDetails } from "./TimerSheets";
import { Cost, itemIcon, price } from "./UpgradeRow";

export function UpgradeSheet(props: {
  open: boolean;
  item: Upgrade | null;
  now: number;
  onClose: () => void;
  /** The timer is being started: the time left shows in place of the details. */
  starting: boolean;
  builders: Overview["builders"] | null;
  onStarting: () => void;
  onStart: (item: Upgrade, seconds: number, remind: boolean) => void;
  onImport: () => void;
  onRemove: (item: Upgrade) => void;
}) {
  return (
    <Panel open={props.open} label={props.item?.name ?? "Upgrade"} onClose={props.onClose}>
      <If when={props.item}>
        {(item) => (
          <PanelContent>
            <If when={props.starting}>
              <StartTime
                item={item()}
                builders={props.builders}
                now={props.now}
                onStart={(seconds, remind) => props.onStart(item(), seconds, remind)}
                onImport={props.onImport}
              />
            </If>
            <If when={!props.starting && item().endsAt !== null}>
              <TimerDetails timer={running(item())} now={props.now} onRemove={() => props.onRemove(item())} />
            </If>
            <If when={!props.starting && item().endsAt === null}>
              <Details item={item()} onStart={props.onStarting} />
            </If>
          </PanelContent>
        )}
      </If>
    </Panel>
  );
}

/** The timer of an upgrade, as the Timers screen has it. */
const running = (u: Upgrade): RunningTimer => ({
  id: u.timer ?? 0,
  name: u.name,
  title: u.name,
  from: u.level,
  to: u.next,
  endsAt: u.endsAt ?? 0,
  seconds: u.seconds,
  hallMax: u.hallMax,
  art: u.art,
  imported: u.imported,
  reminder: u.reminder,
});

function Details(props: { item: Upgrade; onStart: () => void }) {
  const path = computed(() => levelsAfter(props.item));
  const toMax = computed(() => (props.item.hallMax ?? props.item.level) - props.item.level);
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Artwork url={props.item.art && artUrl(props.item.art)} placeholder={itemIcon(props.item)} size={96} corner={radius.xl} bare />
        <View style={{ flex: 1, gap: 4 }}>
          <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>
            {props.item.name}
          </Text>
          <If when={props.item.equipment?.hero}>
            {(hero) => <Text style={[type.bodyMedium, { color: colors().textLow }]}>{hero()}</Text>}
          </If>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 }}>
            <Text style={[type.headlineMedium, { color: colors().textHigh, fontVariant: ["tabular-nums"] }]}>
              {props.item.next === null ? `${props.item.level}` : `${props.item.level} → ${props.item.next}`}
            </Text>
            <If when={props.item.hallMax}>
              {(max) => <Text style={[type.numeralMedium, { color: colors().textLow }]}>{`/ ${max()}`}</Text>}
            </If>
          </View>
        </View>
      </View>

      <If when={props.item.equipment?.costs.length}>
        <Figures>
          <Each of={props.item.equipment?.costs.slice(0, 3) ?? []} key={(c) => c.name}>
            {(c) => <Stat label={c().name} value={amount(c().amount)} art={c().art} />}
          </Each>
        </Figures>
      </If>
      <If when={props.item.state === "max" ? props.item.reason : null}>
        {(reason) => <Note icon={Info} text={reason()} />}
      </If>
      <If when={props.item.state !== "helper" && props.item.state !== "max" && !props.item.equipment}>
        <Figures>
          <Stat label="Cost" value={props.item.cost === null ? "None" : amount(props.item.cost)} art={props.item.resourceArt} resource={props.item.cost === null ? null : props.item.resource} />
          <Stat label="Time" value={props.item.seconds ? duration(props.item.seconds) : "None"} />
          <Stat label="To max" value={toMax() === 1 ? "1 level" : `${toMax()} levels`} />
        </Figures>
      </If>

      <If when={props.item.state === "locked" ? props.item.reason : null}>
        {(reason) => <Note icon={Lock} text={reason()} />}
      </If>
      <If when={props.item.exportedLevel !== null}>
        <Note icon={Info} text={`Official level. Your last import says ${props.item.exportedLevel}.`} />
      </If>
      <If when={props.item.note}>{(note) => <Note icon={Info} text={note()} />}</If>
      <If when={props.item.canStart}>
        <Note icon={Info} text="This doesn’t start the upgrade in the game." />
        <Action icon={Timer} label="Start timer" primary onPress={props.onStart} />
      </If>
      <If when={path().length > 0 && !props.item.equipment}>
        <View>
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>Next levels</Text>
          <Each of={path()} key={(l) => l.level}>
            {(level, i) => (
              <View style={divider(i() > 0)}>
                <PathRow level={level()} />
              </View>
            )}
          </Each>
        </View>
      </If>
    </>
  );
}

function PathRow(props: { level: Level }) {
  const spoken = computed(() => {
    const { level, cost, resource, seconds, lock } = props.level;
    const about = [price(cost, resource), seconds ? spokenDuration(seconds) : null, lock];
    return `Level ${level}. ${about.filter(Boolean).join(", ")}`;
  });
  return (
    <View
      accessible
      accessibilityLabel={spoken()}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 48,
        paddingVertical: 8,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={[type.titleSmall, { color: props.level.lock ? colors().textMedium : colors().textHigh }]}>
          {`Level ${props.level.level}`}
        </Text>
        <If when={props.level.lock}>
          {(lock) => <Text style={[type.bodySmall, { color: colors().textMedium }]}>{lock()}</Text>}
        </If>
      </View>
      <Cost cost={props.level.cost} resource={props.level.resource} resourceArt={props.level.resourceArt} seconds={props.level.seconds} />
      <If when={props.level.lock}>
        <Icon icon={Lock} size={16} tone="medium" />
      </If>
    </View>
  );
}

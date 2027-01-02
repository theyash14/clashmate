import { computed, signal, Text, View } from "nsh";
import { Info, Lock, Timer } from "nsh-icon-lucide";
import { amount, duration, type Level, levelsAfter, type Overview, spokenDuration, type Timer as RunningTimer, type Upgrade } from "./data";
import { Fact, Facts, levelsLeft, SheetHead } from "./SheetHead";
import { StartTime, TimerDetails } from "./TimerSheets";
import { Action } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { Note } from "./ui/Note";
import { Panel, PanelContent } from "./ui/Panel";
import { colors, radius, tabColor, type } from "./ui/theme";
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
  /** Counts the changes to "Start timer", which the content fades in after. */
  const turned = signal(0);
  return (
    <Panel open={props.open} label={props.item?.name ?? "Upgrade"} onClose={props.onClose}>
      <If when={props.item}>
        {(item) => (
          <PanelContent of={turned()}>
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
              <Details item={item()} onStart={() => {
                turned.update((n) => n + 1);
                props.onStarting();
              }} />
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
  faster: u.faster,
  saved: u.saved,
  hallMax: u.hallMax,
  art: u.art,
  imported: u.imported,
  reminder: u.reminder,
});

function Details(props: { item: Upgrade; onStart: () => void }) {
  const path = computed(() => levelsAfter(props.item));
  const max = computed(() => props.item.state === "max");
  /** The levels up to the maximum that the list below has no room for. */
  const more = computed(() => (props.item.hallMax ?? 0) - (path().at(-1)?.level ?? 0));
  const workTime = computed(() => (props.item.worker ? `${props.item.worker} time` : "Time"));
  return (
    <>
      <SheetHead
        name={props.item.name}
        of={props.item.equipment?.hero}
        level={props.item.level}
        to={props.item.next}
        detail={max() ? props.item.reason : levelsLeft(props.item.level, props.item.hallMax)}
        art={props.item.art}
        placeholder={itemIcon(props.item)}
      />

      <If when={props.item.equipment?.costs.length}>
        <Facts>
          <Each of={props.item.equipment?.costs.slice(0, 3) ?? []} key={(c) => c.name}>
            {(c) => <Fact label={c().name} value={amount(c().amount)} spoken={`${c().name}, ${amount(c().amount)}`} art={c().art} />}
          </Each>
        </Facts>
      </If>
      <If when={props.item.state !== "helper" && !max() && !props.item.equipment}>
        <Facts>
          <If
            when={props.item.cost}
            else={<Fact label="Cost" value="None" spoken="No cost" />}
          >
            {(cost) => (
              <Fact
                label={props.item.resource ?? "Cost"}
                value={amount(cost())}
                spoken={`Cost, ${price(cost(), props.item.resource)}`}
                art={props.item.resource && props.item.resourceArt}
              />
            )}
          </If>
          <If when={props.item.seconds}>
            {(seconds) => (
              <Fact icon={Timer} label={workTime()} value={duration(seconds())} spoken={`${workTime()}, ${spokenDuration(seconds())}`} />
            )}
          </If>
        </Facts>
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
      {/* A single one is the upgrade above. */}
      <If when={path().length > 1 && !props.item.equipment}>
        <View>
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>Next levels</Text>
          <Each of={path()} key={(l) => l.level}>
            {(level, i) => (
              <View style={{ flexDirection: "row", gap: 16 }}>
                <Mark first={i() === 0} last={i() === path().length - 1} locked={level().lock !== null} color={tabColor(props.item.tab)} />
                <PathRow level={level()} />
              </View>
            )}
          </Each>
          <If when={more() > 0}>
            <Text style={[type.bodyMedium, { paddingLeft: MARK + 16, paddingTop: 4, color: colors().textMedium }]}>
              {`And ${more()} more, up to level ${props.item.hallMax}`}
            </Text>
          </If>
        </View>
      </If>
    </>
  );
}

/** The width of a level's mark, and its distance from the top of its row. */
const MARK = 12;
const ABOVE = 18;

/** A level's mark on the line through all of them; a level that needs something first has an empty one. */
function Mark(props: { first: boolean; last: boolean; locked: boolean; color: string }) {
  return (
    <View style={{ width: MARK, alignItems: "center" }}>
      <View
        style={{
          position: "absolute",
          top: props.first ? ABOVE : 0,
          bottom: props.last ? undefined : 0,
          height: props.last ? ABOVE : undefined,
          width: 2,
          backgroundColor: colors().outline,
        }}
      />
      <View
        style={{
          marginTop: ABOVE,
          width: MARK,
          height: MARK,
          borderRadius: radius.full,
          borderWidth: 2,
          borderColor: props.locked ? colors().textLow : props.color,
          backgroundColor: props.locked ? colors().surface1 : props.color,
        }}
      />
    </View>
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
        flex: 1,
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

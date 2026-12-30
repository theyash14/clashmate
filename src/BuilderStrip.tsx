import { computed, signal, Text, View } from "nsh";
import { Hammer, Info } from "nsh-icon-lucide";
import { age, duration, type Overview, type Queue, setBuilders, village } from "./data";
import { ListRow } from "./ui/Button";
import { NumberTile } from "./ui/Choice";
import { Icon } from "./ui/Icon";
import { Note } from "./ui/Note";
import { Panel, PanelContent } from "./ui/Panel";
import { colors, radius, type } from "./ui/theme";

const WEEK = 7 * 24 * 60 * 60;

/** Says when the export is so old that the timers may be wrong. */
export function Outdated(props: { now: number }) {
  return (
    <If when={props.now - (village()?.exportedAt ?? props.now) >= WEEK}>
      <Note
        icon={Info}
        text={`Your last import is from ${age(village()?.exportedAt ?? 0, props.now)}. Levels and timers may be out of date.`}
      />
    </If>
  );
}

/**
 * How many builders are busy. When the import doesn't list them, a press asks how many there are. `below` is the end that stands
 * right below it, which it doesn't repeat.
 */
export function BuilderStrip(props: { builders: Overview["builders"]; now: number; below?: number | null }) {
  const asking = signal(false);
  return (
    <View>
      <Strip builders={props.builders} now={props.now} below={props.below ?? null} onAsk={props.builders.ask ? () => asking.set(true) : undefined} />
      <BuilderSheet
        open={asking()}
        total={props.builders.total}
        onClose={() => asking.set(false)}
        onPick={(n) => {
          setBuilders(n);
          asking.set(false);
        }}
      />
    </View>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Strip(props: { builders: Overview["builders"]; now: number; below: number | null; onAsk?: () => void }) {
  const title = computed(() => {
    const { busy, total } = props.builders;
    if (total === null) return busy === 0 ? "No builders busy" : `${plural(busy, "builder")} busy`;
    if (total === 1) return busy ? "Your builder is busy" : "Your builder is free";
    if (busy >= total) return `All ${total} builders busy`;
    return busy === 0 ? `All ${total} builders free` : `${total - busy} of ${total} builders free`;
  });
  const detail = computed(() => {
    const { busy, total, nextFree: next } = props.builders;
    // While one is free, when the next one will be is no news.
    if (next === null || next === props.below || (total !== null && busy < total)) return "";
    return `Next free in ${duration(Math.max(0, next - props.now))}`;
  });
  return (
    <WorkerStrip
      icon={Hammer}
      title={title()}
      detail={detail()}
      busy={props.builders.busy}
      total={props.builders.total}
      ask={props.onAsk && { hint: "Set how many builders you have", onPress: props.onAsk }}
    />
  );
}

/** What the Laboratory, Star Laboratory or Pet House is busy with, and until when. */
export function QueueStrip(props: { icon: string; name: string; short: string; queue: Queue; now: number }) {
  const timer = computed(() => props.queue.timer);
  const title = computed(() => {
    const t = timer();
    return t ? `${props.short} busy · free in ${duration(Math.max(0, t.endsAt - props.now))}` : `${props.name} free`;
  });
  const detail = computed(() => {
    const t = timer();
    if (!t) return "";
    return t.from === null ? t.name : `${t.name} ${t.from} → ${t.to}`;
  });
  return <WorkerStrip icon={props.icon} title={title()} detail={detail()} busy={timer() ? 1 : 0} total={1} />;
}

type Workers = {
  icon: string;
  title: string;
  detail: string;
  busy: number;
  total: number | null;
  ask?: { hint: string; onPress: () => void };
};

/** Workers with a mark for each, busy ones first. */
function WorkerStrip(props: Workers) {
  const label = computed(() => [props.title, props.detail, props.ask?.hint].filter(Boolean).join(". "));
  return (
    <ListRow label={label()} onPress={props.ask?.onPress} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}>
      <Icon icon={props.icon} tone={props.busy === 0 ? "ready" : "medium"} />
      <View style={{ flex: 1 }}>
        <Text style={[type.titleSmall, { color: colors().textHigh }]}>{props.title}</Text>
        <If when={props.detail}>
          {(detail) => <Text style={[type.bodySmall, { color: colors().textLow }]}>{detail()}</Text>}
        </If>
      </View>
      <If
        when={props.total}
        else={
          <If when={props.ask}>
            <Text style={[type.labelLarge, { color: colors().accent }]}>Set total</Text>
          </If>
        }
      >
        {(total) => (
          <View style={{ flexDirection: "row", gap: 4 }}>
            <Each of={Array.from({ length: total() }, (_, i) => i)} key={(i) => i}>
              {(i) => (
                <View
                  style={{
                    width: 16,
                    height: 6,
                    borderRadius: radius.full,
                    backgroundColor: i() < props.busy ? colors().upgrading : colors().surface3,
                  }}
                />
              )}
            </Each>
          </View>
        )}
      </If>
    </ListRow>
  );
}

function BuilderSheet(props: { open: boolean; total: number | null; onClose: () => void; onPick: (total: number) => void }) {
  return (
    <Panel open={props.open} label="How many Home Village builders?" onClose={props.onClose}>
      <PanelContent>
        <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>How many Home Village builders?</Text>
        <Text style={[type.bodyMedium, { color: colors().textMedium }]}>
          Your import doesn’t list them. The 6th is B.O.B, whom you unlock in the Builder Base.
        </Text>
        <View role="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
          <Each of={[1, 2, 3, 4, 5, 6]} key={(n) => n}>
            {(n) => <NumberTile value={n()} label={plural(n(), "builder")} checked={props.total === n()} onPress={() => props.onPick(n())} />}
          </Each>
        </View>
      </PanelContent>
    </Panel>
  );
}

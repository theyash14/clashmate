import { computed, Image, Text, View, type JSX } from "nsh";
import { ChevronRight, FlaskConical, Hammer, Lock, Sparkles, Timer } from "nsh-icon-lucide";
import { amount, artUrl, type CostLeft, duration, type Faster, spokenDuration, type Upgrade } from "./data";
import { Bar } from "./ui/Bar";
import { PressRow } from "./ui/Button";
import { Artwork, createArtwork, iconImage, ResourceIcon } from "./ui/Icon";
import { largeText } from "./ui/layout";
import { colors, finishing, radius, type } from "./ui/theme";

/** The width and height of the button at the end of a row. */
const TARGET = 48;
const flask = iconImage(FlaskConical);
const hammer = iconImage(Hammer);
const lock = iconImage(Lock);
const sparkles = iconImage(Sparkles);
const timer = iconImage(Timer, 24, TARGET);
const chevron = iconImage(ChevronRight, 20, TARGET);

/** "3,000,000 Gold", for a screen reader. */
export const price = (cost: number | null, resource: string | null) =>
  cost === null ? "No cost" : `${amount(cost)}${resource ? ` ${resource}` : ""}`;

/** What stands for an item without artwork: helpers have none. */
export function itemIcon(item: Upgrade): string | null {
  if (item.state !== "helper") return null;
  if (item.name.startsWith("Builder")) return hammer;
  return item.name.startsWith("Lab") ? flask : sparkles;
}

/** It has a timer: it runs, or is over while the import still has the old level. */
const timed = (item: Upgrade) => item.state === "running" || item.state === "ready";

/**
 * One upgrade. The list makes a row once and reuses it, so everything reads `item()` in a binding.
 *
 * Available, locked and finished rows share the same views and only change their content: rows
 * that made and removed views as they were reused cost dropped frames on Android. Only a running
 * row, of which there are a few, has views of its own.
 */
export function UpgradeRow(props: { item: Upgrade; now: number; onOpen: () => void; onStart: () => void }) {
  const running = computed(() => timed(props.item));
  const title = computed(() => {
    const { section, level, name, copies } = props.item;
    if (section === "walls") return `Level ${level}`;
    return copies > 1 ? `${name} × ${copies}` : name;
  });
  const over = computed(() => running() && (props.item.endsAt ?? 0) <= props.now);
  /** The time left, or that the next level takes. */
  const time = computed(() => {
    const { state, endsAt, reason, seconds } = props.item;
    if (running()) return over() ? "Ready" : duration((endsAt ?? 0) - props.now);
    if (state === "max") return "Max";
    return reason === null && seconds ? duration(seconds) : "";
  });
  /** The state of the row, which its colours show. */
  const spoken = computed(() => {
    const { endsAt, reason, cost, resource, seconds, copies } = props.item;
    if (running()) {
      const left = (endsAt ?? 0) - props.now;
      return left <= 0 ? "Ready" : `Upgrading, ${spokenDuration(left)} left`;
    }
    if (reason !== null) return reason;
    return `${price(cost, resource)}${seconds ? `, ${spokenDuration(seconds)}` : ""}${copies > 1 ? " each" : ""}`;
  });
  return (
    <PressRow
      label={`${props.item.name}${props.item.copies > 1 ? `, ${props.item.copies} copies` : ""}, level ${props.item.level}. ${spoken()}`}
      onPress={props.onOpen}
      style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 80, paddingVertical: 10 }}
    >
      <Artwork url={props.item.art && artUrl(props.item.art)} placeholder={itemIcon(props.item)} size={64} corner={radius.lg} bare />
      <View style={{ flex: 1, gap: 2 }}>
        <Pair
          left={
            <Text style={[type.titleMedium, { flexShrink: 1, color: colors().textHigh, numberOfLines: largeText() ? 4 : 2 }]}>
              {title()}
            </Text>
          }
          right={
            <Text style={[type.numeralBody, { color: running() ? (over() ? colors().ready : colors().upgrading) : colors().textMedium }]}>
              {time()}
            </Text>
          }
        />
        <Pair left={<Levels item={props.item} />} right={<Price item={props.item} />} />
        <Reason item={props.item} />
        <If when={running()}>
          <Progress item={props.item} now={props.now} />
        </If>
      </View>
      {/*
        The same lane on every row, so that times and costs stand in one line. The target reaches over the gap before it,
        not past the row's end: Android cuts it off there. It is an image and no `Button`, so that a row has no view more.
      */}
      <Image
        role={props.item.canStart ? "button" : undefined}
        accessibilityLabel={props.item.canStart ? `Start timer for ${props.item.name}` : undefined}
        importantForAccessibility={props.item.canStart ? "yes" : "no"}
        onPress={() => (props.item.canStart ? props.onStart() : props.onOpen())}
        activeStyle={{ opacity: 0.6 }}
        src={props.item.canStart ? timer : chevron}
        fadeDuration={0}
        style={{
          width: TARGET,
          height: TARGET,
          marginLeft: -22,
          objectFit: "contain",
          tintColor: props.item.canStart ? colors().textHigh : colors().textLow,
        }}
      />
    </PressRow>
  );
}

/** What stands at both ends of a line; with large text the second goes below the first. */
export function Pair(props: { left: JSX.Element; right: JSX.Element }) {
  return (
    <View
      style={{
        flexDirection: largeText() ? "column" : "row",
        alignItems: largeText() ? "flex-start" : "center",
        justifyContent: "space-between",
        columnGap: 12,
      }}
    >
      {props.left}
      {props.right}
    </View>
  );
}

/** "Level 20 → 21 / 27" of a row, without the limit once the next level reaches it; of walls "× 120 to level 16", their level is the title. */
export function Levels(props: { item: Upgrade }) {
  const parts = computed(() => levels(props.item));
  return (
    <Text style={[type.numeralText, { flexShrink: 1, color: colors().textMedium }]}>
      {parts()[0]}
      <Text style={{ color: colors().textLow }}>{parts()[1] && ` ${parts()[1]}`}</Text>
    </Text>
  );
}

/** What the next level costs, after its resource's artwork. */
function Price(props: { item: Upgrade }) {
  const shown = computed(() => props.item.reason === null && !timed(props.item) && props.item.state !== "helper");
  const art = createArtwork(() => (shown() && props.item.resourceArt ? artUrl(props.item.resourceArt) : null));
  const text = computed(() => {
    const { cost, resource, copies } = props.item;
    if (!shown()) return "";
    if (cost === null) return "No cost";
    // The name stands in for artwork that is missing or did not load.
    return `${art.url() || !resource ? "" : `${resource} `}${amount(cost)}${copies > 1 ? " each" : ""}`;
  });
  return (
    <View style={{ display: text() ? "flex" : "none", flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Image
        src={art.url() ?? lock}
        fadeDuration={0}
        onError={art.fail}
        style={{ display: art.url() ? "flex" : "none", width: 16, height: 16, objectFit: "contain" }}
      />
      <Text style={[type.numeralBody, { color: colors().textMedium }]}>{text()}</Text>
    </View>
  );
}

/** What an upgrade needs first; a finished one says so with "Max" already. */
function Reason(props: { item: Upgrade }) {
  const text = computed(() => (props.item.state === "max" ? null : props.item.reason));
  return (
    <Text style={[type.bodySmall, { display: text() === null ? "none" : "flex", color: colors().textLow }]}>{text() ?? ""}</Text>
  );
}

/** The two parts of an item's level: where it is and goes, then its limit. */
function levels({ level, next, state, copies, section, hallMax }: Upgrade): [string, string] {
  if (section === "walls") return [`× ${copies}`, next === null ? "" : `to level ${next}`];
  if (state === "helper") return [`Level ${level}`, hallMax === null ? "" : `/ ${hallMax}`];
  const limit = hallMax === null || state === "max" || (next !== null && next >= hallMax) ? "" : `/ ${hallMax}`;
  return [next === null ? `Level ${level}` : `Level ${level} → ${next}`, limit];
}

/** Up to three ores that a level of equipment costs, or what it needs first; a finished one says "Max" already. */
export function Ores(props: { item: Upgrade }) {
  const costs = computed(() => (props.item.reason ? [] : (props.item.equipment?.costs ?? []).slice(0, 3)));
  return (
    <If when={costs().length > 0} else={<Reason item={props.item} />}>
      <View style={{ minHeight: 20, flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 }}>
        <Each of={costs()} key={(c) => c.name}>
          {(c) => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <ResourceIcon url={c().art ? artUrl(c().art ?? "") : null} size={16} name={c().name} />
              <Text style={[type.numeralBody, { color: colors().textMedium }]}>{amount(c().amount)}</Text>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

/** "Still needed: 700 gold", for a screen reader. */
export const stillNeeded = (costs: CostLeft[]) =>
  costs.length ? `Still needed: ${costs.map((c) => `${amount(c.amount)} ${c.name.toLowerCase()}`).join(", ")}` : "";

/** What the levels left still cost, each resource after its artwork. */
export function StillNeeded(props: { costs: CostLeft[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 4 }}>
      <Text style={[type.bodySmall, { color: colors().textMedium }]}>Still needed</Text>
      <Each of={props.costs} key={(c) => c.name}>
        {(c) => (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <ResourceIcon url={c().art && artUrl(c().art!)} size={20} name={c().name} />
            <Text style={[type.numeralBody, { color: colors().textHigh }]}>{amount(c().amount)}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** "3,000,000 · 1d 12h" after the resource's artwork. */
export function Cost(props: { cost: number | null; resource: string | null; resourceArt: string | null; seconds: number | null }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", flexShrink: 1, alignItems: "center", columnGap: 6 }}>
      <If when={props.cost === null ? null : props.resource}>
        {(name) => <ResourceIcon url={props.resourceArt && artUrl(props.resourceArt)} size={20} name={name()} />}
      </If>
      <Text style={[type.numeralBody, { color: colors().textMedium }]}>
        {props.cost === null ? "No cost" : amount(props.cost)}
      </Text>
      <If when={props.seconds}>
        {(seconds) => (
          <Text style={[type.numeralBody, { color: colors().textLow }]}>{`· ${duration(seconds())}`}</Text>
        )}
      </If>
    </View>
  );
}

/** The time left at the end of a row, "Ready" once it is over. */
export function TimeText(props: { endsAt: number; now: number }) {
  const ready = computed(() => props.endsAt <= props.now);
  return (
    <Text style={[type.numeralMedium, { color: ready() ? colors().ready : colors().upgrading }, finishing()]}>
      {ready() ? "Ready" : duration(props.endsAt - props.now)}
    </Text>
  );
}

/** What the bar of an upgrade needs. */
export interface Timed {
  endsAt: number | null;
  seconds: number | null;
  faster: Faster[];
}

/** How much of an upgrade is done, in percent with one decimal. */
export function progress(item: Timed, now: number): number {
  const { endsAt, seconds, faster } = item;
  if (endsAt === null) return 0;
  if (endsAt <= now) return 100;
  // At the normal speed: a potion does more of it in the same time.
  const left = faster.reduce((sum, f) => sum + f.extra * Math.max(0, Math.min(f.until, endsAt) - now), endsAt - now);
  return seconds ? Math.round(Math.min(1, Math.max(0, 1 - left / seconds)) * 1000) / 10 : 0;
}

/** How far the running upgrade is, green once it is over. */
export function Progress(props: { item: Timed; now: number; height?: number }) {
  const over = computed(() => props.item.endsAt !== null && props.item.endsAt <= props.now);
  const percent = computed(() => progress(props.item, props.now));
  return (
    <View style={{ marginTop: props.height ? 0 : 6 }}>
      <Bar percent={percent()} color={over() ? colors().ready : colors().upgrading} height={props.height ?? 4} />
    </View>
  );
}

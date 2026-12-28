import { computed, effect, fontScale, List, safeArea, Scroll, signal, Text, untracked, View, type JSX } from "nsh";
import { ArrowLeftRight, Check, ChevronRight, ClipboardPaste, Download, History, Info, Trash2 } from "nsh-icon-lucide";
import { Action, Note } from "./controls";
import {
  artUrl, compareImport, date, dayTitle, deleteImport, history, levelHistory, moment, revision, village, type Comparison, type Copies,
  type HistoryEntry, type LevelHistory,
} from "./data";
import { DeleteDialog } from "./DeleteDialog";
import { Artwork, Icon } from "./Icon";
import { LevelsLine } from "./LevelsLine";
import { Panel, PanelContent, PanelOption } from "./Panel";
import { builderBase } from "./place";
import { SubPage } from "./SubPage";
import { colors, pressRow, radius, ripple, type } from "./theme";
import { gutter } from "./layout";

/** Pets and other items show under All only. */
const FILTERS = [
  { title: "All", kind: null },
  { title: "Builders", kind: "builder" },
  { title: "Lab", kind: "lab" },
  { title: "Heroes", kind: "hero" },
] as const;

const KINDS = { import: "Import", builder: "Builder", lab: "Lab", hero: "Hero", pet: "Pet", other: "Upgrade" };

/** A day's title, or an entry of that day. */
type Row = { key: string; day: string; count: number; first: boolean } | { key: string; entry: HistoryEntry };

/** The levels gained since the first import, then the imports and finished upgrades by day, of the profile that is shown. */
export function HistoryScreen(props: { onBack: () => void; onImport: () => void }) {
  const entries = signal<HistoryEntry[] | null>(null);
  const levels = signal<LevelHistory | null>(null);
  /** The village that the other pages show. */
  const inBuilderBase = computed(() => builderBase() && (village()?.builderHall ?? null) !== null);
  const failed = signal(false);
  let asked = 0;
  // Read again on each change; only the last answer counts.
  effect(() => {
    revision();
    const builder = inBuilderBase();
    const ask = ++asked;
    untracked(() =>
      Promise.all([history(), levelHistory(builder)]).then(
        ([read, line]) => {
          if (ask !== asked) return;
          levels.set(line);
          entries.set(read);
          failed.set(false);
        },
        () => {
          if (ask === asked) failed.set(true);
        },
      ),
    );
  });
  const filter = signal<(typeof FILTERS)[number]>(FILTERS[0]);
  const rows = computed(() => group((entries() ?? []).filter((e) => !filter().kind || e.kind === filter().kind)));
  const options = signal<HistoryEntry | null>(null);
  const comparison = signal<Comparison | null>(null);
  const deleting = signal<HistoryEntry | null>(null);

  return (
    <SubPage title="History" most={640} onBack={props.onBack}>
      <If when={failed()}>
        <View style={{ paddingHorizontal: gutter(640), paddingVertical: 8 }}>
          <Note icon={Info} text="Your history couldn’t be read. Nothing was changed." />
        </View>
      </If>
      <If when={entries()?.length === 0} else={
        <List
          testID="history"
          each={rows()}
          keyExtractor={(r) => r.key}
          estimatedItemSize={56}
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: gutter(640), paddingBottom: 32 + safeArea().bottom }}
          header={
            <View>
              <If when={levels()}>{(l) => <LevelsLine history={l()} builderBase={inBuilderBase()} most={640} />}</If>
              <Scroll horizontal scrollbar={false} style={{ flexGrow: 0, minHeight: 56 }} contentStyle={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Each of={FILTERS}>
                  {(f) => <Chip title={f().title} selected={filter() === f()} onPress={() => filter.set(f())} />}
                </Each>
              </Scroll>
            </View>
          }
          empty={
            <If when={entries()}>
              <Text style={[type.bodyMedium, { paddingVertical: 24, color: colors().textLow }]}>Nothing matches this filter.</Text>
            </If>
          }
        >
          {(row) => <HistoryRow row={row()} name={village()?.name ?? ""} onOpen={(e) => options.set(e)} />}
        </List>
      }>
        <Empty onImport={props.onImport} />
      </If>
      <ImportOptions
        entry={options()}
        onClose={() => options.set(null)}
        onCompare={(id) => {
          options.set(null);
          comparison.set(compareImport(id));
        }}
        onDelete={(entry) => {
          options.set(null);
          deleting.set(entry);
        }}
      />
      <ComparisonPanel comparison={comparison()} onClose={() => comparison.set(null)} />
      <DeleteDialog
        open={deleting() !== null}
        title="Delete this import?"
        text={`This removes the import of ${date(deleting()?.at ?? 0)}. Your profile, timers and other imports stay.`}
        action="Delete import"
        failure="The import couldn’t be deleted."
        onDelete={() => {
          const id = deleting()?.import;
          if (id) deleteImport(id);
        }}
        onClose={() => deleting.set(null)}
      />
    </SubPage>
  );
}

/** The entries under a title for each day, in the device's time zone. */
function group(entries: HistoryEntry[]): Row[] {
  const now = Date.now() / 1000;
  const days: { day: string; entries: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayTitle(entry.at, now);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days.flatMap(({ day, entries }, i) => [
    { key: `day-${day}`, day, count: entries.length, first: i === 0 },
    ...entries.map((entry) => ({ key: entry.key, entry })),
  ]);
}

function Chip(props: { title: string; selected: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.6 }}
      style={{ minHeight: 48, justifyContent: "center" }}
    >
      <View
        style={{
          minHeight: 32,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingLeft: props.selected ? 12 : 16,
          paddingRight: 16,
          borderRadius: radius.full,
          backgroundColor: props.selected ? colors().accentContainer : colors().surface1,
        }}
      >
        <If when={props.selected}>
          <Icon icon={Check} size={18} tone="onAccentContainer" />
        </If>
        <Text style={[type.labelLarge, { color: props.selected ? colors().onAccentContainer : colors().textMedium }]}>{props.title}</Text>
      </View>
    </View>
  );
}

/** The width of a day's mark. */
const MARK = 12;

/** A part of the line through the days, with what stands beside it. */
function Rail(props: { mark?: boolean; first?: boolean; children?: JSX.Element }) {
  return (
    <View style={{ flexDirection: "row", gap: 16 }}>
      <View style={{ width: MARK, alignItems: "center" }}>
        {/* It starts at the mark of the first day. */}
        <View style={{ position: "absolute", top: props.first ? 6 + 10 * fontScale() : 0, bottom: 0, width: 2, backgroundColor: colors().outline }} />
        <If when={props.mark}>
          <View
            style={{
              // Beside the middle of the day.
              marginTop: 10 * fontScale(),
              width: MARK,
              height: MARK,
              borderRadius: radius.full,
              borderWidth: 2,
              borderColor: colors().ready,
              backgroundColor: colors().background,
            }}
          />
        </If>
      </View>
      <View style={{ flex: 1 }}>{props.children}</View>
    </View>
  );
}

function HistoryRow(props: { row: Row; name: string; onOpen: (entry: HistoryEntry) => void }) {
  const day = computed(() => ("day" in props.row ? props.row : null));
  const item = computed(() => ("entry" in props.row ? props.row : null));
  return (
    <>
      <If when={day()}>
        {(d) => (
          <Rail mark first={d().first}>
            <Text
              role="header"
              accessibilityLabel={`${d().day}, ${d().count}`}
              style={[type.titleSmall, { paddingTop: 6, paddingBottom: 4, color: colors().textHigh }]}
            >
              {d().day}
            </Text>
          </Rail>
        )}
      </If>
      <If when={item()}>
        {(i) => (
          <Rail>
            <If when={i().entry.kind === "import"} else={<Finished entry={i().entry} />}>
              <Imported entry={i().entry} name={props.name} onOpen={() => props.onOpen(i().entry)} />
            </If>
          </Rail>
        )}
      </If>
    </>
  );
}

const PICTURE = 48;

/** An import, which opens what can be done with it. */
function Imported(props: { entry: HistoryEntry; name: string; onOpen: () => void }) {
  const time = computed(() => moment(props.entry.at).time);
  const hall = computed(() => (props.entry.townHall === null ? props.name : `${props.name} · TH${props.entry.townHall}`));
  return (
    <View
      role="button"
      accessible
      accessibilityLabel={`Imported at ${time()}, ${hall()}`}
      onPress={props.onOpen}
      android={ripple()}
      style={[pressRow, { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 }]}
    >
      <View style={{ width: PICTURE, alignItems: "center" }}>
        <Icon icon={Download} size={20} tone="medium" />
      </View>
      <Text style={[type.bodyMedium, { flex: 1, color: colors().textMedium }]}>{`Imported at ${time()}`}</Text>
      <Icon icon={ChevronRight} size={16} tone="low" />
    </View>
  );
}

/** A finished upgrade with its new level. */
function Finished(props: { entry: HistoryEntry }) {
  const name = computed(() => `${props.entry.name}${props.entry.copies > 1 ? ` × ${props.entry.copies}` : ""}`);
  const time = computed(() => (props.entry.timed ? moment(props.entry.at).time : ""));
  const levels = computed(() => `${props.entry.from} → ${props.entry.to}`);
  return (
    <View
      accessible
      accessibilityLabel={[name(), levels(), time(), KINDS[props.entry.kind].toLowerCase()].filter(Boolean).join(", ")}
      style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
    >
      <Artwork url={props.entry.art && artUrl(props.entry.art)} size={PICTURE} corner={radius.md} bare />
      <View style={{ flex: 1 }}>
        <Text style={[type.titleSmall, { color: colors().textHigh }]}>{name()}</Text>
        <If when={time()}>
          {(t) => <Text style={[type.bodySmall, { fontVariant: ["tabular-nums"], color: colors().textMedium }]}>{t()}</Text>}
        </If>
      </View>
      <Text style={[type.bodyLarge, { fontVariant: ["tabular-nums"], color: colors().textMedium }]}>
        {`${props.entry.from} → `}
        <Text style={[type.numeralMedium, { color: colors().textHigh }]}>{`${props.entry.to}`}</Text>
      </Text>
    </View>
  );
}

function Empty(props: { onImport: () => void }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 48, paddingBottom: 64 }}>
      <View
        style={{ width: 96, height: 96, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, backgroundColor: colors().surface2 }}
      >
        <Icon icon={History} size={40} tone="medium" />
      </View>
      <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>No history yet</Text>
      <Text style={[type.bodyMedium, { color: colors().textMedium, textAlign: "center" }]}>
        Finished upgrades and imports show up here.
      </Text>
      <Action icon={ClipboardPaste} label="Import player data" primary onPress={props.onImport} />
    </View>
  );
}

/** Compare or delete one import; `null` closes it. */
function ImportOptions(props: {
  entry: HistoryEntry | null;
  onClose: () => void;
  onCompare: (id: number) => void;
  onDelete: (entry: HistoryEntry) => void;
}) {
  // It stays in the sheet while that closes.
  let last: HistoryEntry | null = null;
  const entry = computed(() => (last = props.entry ?? last));
  const title = computed(() => {
    const { day, time } = moment(entry()?.at ?? 0);
    return `Import of ${day}, ${time}`;
  });
  return (
    <Panel open={props.entry !== null} label={title()} onClose={props.onClose}>
      <PanelContent>
        <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>{title()}</Text>
        <If when={entry()}>
          {(e) => (
            <View>
              <If when={e().comparable}>
                <PanelOption
                  icon={ArrowLeftRight}
                  title="Compare with previous import"
                  onPress={() => props.onCompare(e().import ?? 0)}
                />
              </If>
              <If
                when={e().current}
                else={
                  <PanelOption
                    icon={Trash2}
                    title="Delete import"
                    danger
                    line={e().comparable}
                    onPress={() => props.onDelete(e())}
                  />
                }
              >
                <Note icon={Info} text="This is your current import, so it can’t be deleted." />
              </If>
            </View>
          )}
        </If>
      </PanelContent>
    </Panel>
  );
}

const copies = (of: Copies) =>
  of.length === 0 ? "Not owned" : of.map(([level, n]) => (level === null ? `× ${n}` : `Level ${level} × ${n}`)).join(", ");

/** What changed between two imports; `null` closes it. */
function ComparisonPanel(props: { comparison: Comparison | null; onClose: () => void }) {
  let last: Comparison | null = null;
  const shown = computed(() => (last = props.comparison ?? last));
  const figures = computed(() => {
    const c = shown();
    if (!c) return [];
    const all = [
      { label: "Town Hall", before: c.before.townHall, after: c.after.townHall },
      { label: "Builder Hall", before: c.before.builderHall, after: c.after.builderHall },
      { label: "Experience", before: c.before.experience, after: c.after.experience },
      { label: "Trophies", before: c.before.trophies, after: c.after.trophies },
    ];
    return all.filter((f) => f.before !== null || f.after !== null);
  });
  return (
    <Panel open={props.comparison !== null} label="What changed" onClose={props.onClose}>
      <PanelContent>
        <View style={{ gap: 4 }}>
          <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>What changed</Text>
          <Text style={[type.bodySmall, { color: colors().textLow }]}>
            {`${date(shown()?.before.at ?? 0)} → ${date(shown()?.after.at ?? 0)}`}
          </Text>
        </View>
        <View style={{ gap: 8 }}>
          <Each of={figures()} key={(f) => f.label}>
            {(f) => (
              <View style={{ flexDirection: "row", gap: 12 }}>
                <Text style={[type.bodyMedium, { flex: 1, color: colors().textMedium }]}>{f().label}</Text>
                <Text style={[type.numeralSmall, { color: colors().textHigh }]}>{`${f().before ?? "–"} → ${f().after ?? "–"}`}</Text>
              </View>
            )}
          </Each>
        </View>
        <View style={{ height: 1, backgroundColor: colors().outline }} />
        <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>{`Changes · ${shown()?.changes.length ?? 0}`}</Text>
        <If when={shown()?.changes.length === 0}>
          <Text style={[type.bodyMedium, { color: colors().textLow }]}>No changes.</Text>
        </If>
        <Each of={shown()?.changes ?? []}>
          {(c) => (
            <View>
              <Text style={[type.titleSmall, { color: colors().textHigh }]}>{c().name}</Text>
              <Text style={[type.bodySmall, { color: colors().textLow }]}>{`${copies(c().before)} → ${copies(c().after)}`}</Text>
            </View>
          )}
        </Each>
      </PanelContent>
    </Panel>
  );
}

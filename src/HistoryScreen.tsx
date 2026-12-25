import { computed, effect, List, safeArea, Scroll, signal, Text, untracked, View } from "nsh";
import { ArrowLeftRight, Check, ClipboardPaste, Download, History, Info, Trash2 } from "nsh-icon-lucide";
import { Action, Note } from "./controls";
import {
  artUrl, compareImport, date, dayTitle, deleteImport, history, moment, revision, village, type Comparison, type Copies, type HistoryEntry,
} from "./data";
import { DeleteDialog } from "./DeleteDialog";
import { Artwork, Icon } from "./Icon";
import { Panel, PanelContent, PanelOption } from "./Panel";
import { SubPage } from "./SubPage";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";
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
type Row = { key: string; day: string; count: number } | { key: string; entry: HistoryEntry; first: boolean; };

/** The imports and finished upgrades of the profile that is shown, by day. */
export function HistoryScreen(props: { onBack: () => void; onImport: () => void }) {
  const entries = signal<HistoryEntry[] | null>(null);
  const failed = signal(false);
  let asked = 0;
  // Read again on each change; only the last answer counts.
  effect(() => {
    revision();
    const ask = ++asked;
    untracked(() =>
      history().then(
        (read) => {
          if (ask !== asked) return;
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
            <Scroll horizontal scrollbar={false} style={{ flexGrow: 0, minHeight: 56 }} contentStyle={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Each of={FILTERS}>
                {(f) => <Chip title={f().title} selected={filter() === f()} onPress={() => filter.set(f())} />}
              </Each>
            </Scroll>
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
  return days.flatMap(({ day, entries }) => [
    { key: `day-${day}`, day, count: entries.length },
    ...entries.map((entry, i) => ({ key: entry.key, entry, first: i === 0 })),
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

function HistoryRow(props: { row: Row; name: string; onOpen: (entry: HistoryEntry) => void }) {
  const day = computed(() => ("day" in props.row ? props.row : null));
  const item = computed(() => ("entry" in props.row ? props.row : null));
  return (
    <>
      <If when={day()}>
        {(d) => (
          <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 }}>
            <Text role="header" accessibilityLabel={`${d().day}, ${d().count}`} style={[type.titleMedium, { color: colors().textHigh }]}>{d().day}</Text>
            <Text importantForAccessibility="no" style={[type.numeralSmall, { color: colors().textLow }]}>{`${d().count}`}</Text>
          </View>
        )}
      </If>
      <If when={item()}>
        {(i) => (
          <View style={divider(!i().first)}>
            <Entry entry={i().entry} name={props.name} onOpen={() => props.onOpen(i().entry)} />
          </View>
        )}
      </If>
    </>
  );
}

function Entry(props: { entry: HistoryEntry; name: string; onOpen: () => void }) {
  const isImport = computed(() => props.entry.kind === "import");
  const title = computed(() => {
    const { kind, name, copies } = props.entry;
    if (kind === "import") return "Imported player data";
    return `${kind === "lab" ? "Lab · " : ""}${name}${copies > 1 ? ` × ${copies}` : ""}`;
  });
  const detail = computed(() => {
    const { from, to, townHall } = props.entry;
    if (!isImport()) return `${from} → ${to}`;
    return townHall === null ? props.name : `${props.name} · TH${townHall}`;
  });
  const time = computed(() => (props.entry.timed ? moment(props.entry.at).time : ""));
  return (
    <View
      role={isImport() ? "button" : undefined}
      accessible
      accessibilityLabel={[title(), detail(), time(), KINDS[props.entry.kind].toLowerCase()].filter(Boolean).join(", ")}
      onPress={() => {
        if (isImport()) props.onOpen();
      }}
      android={ripple(isImport())}
      style={[pressRow, { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 8 }]}
    >
      <If when={isImport()} else={<Artwork url={props.entry.art && artUrl(props.entry.art)} size={44} corner={radius.md} bare />}>
        <View
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, backgroundColor: colors().surface3 }}
        >
          <Icon icon={Download} size={20} tone="medium" />
        </View>
      </If>
      <View style={{ flex: 1 }}>
        <Text style={[type.titleSmall, { color: colors().textHigh }]}>{title()}</Text>
        <Text style={[type.numeralSmall, { color: colors().textLow }]}>{detail()}</Text>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <If when={time()}>
          {(t) => <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{t()}</Text>}
        </If>
        <Text style={[type.labelMedium, { color: colors().textLow }]}>{KINDS[props.entry.kind]}</Text>
      </View>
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

import { computed, linkedSignal, signal } from "nsh";
import { createTimerClock } from "./clock";
import { overview, type Upgrade } from "./data";
import { spot } from "./place";
import { removed, started } from "./timers";
import { smoothly } from "./ui/motion";
import { UpgradeSheet } from "./UpgradeSheet";

/** The clock of a page of upgrades and the sheet that opens from its rows. */
export function createSheet(rows: () => Upgrade[], page: { builderBase: () => boolean; onImport: () => void }) {
  const selectedId = signal<string | null>(null);
  // A row that got or lost a timer has another ID: the sheet keeps the last one while it closes.
  let last: Upgrade | null = null;
  const selected = computed(() => (last = rows().find((u) => u.id === selectedId()) ?? last));
  /** Closed again on another page or profile. */
  const shown = linkedSignal(() => (spot(), false));
  const starting = signal(false);
  const builders = computed(() => (starting() ? (overview(page.builderBase())?.builders ?? null) : null));

  const { now, refresh } = createTimerClock(rows);

  const open = (item: Upgrade, start: boolean) => {
    selectedId.set(item.id);
    starting.set(start);
    shown.set(true);
  };
  return {
    now,
    /** The item's details. */
    open: (item: Upgrade) => open(item, false),
    /** The time left of its timer. */
    start: (item: Upgrade) => open(item, true),
    Sheet: () => (
      <UpgradeSheet
        open={shown()}
        item={selected()}
        now={now()}
        // Not once fresh data says that it can't have a timer. While the sheet closes it stays as it is.
        starting={starting() && (!shown() || selected()?.canStart !== false)}
        builders={builders()}
        onClose={() => shown.set(false)}
        onStarting={() => smoothly(() => starting.set(true), false)}
        onStart={(u, left, remind) => {
          shown.set(false);
          started(u, left, remind);
          refresh();
        }}
        onImport={() => {
          shown.set(false);
          page.onImport();
        }}
        onRemove={(u) => {
          shown.set(false);
          removed(u.id);
        }}
      />
    ),
  };
}

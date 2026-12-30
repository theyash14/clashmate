import { cleanup, computed, signal } from "nsh";
import { boostsEnded, changed, overview, type Upgrade } from "./data";
import { removed, started } from "./timers";
import { smoothly } from "./ui/motion";
import { UpgradeSheet } from "./UpgradeSheet";

const seconds = () => Math.floor(Date.now() / 1000);

/** The clock of a page of upgrades and the sheet that opens from its rows. */
export function createSheet(rows: () => Upgrade[], page: { builderBase: () => boolean; onImport: () => void }) {
  const selectedId = signal<string | null>(null);
  // A row that got or lost a timer has another ID: the sheet keeps the last one while it closes.
  let last: Upgrade | null = null;
  const selected = computed(() => (last = rows().find((u) => u.id === selectedId()) ?? last));
  const shown = signal(false);
  const starting = signal(false);
  const builders = computed(() => (starting() ? (overview(page.builderBase())?.builders ?? null) : null));

  const now = signal(seconds());
  const clock = setInterval(() => {
    const before = now();
    now.set(seconds());
    // A finished timer frees its queue, so the other rows change too.
    if (rows().some((u) => u.endsAt !== null && u.endsAt > before && u.endsAt <= now()) || boostsEnded(before, now())) changed();
  }, 1000);
  cleanup(() => clearInterval(clock));

  const open = (item: Upgrade, start: boolean) => {
    selectedId.set(item.id);
    starting.set(start);
    shown.set(true);
  };
  return {
    now: () => now(),
    /** The item's details. */
    open: (item: Upgrade) => open(item, false),
    /** The time left of its timer. */
    start: (item: Upgrade) => open(item, true),
    Sheet: () => (
      <UpgradeSheet
        open={shown()}
        item={selected()}
        now={now()}
        starting={starting()}
        builders={builders()}
        onClose={() => shown.set(false)}
        onStarting={() => smoothly(() => starting.set(true), false)}
        onStart={(u, left, remind) => {
          shown.set(false);
          started(u, left, remind);
          now.set(seconds());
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

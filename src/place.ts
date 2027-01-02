import { batch, computed, effect, lifecycle, signal, untracked } from "nsh";
import { Reminders, Settings } from "clashmate-core";
import { arrangement, setArrangement, setTimerArrangement, TIMER_CHOICES, timerArrangement, UPGRADE_CHOICES } from "./arrange";
import { dataDir, parse, selectProfile, type Tab, village } from "./data";

/** How long the app opens where it was left; Android, too, starts an app anew after about half an hour. */
const KEPT = 30 * 60 * 1000;

const PAGES = ["overview", "upgrades", "heroes", "timers"] as const;
const TABS: Tab[] = ["defenses", "resources", "army", "traps", "walls"];
/** The pages above those that open again. An import does not: its text is private and is not kept. */
const ABOVE = ["history", "settings", "reminders"] as const;

export type Page = (typeof PAGES)[number];
export type Above = (typeof ABOVE)[number];

const place = { page: signal<Page>("overview"), tab: signal<Tab>("defenses"), builderBase: signal(false) };

/** The page of the navigation bar; the import returns to the first. */
export const page = () => place.page();
export const showPage = (id: Page) => place.page.set(id);

/** The page and the profile on it. A sheet about an upgrade belongs to both: a reminder's link can change them under it. */
export const spot = computed(() => `${page()} ${village()?.tag}`);

/** The tab of Upgrades. */
export const tab = () => place.tab();
export const showTab = (id: Tab) => place.tab.set(id);

/** Whether the profile shown has a Builder Base. */
export const hasBuilderBase = computed(() => (village()?.builderHall ?? null) !== null);
/** The village of all pages. A profile without a Builder Base shows its Home Village, and the choice stays for the others. */
export const inBuilderBase = computed(() => place.builderBase() && hasBuilderBase());
export const showBuilderBase = (on: boolean) => place.builderBase.set(on);

const oneOf = <T extends string>(of: readonly T[], value: unknown) => of.find((v) => v === value);

function arranged<S extends string, F extends string>(
  value: { sort?: unknown; show?: unknown } | undefined,
  of: { sort: { id: S }[]; show: { id: F }[] },
) {
  const sort = oneOf(of.sort.map((s) => s.id), value?.sort);
  const show = of.show.map((s) => s.id).filter((id) => Array.isArray(value?.show) && value.show.includes(id));
  return sort && show.length ? { sort, show } : null;
}

/** Puts the pages back as they were left, when Android closed the app a short time ago. Returns the page above them. */
export function reopen(): Above | null {
  let left;
  try {
    left = JSON.parse(Settings.place(dataDir)) ?? {};
  } catch {
    return null;
  }
  const ago = Date.now() - left.at;
  if (!(ago >= 0 && ago < KEPT)) return null;
  batch(() => {
    showPage(oneOf(PAGES, left.page) ?? "overview");
    showTab(oneOf(TABS, left.tab) ?? "defenses");
    showBuilderBase(left.builderBase === true);
    const upgrades = arranged(left.upgrades, UPGRADE_CHOICES);
    if (upgrades) setArrangement(upgrades);
    const timers = arranged(left.timers, TIMER_CHOICES);
    if (timers) setTimerArrangement(timers);
  });
  return oneOf(ABOVE, left.above) ?? null;
}

/** The link of a reminder, which any app can send: it only shows a page. `false` for another link. */
export function follow(url: string): boolean {
  const link = /^clashmate:\/\/timers(?:\/(\d{1,9}))?$/.exec(url);
  if (!link) return false;
  const at = link[1] ? parse<{ tag: string; builder: boolean } | null>(Reminders.place(dataDir, Number(link[1]))) : null;
  if (at && at.tag !== untracked(village)?.tag) selectProfile(at.tag);
  batch(() => {
    if (at) showBuilderBase(at.builder);
    showPage("timers");
  });
  return true;
}

/** Keeps the place each time the app is left: Android closes it later without a word. */
export function keepPlace(above: () => unknown) {
  effect(() => {
    if (lifecycle() !== "background") return;
    untracked(() =>
      Settings.setPlace(
        dataDir,
        JSON.stringify({
          at: Date.now(),
          page: page(),
          tab: tab(),
          builderBase: place.builderBase(),
          above: oneOf(ABOVE, above()) ?? null,
          upgrades: arrangement(),
          timers: timerArrangement(),
        }),
      ),
    );
  });
}

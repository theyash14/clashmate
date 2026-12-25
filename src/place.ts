import { batch, effect, lifecycle, signal, untracked } from "nsh";
import { Reminders, Settings } from "clashmate-nsh-native";
import { arrangement, timerArrangement, TIMER_CHOICES, UPGRADE_CHOICES } from "./arrange";
import { dataDir, parse, selectProfile, village, type Tab } from "./data";

/** How long the app opens where it was left; Android, too, starts an app anew after about half an hour. */
const KEPT = 30 * 60 * 1000;

const PAGES = ["overview", "upgrades", "heroes", "timers", "profiles"] as const;
const TABS: Tab[] = ["defenses", "resources", "army", "traps", "walls"];
/** The pages above those that open again. An import does not: its text is private and is not kept. */
const ABOVE = ["history", "settings", "reminders"] as const;

export type Page = (typeof PAGES)[number];
export type Above = (typeof ABOVE)[number];

/** The page of the navigation bar; the import returns to the first. */
export const page = signal<Page>("overview");
/** The tab of Upgrades. */
export const tab = signal<Tab>("defenses");
/** The village of all pages. */
export const builderBase = signal(false);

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
    page.set(oneOf(PAGES, left.page) ?? "overview");
    tab.set(oneOf(TABS, left.tab) ?? "defenses");
    builderBase.set(left.builderBase === true);
    const upgrades = arranged(left.upgrades, UPGRADE_CHOICES);
    if (upgrades) arrangement.set(upgrades);
    const timers = arranged(left.timers, TIMER_CHOICES);
    if (timers) timerArrangement.set(timers);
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
    if (at) builderBase.set(at.builder);
    page.set("timers");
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
          builderBase: builderBase(),
          above: oneOf(ABOVE, above()) ?? null,
          upgrades: arrangement(),
          timers: timerArrangement(),
        }),
      ),
    );
  });
}

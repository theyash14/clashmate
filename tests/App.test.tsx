// `nsh test` runs this file in a headless runner it builds with the Rust crates,
// so the rows come from the real SQLite database.
import { beforeEach, expect, test } from "nsh/test";
import { Overview } from "clashmate-core";
import { moment } from "../src/data";
import { dir, fresh, now, offline, online, save, openApp } from "./testing";
import catalog from "../ext/clashmate-core/tests/fixtures/catalog.json";

const android = { platform: "android", colorScheme: "dark", network: online } as const;

beforeEach(async () => {
  await fresh();
  await save({
    name: "Vega",
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }, { data: 1000008, lvl: 2 }, { data: 1000010, lvl: 1, cnt: 4 }],
    units: [{ data: 4000000, lvl: 1 }],
  });
});

/** The app starts on Overview, with a made-up village. */
async function upgrades() {
  const app = await openApp(android);
  await app.press("label:Upgrades page");
  return app;
}

test("starts on Overview, and back returns to it from Upgrades", async () => {
  const app = await openApp(android);
  await app.waitFor("Player stats");
  await app.press("label:Upgrades page");
  await app.waitFor("Cannon #1");
  expect(app.shows("Player stats")).toBe(false);
  await app.back();
  expect(app.shows("Player stats")).toBe(true);
});

test("switches tabs", async () => {
  const app = await upgrades();
  expect(app.shows("Cannon #1")).toBe(true);
  await app.press("Walls");
  expect(app.shows("Cannon #1")).toBe(false);
  await app.press("Army");
  expect(app.shows("Barbarian")).toBe(true);
});

test("searches every tab, and back closes the search", async () => {
  const app = await upgrades();
  await app.press("label:Search upgrades");
  await app.type("id:search", "CANNON");
  expect(app.shows("Results")).toBe(true);
  expect(app.shows("Cannon #1")).toBe(true);
  await app.clear("id:search");
  await app.type("id:search", "zzz");
  expect(app.shows("Nothing matches “zzz”.")).toBe(true);
  await app.back();
  expect(app.shows("Upgrades")).toBe(true);
});

test("starts and removes a timer", async () => {
  const app = await upgrades();
  await app.press("label:Search upgrades");
  await app.type("id:search", "Cannon #1");
  await app.press("Cannon #1");
  expect(app.shows("The last level for this hall")).toBe(true);
  expect(app.shows("Next levels")).toBe(false);
  await app.press("Start timer");
  await app.press("start-timer");
  await app.press("Cannon #1");
  expect(app.shows("Start timer")).toBe(false);
  await app.press("Remove timer");
  await app.press("Cannon #1");
  expect(app.shows("Start timer")).toBe(true);
});

test("shows the missing-image icon for artwork that fails", async () => {
  const app = await upgrades();
  await app.failImages("https://assets.clashk.ing/*");
  expect(app.shows("Defenses")).toBe(true);
});

test("a hero without its figure shows its icon, and without both the missing-image icon", async () => {
  await save({ timestamp: now() - 30, buildings: [{ data: 1000001, lvl: 14 }], heroes: [{ data: 28000000, lvl: 2 }, { data: 28000001, lvl: 3 }] });
  const app = await upgrades();
  await app.press("label:Heroes page");
  expect(app.count("id:hero-figure")).toBe(2);
  await app.failImages("https://assets.clashk.ing/*/portrait.webp");
  expect([app.count("id:hero-figure"), app.count("id:hero-icon")]).toEqual([0, 2]);
  await app.failImages("https://assets.clashk.ing/*");
  expect(app.count("id:hero-icon")).toBe(2);
});

test("a cost names its resource, also without the artwork", async () => {
  const app = await upgrades();
  const label = () => app.accessibility()?.children.length && JSON.stringify(app.accessibility());
  expect(label()).toContain("400 Gold, ");
  expect(app.shows("Gold 400")).toBe(false);
  await app.failImages("https://assets.clashk.ing/*");
  expect(app.shows("Gold 400")).toBe(true);
  await app.press("Cannon #1");
  await app.waitFor("Builder time");
  expect(app.shows("Gold")).toBe(true);
  expect(label()).toContain("Cost, 400 Gold");
});

/** The names of the rows, in their order. */
const order = (app: Awaited<ReturnType<typeof upgrades>>, ...names: string[]) =>
  names.map((n) => app.layout(n)?.y ?? -1).every((y, i, all) => y >= 0 && (i === 0 || y > all[i - 1]));

test("sorts, filters, shows the queues and walls, and takes a started timer back", async () => {
  await save({
    timestamp: now() - 30,
    helpers: [{ data: 93000000, lvl: 1 }],
    buildings: [
      { data: 1000001, lvl: 14 },
      { data: 1000007, lvl: 2 },
      { data: 1000008, lvl: 4 },
      { data: 1000008, lvl: 3, timer: 90000 },
      { data: 1000008, lvl: 2 },
      { data: 1000008, lvl: 1 },
      { data: 1000010, lvl: 3, cnt: 1 },
      { data: 1000010, lvl: 1, cnt: 3 },
    ],
    units: [{ data: 4000000, lvl: 2, timer: 7200 }, { data: 4000001, lvl: 1 }],
    heroes: [{ data: 28000001, lvl: 3 }],
  });
  Overview.setBuilders(dir, 5);
  const app = await upgrades();
  // How far the tab is, then what runs, what comes next and what is done.
  expect(app.shows("6 levels left")).toBe(true);
  expect(app.count("label:62%, 6 levels left, 1 day of builder time, Still needed: 1,600 gold")).toBe(1);
  expect(order(app, "Upgrading", "Cannon #2", "Next up", "Cannon #3", "Cannon #4", "At the maximum", "Cannon #1")).toBe(true);
  // More than one level is left: they stand below each other.
  await app.press("Cannon #4");
  await app.waitFor("3 levels to the maximum");
  expect(order(app, "Next levels", "Level 2", "Level 3")).toBe(true);
  await app.back();

  // Nothing changes before Apply.
  await app.press("label:Sort and filter");
  await app.press("label:Name");
  await app.press("label:Upgrading");
  expect(order(app, "Cannon #2", "Cannon #1")).toBe(true);
  await app.press("Apply");
  expect(order(app, "Cannon #1", "Cannon #3", "Cannon #4")).toBe(true);
  expect(app.shows("Cannon #2")).toBe(false);
  // Another order mixes what is done with the rest, so the list has one heading.
  expect([app.shows("Next up"), app.count("label:Defenses, 3")]).toEqual([false, 1]);
  // The heroes follow it, and so do the filters of the timers, which are their own.
  await app.press("label:Heroes page");
  expect(app.shows("Archer Queen")).toBe(true);
  await app.press("label:Sort and filter");
  await app.press("Reset");
  await app.press("label:Available");
  await app.press("Apply");
  expect(app.shows("No heroes match your filters.")).toBe(true);
  await app.press("label:Timers page");
  expect(order(app, "Lab · Barbarian", "Cannon #2")).toBe(true);
  await app.press("label:Sort and filter");
  await app.press("label:In progress");
  await app.press("Apply");
  expect(app.shows("Nothing matches your filters.")).toBe(true);
  await app.press("label:Sort and filter");
  await app.press("Reset");
  await app.press("Apply");
  expect(app.shows("Next to finish")).toBe(true);
  await app.press("label:Upgrades page");
  await app.press("label:Sort and filter");
  await app.press("Reset");
  await app.press("Apply");

  await app.press("Army");
  expect(app.shows("Lab busy · free in 2h")).toBe(true);
  expect(app.shows("Barbarian 2 → 3")).toBe(true);
  expect(order(app, "Troops >> nth=1", "Archer", "Army buildings", "Laboratory")).toBe(true);
  // One part of it, and all of them again.
  await app.press("Buildings");
  expect(app.shows("Archer")).toBe(false);
  expect(app.shows("Lab busy · free in 2h")).toBe(false);
  expect(app.shows("Laboratory")).toBe(true);
  expect(app.shows("Next up")).toBe(true);
  await app.press("All");
  expect(app.shows("Archer")).toBe(true);
  await app.press("Resources");
  expect(order(app, "Next up", "Town Hall", "Helpers", "Builder's Apprentice")).toBe(true);
  await app.press("Walls");
  expect(app.shows("1 of 4 walls maxed")).toBe(true);
  expect(app.shows("25%")).toBe(true);
  expect(order(app, "Level 1", "× 3 to level 2", "Level 3")).toBe(true);

  // The button of a row starts its timer with the time left, and Undo takes it back.
  await app.press("Defenses");
  await app.press("label:Start timer for Cannon #3");
  expect(app.shows("Cannon #3 · 2 → 3. Change the time left if the upgrade began earlier in the game.")).toBe(true);
  expect(app.shows("Builder time")).toBe(false);
  await app.clear("label:Time left, hours");
  await app.type("label:Time left, hours", "1");
  await app.press("start-timer");
  await app.waitFor("Timer started for Cannon #3");
  await app.press("Cannon #3");
  await app.waitFor("Progress");
  expect(app.shows("Finishes")).toBe(true);
  expect(app.shows("Remove timer")).toBe(true);
  await app.back();
  await app.press("Undo");
  await app.waitUntil(() => !app.shows("Timer started for Cannon #3"));
  await app.press("Cannon #3");
  expect(app.shows("Start timer")).toBe(true);
  await app.back();

  // With every builder busy it says so, and still starts.
  for (const name of ["Cannon #3", "Cannon #4"]) {
    await app.press(`label:Start timer for ${name}`);
    await app.press("start-timer");
  }
  await app.press("label:Heroes page");
  await app.press("label:Archer Queen, level 3. 1 level left");
  await app.press("Start timer");
  await app.press("start-timer");
  await app.waitFor("Timer started for Archer Queen");
  await app.press("label:Upgrades page");
  await app.press("Resources");
  await app.press("label:Start timer for Town Hall");
  await app.press("start-timer");
  await app.press("Army");
  await app.press("label:Start timer for Laboratory");
  expect(app.shows("All 5 builders are busy in ClashMate. If one finished in the game, import new data first. You can still start this timer.")).toBe(true);
  await app.press("text:Import player data");
  await app.waitFor("Paste from clipboard");
});

test("the details say why an upgrade cannot start", async () => {
  await save({
    timestamp: now() - 30,
    helpers: [{ data: 93000000, lvl: 1 }],
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000007, lvl: 2 }],
    units: [{ data: 4000000, lvl: 2 }],
    equipment: [{ data: 90000001, lvl: 2 }],
  });
  const app = await upgrades();
  await app.press("Army");
  await app.press("Barbarian");
  await app.waitFor("Lab time");
  expect(app.count("Needs Laboratory level 3")).toBeGreaterThan(0);
  expect(app.shows("Start timer")).toBe(false);
  await app.back();
  await app.press("Resources");
  await app.press("Builder's Apprentice");
  await app.waitUntil(() => app.count("Level 1") > 0);
  expect(app.shows("Cost")).toBe(false);
  await app.back();
  await app.press("label:Heroes page");
  await app.press("text:Frozen Arrow");
  await app.waitFor("Max for Town Hall 14");
  expect(app.shows("Start timer")).toBe(false);
});

test("scrolling reuses the rows: the work stays the same however far it goes", async () => {
  // 80 more buildings like the Cannon.
  const cannon = catalog.items.find((i) => i.name === "Cannon")!;
  const more = Array.from({ length: 80 }, (_, n) => ({ ...cannon, dataId: 1500000 + n, catalogId: `made-up:${n}`, name: `Tower ${n}` }));
  await fresh({ ...catalog, items: [...catalog.items, ...more] });
  await save({ timestamp: now() - 30, buildings: [{ data: 1000001, lvl: 14 }, ...more.map((i, n) => ({ data: i.dataId, lvl: 1 + (n % 3) }))] });
  const app = await openApp({ ...android, network: offline, clock: { time: Date.now() } });
  await app.press("label:Upgrades page");
  /** The changes to native views that scrolling by about 14 rows takes. */
  const work = async () => {
    const before = app.workCounts();
    await app.scroll("id:upgrades", 1500);
    const after = app.workCounts();
    return after.mountItems - before.mountItems;
  };
  await work();
  // About 200 each, but a row can fall into the one or the other. Rows that are made anew take several times as much.
  expect((await work()) + (await work())).toBeLessThan(500);
});

test("the next levels say how many more there are than they show", async () => {
  const cannon = catalog.items.find((i) => i.name === "Cannon")!;
  const levels = Array.from({ length: 10 }, (_, n) => ({ ...cannon.levels[0]!, level: n + 1 }));
  await fresh({ ...catalog, items: [...catalog.items, { ...cannon, dataId: 1500000, catalogId: "made-up:tower", name: "Tower", levels }] });
  await save({ timestamp: now() - 30, buildings: [{ data: 1000001, lvl: 14 }, { data: 1500000, lvl: 1 }, { data: 1500000, lvl: 5 }] });
  const app = await upgrades();
  await app.press("Tower #2");
  await app.waitFor("Level 6");
  expect(app.shows("And 4 more, up to level 10")).toBe(true);
  await app.back();
  await app.press("Tower #1");
  await app.waitFor("Level 10");
  expect(app.count("text:And 0 more, up to level 10")).toBe(0);
});

test("what the game data lacks is counted in its own village only", async () => {
  await save({
    timestamp: now() - 30,
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }, { data: 1000999, lvl: 1 }],
    buildings2: [{ data: 1000034, lvl: 9 }, { data: 1000040, lvl: 1 }, { data: 1000998, lvl: 1 }, { data: 1000997, lvl: 1 }],
  });
  const app = await upgrades();
  await app.waitFor("Home Village: 1 item isn’t in the game data, so this page leaves it out.");
  await app.press("Builder Base");
  await app.waitFor("Builder Base: 2 items aren’t in the game data, so this page leaves them out.");
});

test("the Gold Pass lowers what the next upgrades cost, for one player", async () => {
  const app = await openApp(android);
  await app.press("label:Settings");
  await app.waitFor("No boosts");
  await app.press("Gold Pass");
  await app.press("label:Builder Boost, 20%");
  await app.back();
  // The first of the next month, at 8:00 UTC.
  const season = new Date(Date.now() - 8 * 3_600_000);
  const end = Date.UTC(season.getUTCFullYear(), season.getUTCMonth() + 1, 1, 8) / 1000;
  expect(app.shows(`Builders 20%, research 0%, until ${moment(end).day}`)).toBe(true);
  await app.back();
  await app.press("label:Upgrades page");
  await app.waitFor("Builder Boost: next upgrades 20% off");
  // The Laboratory has a boost of its own.
  await app.press("Army");
  expect(app.shows("Builder Boost: next upgrades 20% off")).toBe(false);
  await app.press("label:Overview page");
  await app.press("label:Settings");
  await app.press("Gold Pass");
  await app.press("label:Research Boost, 10%");
  await app.back();
  await app.back();
  await app.press("label:Upgrades page");
  await app.waitFor("Research Boost: next upgrades 10% off");
  await app.press("Research Boost: next upgrades 10% off");
  await app.press("label:Research Boost, Off");
  await app.back();
  expect(app.shows("Research Boost: next upgrades 10% off")).toBe(false);
});

test("one tap on a tab ends a search while the keyboard is up", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }, { data: 1000010, lvl: 1, cnt: 5 }] });
  const app = await openApp({ platform: "android", network: online, keyboardHeight: 300 });
  await app.press("label:Upgrades page");
  await app.press("label:Search upgrades");
  await app.type("id:search", "cannon");
  await app.press("text:Walls");
  expect(app.shows("id:search")).toBe(false);
  expect(app.texts().some((t) => t.endsWith("walls maxed"))).toBe(true);
});

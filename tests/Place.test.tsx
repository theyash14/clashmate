// Opening the app again where it was left, as after Android closed it in the background.
import { beforeEach, expect, test } from "nsh/test";
import { Overview, Profiles, Settings } from "clashmate-core";
import { dir, fresh, now, online, save, openApp } from "./testing";

const start = () => openApp({ platform: "android", network: online, width: 412, height: 900 });
const selected = (app: Awaited<ReturnType<typeof start>>, page: string) => app.accessibility(`label:${page} page`)?.selected === true;

beforeEach(async () => {
  await fresh();
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }], buildings2: [{ data: 1000034, lvl: 9 }] });
});

test("a made-up village opens on the Overview", async () => {
  const app = await start();
  await app.waitFor("Player stats");
  expect(Settings.place(dir)).toBe("");
});

test("opens on the page, tab and filters it was left with", async () => {
  const before = await start();
  await before.press("label:Upgrades page");
  await before.press("Walls");
  await before.press("label:Sort and filter");
  await before.press("Name");
  await before.press("Apply");
  await before.setLifecycle("background");
  const left = JSON.parse(Settings.place(dir));
  expect([left.page, left.tab, left.above, left.upgrades.sort]).toEqual(["upgrades", "walls", null, "name"]);
  // Nothing about the player.
  expect(Settings.place(dir).includes("P0Y8")).toBe(false);
  // The next app of a test is a new engine, like the app after Android closed it.
  const after = await start();
  await after.waitFor("Upgrades");
  expect(selected(after, "Upgrades")).toBe(true);
});

test("opens Settings above its page, and goes back to it", async () => {
  const before = await start();
  await before.press("label:Overview page");
  await before.press("label:Settings");
  await before.waitFor("Appearance");
  await before.setLifecycle("background");
  const after = await start();
  await after.waitFor("Appearance");
  await after.press("label:Back");
  await after.waitFor("Player stats");
});

test("starts on the Overview after half an hour, or when what was kept makes no sense", async () => {
  const kept = { page: "timers", tab: "walls", builderBase: false, above: null };
  for (const place of [JSON.stringify({ ...kept, at: Date.now() - 31 * 60_000 }), JSON.stringify({ ...kept, page: "planner", at: Date.now() }), JSON.stringify({ ...kept, page: "profiles", at: Date.now() }), "{", "null", "7"]) {
    Settings.setPlace(dir, place);
    const app = await start();
    await app.waitFor("Player stats");
    expect(selected(app, "Overview")).toBe(true);
  }
  Settings.setPlace(dir, JSON.stringify({ ...kept, at: Date.now() - 29 * 60_000 }));
  const app = await start();
  await app.waitFor("No timers running");
});

test("a reminder's link closes the sheet of an upgrade, also one of another profile", async () => {
  const other = { buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 2, timer: 90000 }], heroes: [{ data: 28000001, lvl: 1 }] };
  await save({ tag: "#2PP", ...other });
  const timer = JSON.parse(Overview.get(dir, false)).timers[0].id;
  Profiles.select(dir, "#P0Y8");
  await save({ timestamp: now() - 30, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }], heroes: [{ data: 28000001, lvl: 3 }] });
  const app = await start();
  await app.press("label:Heroes page");
  await app.press("Archer Queen");
  expect(app.shows("text:3 → 4")).toBe(true);
  await app.openWithUrl(`clashmate://timers/${timer}`);
  await app.waitFor("Next to finish");
  await app.press("label:Heroes page");
  await app.waitFor("3 levels left");
  expect(app.shows("text:3 → 4")).toBe(false);
});

test("a reminder's link closes the list of upgrades to time when it shows another profile", async () => {
  await save({ tag: "#2PP", buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 2, timer: 90000 }] });
  const timer = JSON.parse(Overview.get(dir, false)).timers[0].id;
  Profiles.select(dir, "#P0Y8");
  const app = await start();
  await app.press("label:Timers page");
  await app.press("Start a timer");
  expect(app.shows("Which upgrade is running in the game?")).toBe(true);
  await app.openWithUrl(`clashmate://timers/${timer}`);
  await app.waitFor("Next to finish");
  expect(app.shows("Which upgrade is running in the game?")).toBe(false);
});

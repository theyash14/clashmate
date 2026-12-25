// Opening the app again where it was left, as after Android closed it in the background.
import { beforeEach, expect, open, test } from "nsh/test";
import { Settings } from "clashmate-core";
import { dir, fresh, online, save } from "./testing";

const start = () => open("../App.tsx", { platform: "android", network: online, width: 412, height: 900 });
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

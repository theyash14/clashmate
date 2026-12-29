// What the app gives the home screen widget, and the widget's paste button. How the widget looks is Android's: docs/widget.md.
import { beforeEach, expect, open, test } from "nsh/test";
import { Profiles } from "clashmate-core";
import { dir, empty, fresh, now, offline, save } from "./testing";

const TOKEN = "0123456789abcdef0123456789abcdef";
const PASTE = `clashmate://paste/${TOKEN}`;
const VILLAGE = { buildings: [{ data: 1000001, lvl: 14 }, { data: 1000015, lvl: 1, cnt: 5 }, { data: 1000008, lvl: 3, timer: 90000 }] };
/** A newer copy of it, as it lies on the clipboard. */
const copied = () => JSON.stringify({ tag: "#P0Y8", timestamp: now() - 10, ...VILLAGE });

const start = (widget: Record<string, {} | ((...args: any[]) => unknown)> = {}, options = {}) =>
  open("../App.tsx", { platform: "android", network: offline, clipboard: copied(), modules: { "nsh-widget": widget }, ...options });

beforeEach(() => fresh());

test("the widget gets the builders and timers, and nothing once the profile is deleted", async () => {
  await save(VILLAGE);
  const plans: string[] = [];
  const app = await start({ "Widget.update": (plan: string) => void plans.push(plan) });
  await app.waitUntil(() => plans.length > 0);
  const plan = JSON.parse(plans.at(-1)!);
  expect(plan.builders.total).toBe(5);
  expect(plan.builders.busy.map((b: { count: number }) => b.count)).toEqual([1]);
  expect(plan.timers.map((t: { title: string; from: number; to: number }) => [t.title, t.from, t.to])).toEqual([["Cannon", 3, 4]]);
  // Who plays is none of its business.
  expect(plans.join().includes("P0Y8")).toBe(false);
  await app.press("label:Settings");
  await app.press("Delete all data");
  await app.press("Delete everything");
  await app.waitUntil(() => plans.at(-1) === "null");
  expect(JSON.parse(Profiles.list(dir))).toEqual([]);
});

test("without a timer the widget gets the shortest upgrades", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] });
  const plans: string[] = [];
  const app = await start({ "Widget.update": (plan: string) => void plans.push(plan) });
  await app.waitUntil(() => plans.length > 0);
  const plan = JSON.parse(plans.at(-1)!);
  expect(plan.timers).toEqual([]);
  const next: { title: string; from: number; to: number; seconds: number }[] = plan.next;
  expect(next.some((u) => u.title === "Cannon" && u.from === 3 && u.to === 4)).toBe(true);
  expect(next.map((u) => u.seconds)).toEqual(next.map((u) => u.seconds).sort((a, b) => a - b));
});

test("the app downloads the widget's pictures, each once", async () => {
  await save(VILLAGE);
  const asked: string[] = [];
  const kept: string[] = [];
  const answer = (request: { url: string }) => {
    asked.push(request.url);
    return request.url.endsWith("gone.webp") ? { status: 404 } : { status: 200, body: "a picture" };
  };
  const app = await start(
    { "Widget.missingArt": '["gone.webp","cannon.webp"]', "Widget.saveArt": (path: string) => (kept.push(path), true) },
    { network: { ...offline, "https://assets.clashk.ing/gone.webp": answer, "https://assets.clashk.ing/cannon.webp": answer } },
  );
  await app.waitUntil(() => kept.length > 0);
  expect(asked.filter((url) => url.endsWith("gone.webp")).length).toBe(1);
  expect(kept[0]).toBe("cannon.webp");
});

test("the paste button opens the review, and saves nothing by itself", async () => {
  await save(VILLAGE);
  const app = await start({ "Widget.takePaste": true });
  await app.waitFor("Player stats");
  await app.openWithUrl(PASTE);
  await app.waitFor("Finished");
  expect(JSON.parse(Profiles.list(dir))[0].exportedAt < now() - 30).toBe(true);
  await app.press("Import to #P0Y8");
  await app.waitFor("Import complete");
  // Again right after it: a new review, not the old end.
  await app.openWithUrl(PASTE);
  await app.waitFor("You already imported this copy for #P0Y8.");
  await app.press("label:Back");
  await app.waitFor("Player stats");
});

test("a link without the widget's token opens the page but leaves the clipboard alone", async () => {
  await save(VILLAGE);
  const app = await start({ "Widget.takePaste": false });
  await app.openWithUrl(PASTE);
  await app.waitFor("Import player data");
  expect(app.shows("Paste from clipboard")).toBe(true);
  expect(app.shows("Finished")).toBe(false);
  await app.press("label:Back");
  await app.waitFor("Player stats");
  for (const url of ["clashmate://paste", "clashmate://paste/short", `${PASTE}0`]) await app.openWithUrl(url);
  expect(app.shows("Player stats")).toBe(true);
});

test("what is under review stays, and so does a page without the token", async () => {
  await save(VILLAGE);
  const app = await start({ "Widget.takePaste": true });
  await app.openWithUrl(PASTE);
  await app.waitFor("Finished");
  await app.openWithUrl(PASTE);
  expect(app.shows("Finished")).toBe(true);
  await app.press("label:Back");
  // One page, not two.
  await app.waitFor("Player stats");
});

test("a tap on a timer leaves a saved import, but not a review", async () => {
  await save(VILLAGE);
  const app = await start({ "Widget.takePaste": true });
  await app.openWithUrl(PASTE);
  await app.waitFor("Finished");
  await app.openWithUrl("clashmate://timers");
  expect(app.shows("Finished")).toBe(true);
  await app.press("Import to #P0Y8");
  await app.waitFor("Import complete");
  await app.openWithUrl("clashmate://timers");
  await app.waitUntil(() => !app.shows("Import complete") && app.shows("Next to finish"));
});

test("the paste button can start the app, and waits until the clipboard may be read", async () => {
  await save(VILLAGE);
  const app = await start({ "Widget.takePaste": true }, { urlScheme: PASTE });
  await app.waitFor("Finished");
  await app.press("label:Back");
  await app.waitFor("Player stats");
  await app.setLifecycle("inactive");
  await app.openWithUrl(PASTE);
  await app.waitFor("Paste from clipboard");
  expect(app.shows("Finished")).toBe(false);
  await app.setLifecycle("active");
  await app.waitFor("Finished");
});

test("without a profile the paste button adds the first one", async () => {
  empty();
  const app = await start({ "Widget.takePaste": true }, { urlScheme: PASTE });
  await app.waitFor("label:New profile");
  await app.press("Add profile");
  await app.waitFor("Get notified");
  await app.press("Not now");
  await app.waitFor("Player stats");
});

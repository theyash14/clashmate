// Downloading the game data, always from a stand-in of the backend.
import { beforeEach, expect, test } from "nsh/test";
import { artUrl, figureUrl } from "../src/data";
import { CATALOG, empty, fresh, online, save, openApp } from "./testing";
import catalog from "../ext/clashmate-core/tests/fixtures/catalog.json";

const android = { platform: "android", colorScheme: "dark" } as const;

const village = { buildings: [{ data: 1000001, lvl: 14 }] };

beforeEach(empty);

// It comes first: the others leave the game data in the database of this file.
test("downloads the game data once", async () => {
  await save(village);
  const asked: (string | null)[] = [];
  const app = await openApp({
    ...android,
    network: {
      [CATALOG]: (request) => {
        asked.push(new Headers(request.headers).get("if-none-match"));
        return online[CATALOG];
      },
    },
  });
  await app.press("label:Settings");
  await app.press("Import player data");
  await app.waitUntil(() => asked.length === 1);
  await app.back();
  await app.back();
  await app.press("label:Upgrades page");
  await app.press("Resources");
  await app.waitFor("Town Hall");
  expect(asked).toEqual([null]);
});

test("asks again after a day with the ETag, and keeps the game data", async () => {
  await fresh();
  await save(village);
  const app = await openApp({
    ...android,
    clock: { time: Date.now() + 2 * 86_400_000 },
    network: { [CATALOG]: { status: 304 } },
  });
  await app.press("label:Settings");
  await app.press("Import player data");
  await app.waitUntil(() => app.requests().some((r) => r.url === CATALOG));
  const asked = app.requests().filter((r) => r.url === CATALOG);
  expect(asked.map((r) => new Headers(r.headers).get("if-none-match"))).toEqual(['"one"']);
});

test("a failed game data download offers Retry in the settings", async () => {
  await fresh();
  await save(village);
  let up = false;
  const app = await openApp({
    ...android,
    // More than a day after the last check, so that it asks.
    clock: { time: Date.now() + 4 * 86_400_000 },
    network: { [CATALOG]: () => (up ? { status: 304 } : { error: "offline" }) },
  });
  await app.press("label:Settings");
  await app.waitFor("Retry");
  up = true;
  await app.press("Retry");
  await app.waitUntil(() => !app.shows("Retry") && !app.shows("Checking…"));
});

/** Settings, with the game data checked just now and `answer` for the next check. */
async function settings(answer: () => object) {
  await fresh();
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] });
  const app = await openApp({ ...android, network: { [CATALOG]: answer } });
  const asked = () => app.requests().filter((r) => r.url === CATALOG).map((r) => new Headers(r.headers).get("if-none-match"));
  await app.press("label:Settings");
  await app.waitFor("Updated daily");
  expect(asked()).toEqual([]);
  return { app, asked };
}

test("a tap on Game data gets the new game data, and the pages show it", async () => {
  const items = catalog.items.map((i) => (i.name === "Cannon" ? { ...i, name: "Big Cannon" } : i));
  const { app, asked } = await settings(() => ({ status: 200, headers: { etag: '"two"' }, body: { version: "beefcafe00", items } }));
  await app.press("Game data");
  await app.waitFor("label:Game data, Updated just now");
  expect(asked()).toEqual(['"one"']);
  await app.back();
  await app.press("label:Upgrades page");
  await app.waitFor("Big Cannon");
});

test("a tap on Game data that finds nothing new says so", async () => {
  const { app, asked } = await settings(() => ({ status: 304 }));
  await app.press("Game data");
  await app.waitFor("Up to date");
  expect(asked()).toEqual(['"one"']);
});

test("a check that fails keeps the game data and can be tried again", async () => {
  let up = false;
  const { app } = await settings(() => (up ? { status: 304 } : { error: "offline" }));
  await app.press("Game data");
  await app.waitFor("label:Game data, Retry, Couldn’t check for updates");
  await app.back();
  await app.press("label:Upgrades page");
  await app.waitFor("Cannon");
  await app.press("label:Overview page");
  await app.press("label:Settings");
  up = true;
  await app.press("Retry");
  await app.waitFor("Up to date");
});

test("more taps during a check ask nothing more", async () => {
  const { app, asked } = await settings(() => ({ status: 304, delay: 300 }));
  await app.press("Game data");
  await app.waitFor("label:Game data, Checking…");
  await app.press("Game data");
  await app.press("Game data");
  await app.waitFor("Up to date");
  expect(asked()).toEqual(['"one"']);
});

test("the pictures that the picture server lacks come with the app", () => {
  expect(artUrl("heroes/archer_queen/icon.webp")).toBe("https://assets.clashk.ing/heroes/archer_queen/icon.webp");
  expect(figureUrl("heroes/archer_queen/icon.webp")).toBe("https://assets.clashk.ing/heroes/archer_queen/portrait.webp");
  expect(figureUrl("troops/giant/icon.webp")).toBe("https://assets.clashk.ing/troops/giant/portrait.webp");
  expect(figureUrl("pets/unicorn/icon.webp")).toBe("https://assets.clashk.ing/pets/unicorn/portrait.webp");
  expect(figureUrl("heroes/battle_machine/portrait.webp")).toBe("https://assets.clashk.ing/heroes/battle_machine/portrait.webp");
  for (const path of ["equipment/blizzard_axe.webp", "buildings/home-village/blacksmith/level_11.webp", "troops/electro_titan/portrait.webp", "troops/healer/portrait.webp", "pets/phoenix/portrait.webp"]) {
    expect(artUrl(path).startsWith("asset:/")).toBe(true);
  }
});

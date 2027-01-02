// The official player data, always from a stand-in of the backend and about a made-up player.
import { beforeEach, expect, test } from "nsh/test";
import { Official, PlayerData } from "clashmate-core";
import { dir, fresh, now, offline, online as game, save, openApp } from "./testing";

const PLAYER = "https://clashmate.theyash.xyz/v1/players/%23P0Y8";
const android = { platform: "android", colorScheme: "dark" } as const;

const hero = (level: number) => ({
  catalogId: "home:hero:archer_queen", dataId: 28000001, name: "Archer Queen", type: "hero", village: "home", level, maxLevel: 95, active: null,
});
const player = (changes: object = {}) => ({
  tag: "#P0Y8", name: "Vega", experienceLevel: 100, townHallLevel: 14, townHallWeaponLevel: null, builderHallLevel: 9,
  trophies: 412, bestTrophies: 5214, builderBaseTrophies: 2100, bestBuilderBaseTrophies: null, warStars: 1248, attackWins: 3,
  defenseWins: 1, warOptedIn: true, clanCapitalContributions: 2400000,
  clan: { tag: "#2PP", name: "Night Owls", level: 12, badgeUrl: null },
  league: { id: null, name: "Titan League 25", iconUrl: null }, builderBaseLeague: null,
  troops: [], heroes: [hero(4)], spells: [], pets: [], equipment: [], ...changes,
});
const refused = (status: number, code: string) => ({ status, body: { error: { code, message: "Refused.", requestId: "req_123" } } });

beforeEach(async () => {
  await fresh();
  await save({ timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }], heroes: [{ data: 28000001, lvl: 3 }] });
});

const asked = (app: Awaited<ReturnType<typeof openApp>>) => app.requests().filter((r) => r.url === PLAYER).length;

test("a first refresh that fails says why, and Retry gets the stats", async () => {
  let answer: object = refused(503, "COC_API_MAINTENANCE");
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: () => answer } });
  await app.waitFor("Couldn’t refresh official stats");
  expect(app.shows("Clash of Clans is in maintenance. Try again later.")).toBe(true);
  expect(app.shows("No builders busy")).toBe(true);
  // An answer about someone else, and one that is not whole, are not taken.
  answer = { status: 200, body: player({ tag: "#2PP" }) };
  await app.press("Retry");
  await app.waitFor("The official stats could not be loaded.");
  answer = { status: 200, body: player({ trophies: null }) };
  await app.press("Retry");
  await app.waitUntil(() => asked(app) === 3 && app.shows("Retry"));
  expect(app.shows("The official stats could not be loaded.")).toBe(true);
  answer = { status: 200, body: player() };
  await app.press("Retry");
  await app.waitFor("Night Owls");
  for (const text of ["412 trophies", "label:Titan League 25, 412 trophies", "5,214", "1,248", "2.4M", "Opted in to clan war", "Vega"]) {
    expect(app.shows(text)).toBe(true);
  }
  expect(asked(app)).toBe(4);
});

test("Refresh asks again while the stats stay, and says when it can’t", async () => {
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player()))).toBe("new");
  let answer: object = { status: 200, body: player() };
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: () => answer } });
  await app.waitUntil(() => asked(app) === 1 && app.shows("Refresh"));
  answer = { status: 200, body: player({ trophies: 433 }), delay: 400 };
  await app.press("Refresh");
  await app.waitFor("Refreshing");
  // It can't be asked twice at a time.
  expect(app.shows("text:Refresh")).toBe(false);
  expect(app.shows("Night Owls")).toBe(true);
  await app.waitFor("433 trophies");
  expect(asked(app)).toBe(2);
  answer = { error: "offline" };
  await app.press("Refresh");
  await app.waitFor("Couldn’t refresh official stats");
  expect(app.shows("433 trophies")).toBe(true);
  expect(app.texts().some((t) => t.startsWith("Updated "))).toBe(true);
});

test("shows the official level, and what the export says", async () => {
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: { status: 200, body: player() } } });
  await app.press("label:Heroes page");
  await app.press("Archer Queen");
  await app.waitFor("Official level. Your last import says 3.");
});

test("offline, everything saved stays and Retry is offered once", async () => {
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player()))).toBe("new");
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: { error: "offline" } } });
  await app.waitFor("Couldn’t refresh official stats");
  expect(app.shows("Night Owls")).toBe(true);
  expect(app.shows("Vega")).toBe(true);
  await app.press("label:Heroes page");
  await app.press("label:Overview page");
  expect(asked(app)).toBe(1);
});

test("shows placeholders while the first stats load, and asks once at a time", async () => {
  await save({ tag: "#2PP", buildings: [{ data: 1000001, lvl: 14 }] });
  const other = "https://clashmate.theyash.xyz/v1/players/%232PP";
  const app = await openApp({
    ...android,
    network: { ...game, [other]: { status: 200, body: player({ tag: "#2PP", name: "Mira", clan: null }), delay: 400 } },
  });
  await app.waitFor("label:Loading official stats");
  expect(app.shows("Refresh")).toBe(false);
  await app.waitFor("Mira");
  // Without a clan there is no clan war.
  expect(app.texts().some((t) => t.includes("clan war"))).toBe(false);
  expect(app.shows("label:Loading official stats")).toBe(false);
  expect(app.requests().filter((r) => r.url === other).length).toBe(1);
});

test("pulling the Overview down asks for the stats again", async () => {
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player()))).toBe("new");
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: { status: 200, body: player() } } });
  await app.waitUntil(() => asked(app) === 1 && app.shows("Refresh"));
  await app.drag("id:overview", { x: 0, y: 40 });
  expect(asked(app)).toBe(1);
  await app.drag("id:overview", { x: 0, y: 400 });
  await app.waitUntil(() => asked(app) === 2 && app.shows("Refresh"));
});

test("the mark of a pull goes with its profile", async () => {
  await save({ tag: "#2PP", timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }] });
  let delay = 0;
  const network = { ...game, [PLAYER]: { error: "offline" }, [PLAYER.replace("%23P0Y8", "%232PP")]: () => ({ status: 200, body: player({ tag: "#2PP" }), delay }) };
  const app = await openApp({ ...android, network });
  await app.waitFor("Night Owls");
  expect(app.count("id:pulled")).toBe(0);
  delay = 20_000;
  await app.drag("id:overview", { x: 0, y: 400 });
  expect(app.count("id:pulled")).toBe(1);
  await app.press("label:Profiles, Vega");
  await app.press("label:#P0Y8, #P0Y8. Updated 1 hour ago");
  await app.waitUntil(() => app.shows("label:Profiles, #P0Y8") && !app.count("id:pulled"), { timeout: 5000 });
});

test("the profile has the icon of its league, and none before the official data", async () => {
  const icon = () => JSON.parse(PlayerData.village(dir)).leagueIcon;
  expect(icon()).toBe(null);
  const iconUrl = "https://api-assets.clashofclans.com/leaguetiers/titan.png";
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player({ league: { id: 1, name: "Titan League 25", iconUrl } })))).toBe("new");
  expect(icon()).toBe(iconUrl);
  // Where the icon does not load, the page still opens as before.
  const app = await openApp({ ...android, network: offline });
  await app.failImages("https://api-assets.clashofclans.com/*");
  expect(app.shows("Vega")).toBe(true);
});

test("the league stands beside its troop, else beside its own icon, else alone", async () => {
  const iconUrl = "https://api-assets.clashofclans.com/leaguetiers/legend.png";
  const troop = "https://assets.clashk.ing/troops/pekka/portrait.webp";
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player({ league: { id: 1, name: "P.E.K.K.A League 22", iconUrl } })))).toBe("new");
  const app = await openApp({ ...android, network: offline });
  const shown = () => [app.count("id:league-troop"), app.count("id:league-icon")];
  expect(shown()).toEqual([1, 0]);
  await app.failImages(troop);
  expect(shown()).toEqual([0, 1]);
  await app.failImages(iconUrl);
  expect(shown()).toEqual([0, 0]);
  expect(app.shows("label:P.E.K.K.A League 22, 412 trophies")).toBe(true);
});

test("the clan has its badge, and only its name where that does not load", async () => {
  const badgeUrl = "https://api-assets.clashofclans.com/badges/200/made-up.png";
  expect(await Official.save(dir, "#P0Y8", JSON.stringify(player({ clan: { tag: "#2PP", name: "Night Owls", level: 12, badgeUrl } })))).toBe("new");
  const app = await openApp({ ...android, network: offline });
  expect(app.count("id:clan-badge")).toBe(1);
  await app.failImages(badgeUrl);
  expect(app.count("id:clan-badge")).toBe(0);
  expect(app.shows("Night Owls")).toBe(true);
});

/** An answer about the player that comes only once the test lets it. */
function later() {
  let answer = () => {};
  const held = new Promise<{ status: number; body: object }>((resolve) => (answer = () => resolve({ status: 200, body: player() })));
  return { held, answer: () => answer() };
}

test("an upgrade that fresh data says is done no longer asks for its time", async () => {
  const { held, answer } = later();
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: () => held } });
  await app.press("label:Heroes page");
  await app.press("Archer Queen");
  await app.press("Start timer");
  expect(app.shows("id:start-timer")).toBe(true);
  answer();
  // Level 4 is the most that this hall allows.
  await app.waitFor("Official level. Your last import says 3.");
  expect(app.shows("id:start-timer")).toBe(false);
});

test("a timer that can’t start any more says so", async () => {
  const { held, answer } = later();
  const app = await openApp({ ...android, network: { ...game, [PLAYER]: () => held } });
  await app.press("label:Timers page");
  await app.press("Start a timer");
  await app.press("Archer Queen");
  answer();
  await app.waitUntil(() => JSON.parse(PlayerData.village(dir)).name === "Vega");
  await app.press("start-timer");
  await app.waitFor("Archer Queen can’t have a timer now");
  expect(app.shows("No timers running")).toBe(true);
});

test("a profile that is deleted and imported again gets its stats again", async () => {
  const copy = { tag: "#P0Y8", timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }] };
  await fresh();
  await save(copy);
  const app = await openApp({ ...android, clipboard: JSON.stringify(copy), network: { ...game, [PLAYER]: { status: 200, body: player() } } });
  await app.waitFor("Night Owls");
  await app.press("label:Profiles, Vega");
  await app.press("label:Options for Vega");
  await app.press("Delete profile");
  await app.press("confirm-delete");
  await app.press("Get started");
  await app.press("Paste from clipboard");
  await app.press("Add profile");
  await app.press("Not now");
  await app.waitFor("Night Owls");
  expect(asked(app)).toBe(2);
});

test("offline, a change of profile does not repeat what was said", async () => {
  await save({ tag: "#2PP", timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }] });
  const app = await openApp({ ...android, network: offline, clock: { time: Date.now() } });
  const said = async () => {
    await app.clock!.runFor(1000);
    const shown = app.shows("Couldn’t refresh official stats");
    await app.clock!.runFor(10_000);
    return shown;
  };
  const show = async (from: string, to: string) => {
    await app.press(`label:Profiles, ${from}`);
    await app.press(`label:${to}, ${to}. Updated 1 hour ago`);
    return said();
  };
  // Once for each profile, as each was asked for once.
  expect(await said()).toBe(true);
  expect(await show("#2PP", "#P0Y8")).toBe(true);
  expect(await show("#P0Y8", "#2PP")).toBe(false);
  expect(await show("#2PP", "#P0Y8")).toBe(false);
});

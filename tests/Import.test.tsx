// The player's import and what the pages show of it. The network is always a stand-in and the exports are made up.
import { beforeEach, expect, open, test } from "nsh/test";
import { Profiles, Reminders, Settings } from "clashmate-core";
import { dir, fresh, now, offline, online, save } from "./testing";

const android = { platform: "android", colorScheme: "dark" } as const;

/** A phone that shows the app's notifications. */
const notified = { nsh: { "Notifications.requestPermission": () => "granted" }, "nsh-alarms": { "Alarms.notificationsEnabled": true } };

/** A profile that is there already: without one the app shows the first run. */
const OTHER = { tag: "#28PYLQGRJ", buildings: [{ data: 1000001, lvl: 13 }] };

beforeEach(() => fresh());

test("counts the builders of an import with huts, and asks nothing", async () => {
  await save({ tag: "#P0Y8", buildings: [{ data: 1000001, lvl: 14 }, { data: 1000015, lvl: 1, cnt: 4 }] });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("All 4 builders free");
  expect(app.shows("Set total")).toBe(false);
  // It is a line to read, not a button.
  await expect(app.press("All 4 builders free")).rejects.toThrow();
  expect(app.shows("How many Home Village builders?")).toBe(false);
});

test("a single builder is free or busy, not all of them", async () => {
  await save({ tag: "#P0Y8", buildings: [{ data: 1000001, lvl: 14 }, { data: 1000015, lvl: 1 }] });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("Your builder is free");
  await save({ tag: "#P0Y8", timestamp: now() + 1, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000015, lvl: 1 }, { data: 1000008, lvl: 3, timer: 7200 }] });
  const again = await open("../App.tsx", { ...android, network: offline });
  await again.waitFor("Your builder is busy");
});

test("each tab of Upgrades says what its levels still cost, without what runs", async () => {
  await save({
    tag: "#P0Y8",
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 7200 }, { data: 1000008, lvl: 2 }, { data: 1000010, lvl: 1, cnt: 20 }],
  });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.press("Upgrades");
  // Level 3 and 4 of the second cannon; the first one is on its way to 4.
  await app.waitFor("Still needed");
  expect(JSON.stringify(app.accessibility())).toContain("Still needed: 700 gold");
  await app.press("Walls");
  await app.waitFor("5,000");
  expect(JSON.stringify(app.accessibility())).toContain("Still needed: 5,000 gold");
});

test("reviews, saves and shows an import with its hall, locks and timers", async () => {
  await save(OTHER);
  const text = JSON.stringify({
    tag: "#P0Y8",
    timestamp: now() - 3600,
    buildings: [
      { data: 1000001, lvl: 14 },
      { data: 1000008, lvl: 3, timer: 90000 },
      { data: 1000008, lvl: 2 },
      { data: 1000007, lvl: 2 },
      { data: 1000999, lvl: 1 },
    ],
    units: [{ data: 4000000, lvl: 2 }],
    buildings2: [{ data: 1000034, lvl: 9 }, { data: 1000040, lvl: 1 }],
  });
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: text });
  await app.press("label:Settings");
  await app.press("Import player data");
  await app.press("Paste from clipboard");
  await app.waitFor("Copied 1 hour ago");
  expect([app.count("label:New profile"), app.count("label:1 upgrade running")]).toEqual([1, 1]);
  expect(app.shows("1 item isn’t in the game data. It’s saved, but not shown.")).toBe(true);
  await app.press("Add profile");
  await app.waitFor("Import complete");
  // Nothing to compare with: the hall and the progress.
  expect([app.shows("Town Hall 14"), app.shows("All levels"), app.shows("Also finished")]).toEqual([true, true, false]);
  expect(app.shows("1 builder busy")).toBe(true);
  await app.press("Go to overview");
  // The overview of the import, then its defenses.
  await app.waitFor("Town Hall 14");
  expect(app.shows("1 builder busy")).toBe(true);
  // The card right below has the time already.
  expect(app.layout("1 builder busy")!.y < app.layout("Next to finish")!.y).toBe(true);
  expect(app.texts().some((t) => t.startsWith("Next free in"))).toBe(false);
  expect(app.texts().some((t) => t.startsWith("Level 3 → 4 · "))).toBe(true);
  expect(app.shows("Town Hall 14")).toBe(true);
  expect(app.shows("You’re offline.")).toBe(true);
  await app.press("Set total");
  await app.press("label:6 builders");
  await app.waitFor("5 of 6 builders free");
  await app.press("Builder Base");
  await app.waitFor("Builder Hall 9");
  // Without a timer the builders say it all.
  expect(app.shows("No builders busy")).toBe(true);
  expect(app.shows("No timers running")).toBe(false);
  await app.press("Home Village");
  await app.press("Details");
  await app.waitFor("Cannon #1");
  expect(app.shows("Home Village: 1 item isn’t in the game data, so this page leaves it out.")).toBe(true);

  // An imported timer cannot be removed here, a timer started here can.
  await app.press("Cannon #1");
  await app.waitFor("From your last import. A new import updates or removes it.");
  expect(app.shows("Remove timer")).toBe(false);
  // Without the permission its reminder stays off.
  await app.press("text:Remind me when it’s done");
  await app.waitFor("Notifications are off. Allow them in Android settings to get reminders.");
  await app.back();
  await app.press("Cannon #2");
  await app.press("Start timer");
  await app.press("start-timer");
  await app.press("Cannon #2");
  await app.press("Remove timer");
  await app.press("Cannon #2");
  expect(app.shows("Start timer")).toBe(true);
  await app.back();

  await app.press("Army");
  expect(app.shows("Needs Laboratory level 3")).toBe(true);
  await app.press("Builder Base");
  await app.press("Defenses");
  expect(app.shows("Double Cannon")).toBe(true);
  expect(app.shows("Cannon #1")).toBe(false);

  await app.press("label:More options");
  await app.press("Notifications");
  await app.waitFor("Timer finished");
  expect(app.shows("Turn on notifications")).toBe(true);
  await app.back();

  await app.press("label:More options");
  await app.press("Import player data");
  await app.press("Paste from clipboard");
  await app.waitFor("You already imported this copy for #P0Y8.");
  expect(app.shows("Add profile")).toBe(false);
});

test("the settings ask for what Android does not allow yet, and only for that", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }] });
  const synced: [plan: string, exact: boolean][] = [];
  let permission = "default";
  let [asked, settings, access] = [0, 0, 0];
  const start = async (notifications: boolean, exact: boolean) => {
    const app = await open("../App.tsx", {
      ...android,
      network: offline,
      modules: {
        nsh: { "Notifications.permission": () => permission, "Notifications.requestPermission": () => (asked++, "denied") },
        "nsh/mobile": { "AppSettings.open": () => void settings++ },
        "nsh-alarms": {
          "Alarms.notificationsEnabled": notifications,
          "Alarms.canScheduleExact": exact,
          "Alarms.openExactSettings": () => void access++,
          "Alarms.sync": (plan: string, exact: boolean) => void synced.push([plan, exact]),
        },
      },
    });
    await app.press("label:Settings");
    await app.waitFor("Timer finished");
    const builderFree = app.accessibility("label:Builder free");
    return { app, builderFree: [builderFree?.checked, builderFree?.disabled ?? false] };
  };

  // Without notifications nothing else counts: the switches wait, and nothing is said about the time.
  const blocked = await start(false, false);
  expect(blocked.builderFree).toEqual(["false", true]);
  expect(blocked.app.shows("Allow Alarms & reminders")).toBe(false);
  // Refused, the row stays, and once Android has no prompt any more it opens the settings.
  await blocked.app.press("Turn on notifications");
  await blocked.app.waitUntil(() => asked === 1);
  permission = "denied";
  await blocked.app.press("Turn on notifications");
  await blocked.app.waitUntil(() => settings === 1);
  expect(asked).toBe(1);
  expect(blocked.app.shows("Turn on notifications")).toBe(true);

  const late = await start(true, false);
  expect(late.builderFree).toEqual(["true", false]);
  expect(late.app.shows("Turn on notifications")).toBe(false);
  await late.app.press("Allow Alarms & reminders");
  await late.app.waitUntil(() => access === 1);

  const { app } = await start(true, true);
  expect(app.shows("Turn on notifications") || app.shows("Allow Alarms & reminders")).toBe(false);
  // Every plan asked for the exact time.
  expect(synced.length > 0 && synced.every(([plan, exact]) => exact && JSON.parse(plan).length > 0)).toBe(true);
});

test("shows heroes as cards and equipment with its ores, for each village", async () => {
  await save({ timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 13 }] });
  const text = JSON.stringify({
    tag: "#P0Y8",
    timestamp: now() - 60,
    buildings: [{ data: 1000001, lvl: 14 }],
    heroes: [{ data: 28000000, lvl: 2, timer: 7200 }, { data: 28000001, lvl: 3 }],
    equipment: [{ data: 90000000, lvl: 2 }, { data: 90000001, lvl: 2 }],
    buildings2: [{ data: 1000034, lvl: 9 }],
    heroes2: [{ data: 28000003, lvl: 1 }],
  });
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: text });
  await app.press("label:Settings");
  await app.press("Import player data");
  await app.press("Paste from clipboard");
  await app.press("Import to #P0Y8");
  await app.press("Go to overview");
  // The Overview's progress opens the page of the part that is picked.
  await app.press("label:Heroes progress, 55%, 5 of 9 levels. 1 running");
  await app.press("label:Details, Heroes");
  await app.waitFor("Barbarian King");
  expect(app.shows("→ 3")).toBe(true);
  expect(app.shows("1 level left")).toBe(true);
  expect(app.shows("Level 2 → 3")).toBe(true);
  expect(app.shows("3,000")).toBe(true);
  expect(app.shows("Max")).toBe(true);

  // Equipment has ores and no timer.
  await app.press("text:Giant Gauntlet");
  await app.waitFor("Starry ore");
  expect(app.shows("Time")).toBe(false);
  expect(app.shows("Start timer")).toBe(false);
  expect(app.shows("Equipment upgrades are instant, so there’s no timer.")).toBe(true);
  await app.back();

  // A hero's timer starts and stops here.
  await app.press("label:Archer Queen, level 3. 1 level left");
  await app.press("Start timer");
  await app.press("start-timer");
  await app.press("text:Archer Queen >> nth=0");
  await app.press("Remove timer");
  await app.waitFor("1 level left");

  await app.press("Builder Base");
  await app.waitFor("Battle Machine");
  expect(app.shows("Equipment")).toBe(false);
  await app.back();
  expect(app.shows("Builder Hall 9")).toBe(true);
});

test("an import says what finished since the last one, and what it adds up to", async () => {
  const village = (queen: number, cannon: number, at: number) => ({
    tag: "#P0Y8",
    timestamp: now() - at,
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: cannon, cnt: 2 }],
    heroes: [{ data: 28000001, lvl: queen }],
    ...(queen === 1 ? {} : { buildings2: [{ data: 1000034, lvl: 9 }] }),
  });
  await save(village(1, 1, 7200));
  const steps = [village(3, 2, 3600), village(3, 2, 1800)].map((v) => JSON.stringify(v));
  const importing = async (text: string) => {
    const app = await open("../App.tsx", { ...android, network: offline, clipboard: text });
    await app.press("label:Settings");
    await app.press("Import player data");
    await app.press("Paste from clipboard");
    await app.waitFor("Finished");
    return app;
  };
  const app = await importing(steps[0]);
  expect(app.count("label:3 upgrades finished")).toBe(1);
  expect([app.count("label:Archer Queen, level 1 to 3"), app.count("label:Cannon × 2, level 1 to 2")]).toEqual([1, 1]);
  expect(app.shows("New profile")).toBe(false);
  await app.press("Import to #P0Y8");
  await app.waitFor("Import complete");
  // The hero is the large one, the cannons follow, and the progress went up.
  expect([app.shows("Up from level 1"), app.shows("Also finished"), app.shows("Cannon × 2")]).toEqual([true, true, true]);
  const progress = JSON.stringify(app.accessibility()).match(/(\d+)% of all levels done, (\d+)% before/)!;
  expect(Number(progress[1])).toBeGreaterThan(Number(progress[2]));
  expect(app.texts().some((t) => t.startsWith("4 levels gained · "))).toBe(true);
  await app.press("Go to overview");

  const same = await importing(steps[1]);
  expect(same.count("label:0 upgrades finished")).toBe(1);
  expect(same.shows("Since your last import")).toBe(false);
  await same.press("Import to #P0Y8");
  await same.waitFor("Nothing finished since your last import");
  expect(same.shows("Also finished")).toBe(false);
});

test("shows timers with their sheet, and starts one with the time left", async () => {
  await save(OTHER);
  const text = JSON.stringify({
    tag: "#P0Y9",
    timestamp: now() - 3600,
    buildings: [{ data: 1000001, lvl: 14 }],
    heroes: [{ data: 28000000, lvl: 3, timer: 1800 }, { data: 28000001, lvl: 2 }],
    buildings2: [{ data: 1000034, lvl: 9 }],
    heroes2: [{ data: 28000003, lvl: 1, timer: 7200 }],
  });
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: text });
  await app.press("label:Settings");
  await app.press("Import player data");
  await app.press("Paste from clipboard");
  await app.press("Add profile");
  await app.press("Go to overview");
  await app.press("label:Timers page");
  await app.press("text:Barbarian King");
  await app.waitFor("Finished");
  // Imported timers cannot be removed here, and one that is over has no reminder.
  expect(app.shows("Remove timer")).toBe(false);
  expect(app.shows("Remind me when it’s done")).toBe(false);
  await app.back();

  await app.press("label:More options");
  await app.press("Start a timer");
  await app.press("text:Archer Queen >> nth=0");
  await app.waitFor("Archer Queen · 2 → 3. Change the time left if the upgrade began earlier in the game.");
  // The whole upgrade is two hours; 90 is more minutes than there are.
  await app.clear("label:Time left, hours");
  await app.type("label:Time left, hours", "0");
  // Without time left the button is off.
  await expect(app.press("start-timer")).rejects.toThrow("is disabled");
  await app.clear("label:Time left, minutes");
  await app.type("label:Time left, minutes", "90");
  await app.press("start-timer");
  await app.waitFor("Next to finish");
  await app.press("text:Archer Queen >> nth=0");
  await app.waitFor("Progress");
  expect(app.shows("50%")).toBe(true);
  await app.press("Remove timer");
  await app.waitFor("Ready");
  expect(app.shows("Next to finish")).toBe(false);

  await app.press("Builder Base");
  await app.press("text:Battle Machine");
  await app.waitFor("From your last import. A new import updates or removes it.");
  expect(app.shows("Remind me when it’s done")).toBe(true);
});

test("profiles are listed, switched and deleted after a question", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }] });
  const synced: string[] = [];
  const text = JSON.stringify({
    tag: "#P0YL",
    name: "Vega",
    timestamp: now() - 7200,
    buildings: [{ data: 1000001, lvl: 13 }],
    heroes: [{ data: 28000000, lvl: 2, timer: 20000 }],
  });
  const app = await open("../App.tsx", {
    ...android,
    network: offline,
    clipboard: text,
    modules: { "nsh-alarms": { "Alarms.sync": (plan: string) => void synced.push(plan) } },
  });
  await app.press("label:Profiles, #P0Y8");
  await app.press("Add profile");
  await app.press("Paste from clipboard");
  await app.press("Add profile");
  await app.press("Go to overview");
  await app.waitFor("Vega");

  // The sheet behind the name shows another one.
  await app.press("label:Profiles, Vega");
  await app.waitFor("Updated 1 min ago");
  expect(app.accessibility("label:Vega, #P0YL. Updated 2 hours ago")?.checked).toBe("true");
  await app.press("label:#P0Y8, #P0Y8. Updated 1 min ago");
  await app.waitFor("label:Profiles, #P0Y8");
  await app.waitUntil(() => !app.shows("Vega"));
  await app.press("label:Profiles, #P0Y8");
  await app.press("label:Vega, #P0YL. Updated 2 hours ago");
  await app.waitFor("label:Profiles, Vega");

  // A row's options lead to the import and to deleting; Cancel keeps the profile.
  await app.press("label:Profiles, Vega");
  await app.press("label:Options for Vega");
  await app.press("Import player data");
  await app.waitFor("Paste from clipboard");
  await app.back();
  await app.press("label:Profiles, Vega");
  await app.press("label:Options for Vega");
  await app.press("Delete profile");
  await app.waitFor("This removes Vega (#P0YL), its timers and its history from this device. It can’t be undone.");
  await app.press("Cancel");
  expect(app.shows("label:Profiles, Vega")).toBe(true);

  const alerts = () => JSON.parse(synced.at(-1) ?? "[]").length;
  const before = alerts();
  await app.press("label:Profiles, Vega");
  await app.press("label:Options for Vega");
  await app.press("Delete profile");
  await app.press("confirm-delete");
  // The one shown before it is back.
  await app.waitFor("label:Profiles, #P0Y8");
  expect(alerts()).toBe(before - 1);
});

test("History lists imports and finished upgrades, compares, and deletes an older copy", async () => {
  const older = now() - 5 * 86400;
  const newer = now() - 3 * 86400 - 3600;
  const row = (at: number) => {
    const d = new Date(at * 1000);
    const two = (n: number) => String(n).padStart(2, "0");
    return `label:Imported at ${two(d.getHours())}:${two(d.getMinutes())}, Vega · TH13`;
  };
  const copy = (timestamp: number, level: number, timer?: number) => ({
    tag: "#P0YL",
    name: "Vega",
    timestamp,
    buildings: [{ data: 1000001, lvl: 13 }, { data: 1000010, lvl: level, cnt: 5 }],
    heroes: [{ data: 28000000, lvl: level, timer }],
  });
  await save(copy(older, 1, 3600));
  await save(copy(newer, 2));
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("Vega");
  await app.press("label:History");
  await app.waitFor("Barbarian King");
  expect(app.shows("1 → 2")).toBe(true);
  // Without a timer: once for all copies.
  expect(app.shows("Wall × 5")).toBe(true);
  await app.press("Heroes");
  await app.waitUntil(() => !app.shows("Wall × 5"));
  expect(app.shows("Barbarian King")).toBe(true);
  await app.press("Lab");
  await app.waitFor("Nothing matches this filter.");
  await app.press("All");
  await app.waitFor("Wall × 5");

  // The newest copy compares but stays.
  const imports = () => app.texts().filter((t) => t.startsWith("Imported at")).length;
  expect(imports()).toBe(2);
  await app.press(row(newer));
  await app.waitFor("This is your current import, so it can’t be deleted.");
  expect(app.shows("Delete import")).toBe(false);
  await app.press("Compare with previous import");
  await app.waitFor("Changes · 2");
  expect(app.shows("Level 1 × 5 → Level 2 × 5")).toBe(true);
  await app.back();

  await app.press(row(older));
  await app.waitFor("Delete import");
  expect(app.shows("Compare with previous import")).toBe(false);
  await app.press("Delete import");
  await app.waitFor("Delete this import?");
  await app.press("Cancel");
  expect(imports()).toBe(2);
  await app.press(row(older));
  await app.press("Delete import");
  await app.press("confirm-delete");
  await app.waitUntil(() => imports() === 1);
  expect(app.shows("Barbarian King")).toBe(false);
  await app.press("label:Back");
  await app.waitFor("Town Hall 13");
});

test("History shows the levels gained since the first import, and a finger on the line reads one import", async () => {
  const copy = (ago: number, townHall: number, king: number) => ({
    name: "Vega",
    timestamp: now() - ago * 86400,
    buildings: [{ data: 1000001, lvl: townHall }],
    heroes: [{ data: 28000000, lvl: king }],
  });
  await save(copy(40, 13, 1));
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("Vega");
  await app.press("label:History");
  await app.waitFor("levels so far. Your next import starts the line.");
  expect(app.shows("14")).toBe(true);

  // Another import without a new level says so, and draws no line.
  await app.press("label:Back");
  await save(copy(30, 13, 1));
  await app.press("label:History");
  await app.waitFor("14");
  expect(app.texts().some((t) => /^levels so far\. Nothing gained since \d+ \w{3}( \d{4})?\.$/.test(t))).toBe(true);
  expect(app.layout("id:levels-line")).toBeNull();

  await app.press("label:Back");
  await save(copy(20, 14, 1));
  await save(copy(0, 14, 3));
  await app.press("label:History");
  await app.waitFor("+3");
  expect(app.texts().some((t) => /^levels since \d+ \w{3}( \d{4})?$/.test(t))).toBe(true);
  expect(app.shows("TH14")).toBe(true);
  // The import in the middle is the one with the new hall.
  const { width } = app.layout("id:levels-line")!;
  await app.touch([{ id: 1, actions: [{ type: "down", target: "id:levels-line", position: { x: width * 0.55, y: 60 } }] }]);
  await app.waitFor("+1");
  expect(app.texts().some((t) => /^level by \d+ \w{3}( \d{4})?$/.test(t))).toBe(true);
  await app.touch([{ id: 1, actions: [{ type: "move", position: { x: 2, y: 60 } }] }]);
  await app.waitFor("+0");
  await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
  await app.waitFor("+3");
});

test("settings keep the appearance, retry the game data and show every license", async () => {
  await save(OTHER);
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.press("label:Settings");
  await app.waitFor("Appearance");
  const chosen = (label: string) => app.accessibility(`label:${label}`)?.checked;
  expect(chosen("System")).toBe("true");
  await app.press("Light");
  expect(chosen("Light")).toBe("true");
  expect(chosen("System")).toBe("false");
  expect(Settings.theme(dir)).toBe("light");
  // It is still chosen the next time the app opens.
  const again = await open("../App.tsx", { ...android, network: online, modules: notified });
  await again.press("label:Settings");
  expect(again.accessibility("label:Light")?.checked).toBe("true");
  await again.press("System");
  expect(Settings.theme(dir)).toBe("system");

  // The same switches as behind the bell.
  await again.press("label:Builder free");
  expect(Reminders.switches(dir)).toContain('"builderFree":false');
  await again.back();
  await again.press("label:Upgrades page");
  await again.press("label:More options");
  await again.press("Notifications");
  expect(again.accessibility("label:Builder free")?.checked).toBe("false");
  await again.back();
  await again.press("label:Overview page");
  await again.press("label:Settings");
  await again.waitFor("Appearance");

  await again.press("Open-source licenses");
  await again.waitFor("MIT License");
  await again.waitUntil(() => again.texts().some((t) => t.includes("Copyright (c) 2015 Andrew Gallant")));
  await again.back();
  await again.waitFor("Appearance");
});

test("a category at the most its hall allows says so", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 4 }], heroes: [{ data: 28000000, lvl: 2 }] });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("label:Defenses progress, 100%, 4 of 4 levels. Max");
  expect(app.count("text:Max")).toBe(1);
});

test("troops are the army's part of the progress, with the levels that are left", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }], units: [{ data: 4000000, lvl: 1 }] });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.waitFor("label:Army progress, 33%, 1 of 3 levels. 2 levels left");
  const row = "label:Army progress, 33%, 1 of 3 levels. 2 levels left";
  await app.press(row);
  await app.press("label:Details, Army");
  await app.waitFor("Laboratory free");
  await app.waitFor("Barbarian");
});

test("a part of the progress with only locked upgrades says what they need", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000007, lvl: 1 }], units: [{ data: 4000000, lvl: 1 }] });
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.press("label:Army progress, 33%, 1 of 3 levels. 2 levels left");
  await app.waitFor("Needs Laboratory level 2");
});

test("a part of the progress shows what it still needs and its shortest upgrades", async () => {
  await save({
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }, { data: 1000008, lvl: 2 }],
    buildings2: [{ data: 1000034, lvl: 9 }, { data: 1000040, lvl: 1 }],
    units: [{ data: 4000000, lvl: 1 }],
  });
  const app = await open("../App.tsx", { ...android, network: offline });
  const defenses = "label:Defenses progress, 62%, 5 of 8 levels. ≈ 1 builder day";
  await app.waitFor(defenses);
  expect([app.shows("All"), app.shows("Still needed")]).toEqual([true, false]);
  await app.press(defenses);
  await app.waitFor("Still needed");
  expect([app.accessibility(defenses)?.expanded, app.shows("All"), app.count("text:62%")]).toEqual([true, false, 2]);
  // Of two cannons only the one that takes less time; it opens like any upgrade.
  expect([app.shows("Cannon #2"), app.shows("Cannon #1")]).toEqual([true, false]);
  await app.press("Cannon #2");
  await app.waitFor("Start timer");
  await app.back();

  // Another part takes its place, and a second press closes it.
  const army = "label:Army progress, 33%, 1 of 3 levels. 2 levels left";
  await app.press(army);
  await app.waitFor("text:50");
  expect(app.shows("Cannon #2")).toBe(false);
  await app.press(army);
  await app.waitUntil(() => !app.shows("Still needed"));

  // The ring's own parts do the same, and its middle shows all of them again.
  const ring = "label:54% of all levels done";
  const { width } = app.layout(ring)!;
  await app.press(ring, { position: { x: width - 9, y: width / 2 } });
  await app.waitFor("Cannon #2");
  await app.press(ring, { position: { x: 20, y: width / 4 } });
  await app.waitFor("text:50");
  await app.press(ring);
  await app.waitUntil(() => !app.shows("Still needed"));

  // The other village starts with none.
  await app.press(defenses);
  await app.waitFor("Still needed");
  await app.press("Builder Base");
  await app.waitFor("Builder Hall 9");
  expect(app.shows("Still needed")).toBe(false);
});

test("a part of the progress opens above the bar, and closing it leaves the page at its end", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 2 }, ...[1, 2, 3].map((n) => ({ data: 1000008, lvl: 2, timer: n * 90000 }))] });
  const app = await open("../App.tsx", { ...android, width: 390, height: 640, safeArea: { bottom: 24 }, network: offline });
  const row = "label:/^Defenses progress/";
  await app.waitFor(row);
  const bar = () => app.layout("label:Overview page")!.y;
  await app.press(row);
  await app.wait(900);
  const cannon = app.layout("label:/^Cannon #1, level 2 to 3/")!;
  expect(cannon.y + cannon.height).toBeLessThan(bar());
  await app.scroll("overview", 2000);
  await app.wait(300);
  const last = () => app.layout("label:Refresh, Player stats")!.y;
  const before = last();
  await app.press(row);
  await app.wait(900);
  expect(Math.abs(last() - before)).toBeLessThan(1);
  // The room below the page is gone again: there is nothing left to scroll to.
  const scrolled = await app.scroll("overview", 200).then(() => true, () => false);
  expect(scrolled).toBe(false);
});

test("Delete all data asks first, leaves the settings and starts over", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }] });
  await save({ tag: "#P0YL", buildings: [{ data: 1000001, lvl: 13 }] });
  const synced: string[] = [];
  const text = JSON.stringify({ tag: "#P0Y9", name: "Lyra", timestamp: now() - 60, buildings: [{ data: 1000001, lvl: 13 }] });
  const app = await open("../App.tsx", {
    ...android,
    network: offline,
    clipboard: text,
    modules: { "nsh-alarms": { "Alarms.sync": (plan: string) => void synced.push(plan) } },
  });
  await app.waitFor("Town Hall 13");
  // The first run is only for a phone without profiles.
  expect(app.shows("Get started")).toBe(false);
  await app.press("label:Settings");
  // With more than one profile the boosts say whose they are.
  await app.waitUntil(() => app.texts().some((t) => /^\S.* · No boosts$/.test(t)));
  await app.press("Delete all data");
  await app.waitUntil(() => app.texts().some((t) => /^This removes all \d profiles, every saved timer and your full history from this device\. It can’t be undone\.$/.test(t)));
  await app.press("Cancel");
  expect(JSON.parse(Profiles.list(dir)).length > 1).toBe(true);
  await app.press("Delete all data");
  await app.press("confirm-delete");
  await app.waitFor("Get started");
  expect(app.shows("Delete all data")).toBe(false);
  expect(Profiles.list(dir)).toBe("[]");
  await app.waitUntil(() => synced.at(-1) === "[]");
  // The game data stayed.
  expect(app.shows("Game data couldn’t download. You can still import.")).toBe(false);

  // "Turn on reminders" asks; refused (as headless always), the app goes on and the switch stays as it was.
  expect(Reminders.setSwitch(dir, "timer_finished", false)).toBe("");
  await app.press("Get started");
  await app.press("Paste from clipboard");
  await app.press("Add profile");
  await app.press("Turn on reminders");
  await app.waitFor("Town Hall 13");
  expect(app.shows("Lyra")).toBe(true);
  expect(Reminders.switches(dir)).toContain('"timerFinished":false');

  // The next import has no first run, and without the last profile there is one again.
  await app.press("label:Profiles, Lyra");
  await app.press("Add profile");
  await app.waitFor("Paste from clipboard");
  await app.back();
  await app.press("label:Profiles, Lyra");
  await app.press("label:Options for Lyra");
  await app.press("Delete profile");
  await app.press("confirm-delete");
  await app.waitFor("Get started");
});

test("Upgrades says how old the import is only once it is a week old", async () => {
  const upgrades = async () => {
    const app = await open("../App.tsx", { ...android, network: offline });
    await app.press("label:Upgrades page");
    await app.waitFor("text:Cannon");
    return app;
  };
  const buildings = [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }];
  await save({ timestamp: now() - 8 * 86400, buildings });
  const old = "Your last import is from 8 days ago. Levels and timers may be out of date.";
  expect((await upgrades()).count(old)).toBe(1);
  await save({ buildings });
  expect((await upgrades()).count(old)).toBe(0);
});

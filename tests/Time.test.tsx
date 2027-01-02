// What happens as time passes, on a clock that only the test moves. The Rust side reads the system's clock, so
// each test starts at the present and moves little.
import { beforeEach, expect, test } from "nsh/test";
import { moment } from "../src/data";
import { progress } from "../src/UpgradeRow";
import { dir, fresh, now, offline, save, openApp } from "./testing";
import { Reminders } from "clashmate-core";

const start = (modules = {}) => openApp({ platform: "android", network: offline, clock: { time: Date.now() }, modules });

beforeEach(() => fresh());

test("Undo is offered for eight seconds, and the timer stays after them", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] });
  const app = await start();
  // The message about the player's stats comes first.
  await app.clock!.runFor(9000);
  await app.press("label:Upgrades page");
  await app.press("label:Start timer for Cannon");
  await app.press("start-timer");
  await app.waitFor("Timer started for Cannon");
  await app.clock!.runFor(7000);
  expect(app.shows("Undo")).toBe(true);
  await app.clock!.runFor(1500);
  expect(app.shows("Undo")).toBe(false);
  await app.press("label:Timers page");
  expect(app.shows("Next to finish")).toBe(true);
});

test("a timer counts down and becomes ready while its page is open", async () => {
  await save({ timestamp: now() - 60, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 180 }] });
  const app = await start();
  await app.press("label:Timers page");
  expect(app.shows("Next to finish")).toBe(true);
  const before = app.texts();
  await app.clock!.runFor(65_000);
  expect(app.shows("Next to finish")).toBe(true);
  expect(app.texts()).not.toEqual(before);
  await app.clock!.runFor(60_000);
  expect(app.shows("Next to finish")).toBe(false);
  expect(app.shows("Ready")).toBe(true);
});

test("a timer that ends before the player's eyes turns green in its place, then moves to the ready ones", async () => {
  await save({ timestamp: now() - 60, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 180 }] });
  const app = await start();
  await app.press("label:Timers page");
  for (let i = 0; i < 300 && !app.shows("Finished"); i++) await app.clock!.runFor(500);
  // Its row among the ready ones says how far it went; the large one says so in words.
  const large = () => app.texts().some((t) => t === "Level 3 → 4");
  expect([app.shows("Finished"), large(), app.count("text:Ready")]).toEqual([true, true, 1]);
  await app.clock!.runFor(2500);
  // The title of the ready ones, and the time of the row.
  expect([app.shows("Finished"), large(), app.count("text:Ready")]).toEqual([false, false, 2]);
});

test("a finished upgrade is ready on its own page too, and is not offered again", async () => {
  await save({ timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 1800 }] });
  const app = await start();
  await app.press("label:Upgrades page");
  await app.waitFor("Ready");
  expect(app.shows("label:Start timer for Cannon")).toBe(false);
  await app.press("Cannon");
  expect(app.shows("Start timer")).toBe(false);
});

test("with the permission, a timer's reminder is scheduled and taken back", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }] });
  expect(Reminders.setSwitch(dir, "builder_free", false)).toBe("");
  const plans: string[] = [];
  const app = await start({
    nsh: { "Notifications.requestPermission": () => "granted" },
    "nsh-alarms": { "Alarms.notificationsEnabled": true, "Alarms.sync": (plan: string) => void plans.push(plan) },
  });
  const planned = (count: number) => app.waitUntil(() => plans.length > 0 && JSON.parse(plans.at(-1)!).length === count);
  await planned(0);
  await app.press("label:Timers page");
  await app.press("text:Cannon");
  await app.press("text:Remind me when it’s done");
  await planned(1);
  await app.press("text:Remind me when it’s done");
  await planned(0);
});

test("a timer can start with its reminder on, and takes its notification along when it is removed", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] });
  expect(Reminders.setSwitch(dir, "builder_free", false)).toBe("");
  const plans: string[] = [];
  const dismissed: number[] = [];
  const app = await start({
    nsh: { "Notifications.requestPermission": () => "granted" },
    "nsh-alarms": {
      "Alarms.notificationsEnabled": true,
      "Alarms.sync": (plan: string) => void plans.push(plan),
      "Alarms.dismiss": (id: number) => void dismissed.push(id),
    },
  });
  // The empty page starts one too.
  await app.press("label:Timers page");
  await app.press("Start a timer");
  await app.press("label:Cannon, level 3");
  await app.press("text:Remind me when it’s done");
  await app.press("start-timer");
  await app.waitUntil(() => plans.length > 0 && JSON.parse(plans.at(-1)!).length === 1);
  const [{ id }] = JSON.parse(plans.at(-1)!);
  await app.press("text:Cannon");
  await app.press("Remove timer");
  await app.waitUntil(() => dismissed.length === 1);
  expect(dismissed).toEqual([id]);
  expect(app.shows("No timers running")).toBe(true);
});

test("a reminder opens the timers of its village, and another link opens nothing", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }], buildings2: [{ data: 1000034, lvl: 9 }, { data: 1000040, lvl: 1, timer: 90000 }] });
  const plans: string[] = [];
  const app = await start({ "nsh-alarms": { "Alarms.sync": (plan: string) => void plans.push(plan) } });
  await app.waitUntil(() => plans.length > 0 && JSON.parse(plans.at(-1)!).length === 1);
  const [{ id }] = JSON.parse(plans.at(-1)!);
  await app.press("label:Settings");
  await app.openWithUrl("clashmate://heroes");
  expect(app.shows("Builder free")).toBe(true);
  await app.openWithUrl(`clashmate://timers/${id}`);
  await app.waitFor("Double Cannon");
  expect(app.shows("Builder free")).toBe(false);
  expect(app.shows("Next to finish")).toBe(true);
  // One that is gone still opens the page.
  await app.press("label:Heroes page");
  await app.openWithUrl("clashmate://timers/999");
  await app.waitFor("Next to finish");
});

test("the Overview keeps what has finished apart from what still runs", async () => {
  // An hour old, so that the short ones are over.
  const cannon = (timer: number) => ({ data: 1000008, lvl: 3, timer });
  await save({ timestamp: now() - 3600, buildings: [{ data: 1000001, lvl: 14 }, cannon(600), cannon(1200), cannon(90000), cannon(99000)] });
  const app = await start();
  await app.waitFor("Also finished");
  expect(app.shows("In progress")).toBe(true);
  expect(app.shows("Also running")).toBe(false);
  await save({ buildings: [{ data: 1000001, lvl: 14 }, cannon(90000), cannon(99000)] });
  const later = await start();
  await later.waitFor("Also running");
  expect(later.shows("Also finished")).toBe(false);
});

test("after the next to finish, the timers stand under the day they end", async () => {
  const cannon = (timer: number) => ({ data: 1000008, lvl: 3, timer });
  // Well inside each day, whatever the time of the test.
  const midnight = new Date(now() * 1000);
  const noon = (days: number) => new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() + days, 12).getTime() / 1000 - now();
  await save({ timestamp: now(), buildings: [{ data: 1000001, lvl: 14 }, cannon(60), cannon(noon(1)), cannon(noon(1) + 3600), cannon(noon(3))] });
  const app = await start();
  await app.press("label:Timers page");
  const { weekday, day } = moment(now() + noon(3));
  const later = app.texts().slice(app.texts().indexOf("After that"));
  expect(later.filter((t) => ["Tomorrow", "12:00", "13:00", `${weekday}, ${day}`].includes(t))).toEqual(["Tomorrow", "12:00", "13:00", `${weekday}, ${day}`, "12:00"]);
  // By name there is one plain list.
  await app.press("label:Sort and filter");
  await app.press("label:Name");
  await app.press("Apply");
  expect(app.shows("In progress")).toBe(true);
  expect(app.shows("After that")).toBe(false);
});

test("the word about blocked notifications goes once Android allows them", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }] });
  let allowed = false;
  const app = await start({
    nsh: { "Notifications.requestPermission": () => (allowed ? "granted" : "denied") },
    "nsh-alarms": { "Alarms.notificationsEnabled": () => allowed, "Alarms.sync": () => {} },
  });
  const blocked = "Notifications are off. Allow them in Android settings to get reminders.";
  await app.press("label:Timers page");
  await app.press("text:Cannon");
  await app.press("text:Remind me when it’s done");
  expect(app.shows(blocked)).toBe(true);
  // As after a visit to Android's settings.
  await app.setLifecycle("background");
  allowed = true;
  await app.setLifecycle("active");
  expect(app.shows(blocked)).toBe(false);
  expect(app.shows("text:Remind me when it’s done")).toBe(true);
});

test("a running potion shows on Timers and in the sheet, and brings the end forward", async () => {
  // A minute of the potion's twenty is over: two hours of work take twelve minutes in all.
  await save({ boosts: { builder_boost: 1200 }, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 7200 }] });
  const app = await start();
  await app.press("label:Timers page");
  await app.waitFor("Builder Potion");
  expect(app.shows("Builders are 10 times faster")).toBe(true);
  expect(app.shows("The times below count it already. The game shows longer ones while a potion runs.")).toBe(true);
  await app.press("text:Cannon");
  await app.waitFor("The Builder Potion saves 1h 48m here. The game shows a longer time while it runs.");
  await app.back();
  await app.clock!.runFor(11.2 * 60_000);
  expect(app.shows("Next to finish")).toBe(false);
  expect(app.shows("Ready")).toBe(true);
  // It still runs, but there is nothing left for it to count in.
  expect([app.shows("Builder Potion"), app.shows("The times below count it already. The game shows longer ones while a potion runs.")]).toEqual([true, false]);
  await app.clock!.runFor(9 * 60_000);
  expect(app.shows("Builder Potion")).toBe(false);
});

test("a timer started in the app counts the potion, and says so", async () => {
  await save({ boosts: { builder_boost: 3600 }, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] });
  const app = await start();
  await app.press("label:Upgrades page");
  await app.press("label:Start timer for Cannon");
  await app.waitFor("Enter the time that the game shows. The potion that runs is counted already.");
});

test("the bar of an upgrade shows the work that is done, not the time", () => {
  const item = { endsAt: 1720, seconds: 7200, faster: [{ until: 2200, extra: 9 }] };
  expect([progress(item, 1000), progress(item, 1360), progress(item, 1720)]).toEqual([0, 50, 100]);
  expect(progress({ ...item, endsAt: 4600, faster: [{ until: 1200, extra: 9 }] }, 1000)).toBe(25);
  expect(progress({ ...item, faster: [] }, 1000)).toBe(90);
});

test("a tap on a timer of the Overview opens it there", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 7200 }], heroes: [{ data: 28000001, lvl: 3, timer: 9000 }] });
  const app = await start();
  await app.press("label:/^Next to finish/");
  await app.waitFor("Remind me when it’s done");
  expect(app.shows("Level 3 → 4") || app.shows("3 → 4")).toBe(true);
  await app.back();
  await app.waitUntil(() => !app.shows("Remind me when it’s done"));
  await app.press("label:/^Archer Queen, level 3 to 4/");
  await app.waitFor("Remind me when it’s done");
  expect(app.shows("role:header[Timers]")).toBe(false);
});

test("a timer without a level is read out without gaps", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }, { data: 1000097, types: [{ data: 103000000, modules: [{ data: 102000000, lvl: 3, timer: 7200 }] }] }] });
  const app = await start();
  expect(app.shows("label:/^Next to finish: Crafted defense, [^,.]+ left$/")).toBe(true);
});

test("an event gets its reminder in its sheet, and stands in the Home Village only", async () => {
  await save({ buildings: [{ data: 1000001, lvl: 14 }], buildings2: [{ data: 1000034, lvl: 9 }] });
  const plans: string[] = [];
  const app = await start({
    nsh: { "Notifications.requestPermission": () => "granted" },
    "nsh-alarms": { "Alarms.notificationsEnabled": true, "Alarms.sync": (plan: string) => void plans.push(plan) },
  });
  const titles = () => (plans.length ? JSON.parse(plans.at(-1)!) : []).map((a: { title: string }) => a.title);
  await app.press("label:Timers page");
  for (const event of ["Raid Weekend", "Clan Games", "Clan War League sign-up", "Season end"]) expect(app.shows(event)).toBe(true);
  await app.scroll("timers", 3000);
  await app.press("Clan Games");
  await app.press("text:Remind me");
  await app.waitUntil(() => titles().includes("Clan Games have started"));
  await app.press("text:Remind me");
  await app.waitUntil(() => titles().length === 0);
  await app.back();
  await app.press("label:Builder Base");
  await app.waitUntil(() => !app.shows("Events"));
});

test("the Clock Tower says when it can be used again", async () => {
  await save({ boosts: { clocktower_cooldown: 7260 }, buildings: [{ data: 1000001, lvl: 14 }], buildings2: [{ data: 1000034, lvl: 9 }] });
  const app = await start();
  await app.press("label:Timers page");
  expect(app.shows("Clock Tower")).toBe(false);
  await app.press("label:Builder Base");
  await app.waitFor("Clock Tower");
  expect(app.shows("2h")).toBe(true);
});

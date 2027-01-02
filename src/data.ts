import { computed, signal } from "nsh";
import { Events, GoldPass, History, Licenses, Overview as Overviews, PlayerData, Profiles, Reminders, Settings, Upgrades } from "clashmate-core";
import process from "process";
import betaMinion from "../assets/art/beta_minion.webp";
import blacksmith11 from "../assets/art/blacksmith_11.webp";
import blizzardAxe from "../assets/art/blizzard_axe.webp";
import dragonRider from "../assets/art/dragon_rider.webp";
import dragonsSquad from "../assets/art/dragons_squad.webp";
import druid from "../assets/art/druid.webp";
import electroTitan from "../assets/art/electro_titan.webp";
import healer from "../assets/art/healer.webp";
import healerSquad from "../assets/art/healer_squad.webp";
import pekkaTitanSquad from "../assets/art/pekka_titan_squad.webp";
import phoenix from "../assets/art/phoenix.webp";
import poisonLizard from "../assets/art/poison_lizard.webp";
import superDragon from "../assets/art/super_dragon.webp";
import unicorn from "../assets/art/unicorn.webp";

/** The app's private directory, where Rust keeps the SQLite files. */
export const dataDir = process.dataDir ?? "";

export const TABS = [
  { id: "defenses", title: "Defenses" },
  { id: "resources", title: "Resources" },
  { id: "army", title: "Army" },
  { id: "traps", title: "Traps" },
  { id: "walls", title: "Walls" },
] as const;
export type Tab = (typeof TABS)[number]["id"];

export interface Upgrade {
  id: string;
  name: string;
  level: number;
  /** The export's level, when `level` comes from the official data and is another one. */
  exportedLevel: number | null;
  /** The level it goes to, `null` at the maximum of the hall. */
  next: number | null;
  /** The most the hall allows; `null` for helpers. */
  hallMax: number | null;
  art: string | null;
  cost: number | null;
  /** What it costs, such as "Builder gold". */
  resource: string | null;
  resourceArt: string | null;
  seconds: number | null;
  /** `queued` waits for a busy Laboratory or Pet House; the timer of `ready` is over, and the import still has the old level. */
  state: "ready" | "running" | "available" | "queued" | "locked" | "helper" | "max";
  /** What keeps it from being upgraded, or that it is done. */
  reason: string | null;
  /** Why it has no timer to start. */
  note: string | null;
  canStart: boolean;
  copies: number;
  /** A builder does it, not the Laboratory or Pet House. */
  usesBuilder: boolean;
  /** Whose time it takes. */
  worker: Worker | null;
  /** When its timer ends, in Unix seconds; `null` without one. */
  endsAt: number | null;
  /** The potions that make it faster: so many seconds of it are done in each second until then, besides the one. */
  faster: Faster[];
  /** What the potions that run take off it, `null` without one. */
  saved: { by: string; seconds: number } | null;
  /** Its timer came with the import. */
  imported: boolean;
  /** Its timer, `null` without one. */
  timer: number | null;
  /** A notification comes when the timer ends. */
  reminder: boolean;
  /** Its hero and what the next level costs; `null` for everything else. */
  equipment: { hero: string | null; costs: { name: string; amount: number; art: string | null }[] } | null;
  /** The heading it stands under. */
  section: Section;
  /** The tab it is on, also in the matches of a search. */
  tab: Tab | "heroes" | "equipment";
}

export type Worker = "Builder" | "Lab" | "Star Lab" | "Pet House";

export type Section = Tab | "guardians" | "troops" | "darkTroops" | "spells" | "sieges" | "pets" | "armyBuildings" | "helpers" | "heroes" | "equipment" | "results";

/** A tab of the Upgrades screen, or the matches of a search. */
export interface UpgradePage {
  rows: Upgrade[];
  /** The Laboratory or Star Laboratory of the Army tab; its `timer` is `null` while it is free. */
  lab: Queue | null;
  /** The Pet House, on the Army tab of a village with pets. */
  pets: Queue | null;
  /** On the Walls tab: all of them, whatever the filter shows. */
  walls: { maxed: number; total: number; costs: CostLeft[] } | null;
  /** How far the tab is, whatever the filter shows: the levels left and the days they take. `null` for walls. */
  progress: { percent: number; left: number; days: number | null; worker: Worker | null; costs: CostLeft[] } | null;
}
/** What the levels left still cost of one resource, without the upgrades that run. */
export interface CostLeft {
  name: string;
  amount: number;
  art: string | null;
}
export interface Queue {
  timer: Timer | null;
}

export type Sort = "upgrading" | "time" | "cost" | "name";
export type Show = "upgrading" | "available" | "maxed";
/** The order of a list and the states it shows. */
export interface Arrangement<S extends string = Sort, F extends string = Show> {
  sort: S;
  show: F[];
}

export interface Level {
  level: number;
  cost: number | null;
  /** What it costs, such as "Builder gold". */
  resource: string | null;
  resourceArt: string | null;
  seconds: number | null;
  /** What it needs first. */
  lock: string | null;
}

/** The village of the newest import. */
export interface Village {
  tag: string;
  name: string;
  /** When the game made the export, in Unix seconds. */
  exportedAt: number;
  townHall: number | null;
  builderHall: number | null;
  hallArt: string | null;
  /** A whole URL, unlike the paths of the game data. */
  leagueIcon: string | null;
  /** `false` until the game data was downloaded: the rows need it. */
  catalogReady: boolean;
  /** Items that are not in the game data. */
  unresolved: { type: string; dataId: number; builder: boolean }[];
}

/** A profile on the device. */
export interface Profile {
  tag: string;
  name: string;
  townHall: number | null;
  hallArt: string | null;
  /** When the game made its newest export, in Unix seconds. */
  exportedAt: number | null;
  /** The one the app shows. */
  active: boolean;
}

/** An import, or an upgrade that finished between two of them. */
export interface HistoryEntry {
  key: string;
  kind: "import" | "builder" | "lab" | "hero" | "pet" | "other";
  /** `null` for an import. */
  name: string | null;
  from: number | null;
  to: number | null;
  /** How many copies finished this level alike. */
  copies: number;
  /** Unix seconds; without `timed` only its day is known, that of the later import. */
  at: number;
  timed: boolean;
  art: string | null;
  import: number | null;
  townHall: number | null;
  /** There is an import before this one. */
  comparable: boolean;
  /** The newest import, which the other screens show. */
  current: boolean;
}

/** The levels of one village, import by import. */
export interface LevelHistory {
  /** All levels in the newest import. */
  levels: number;
  /** One for each import, oldest first. `gained`: since the first import; it never falls. */
  points: { at: number; gained: number; hall: number | null; hallArt: string | null }[];
}

interface ImportSide {
  at: number;
  townHall: number | null;
  builderHall: number | null;
  experience: number | null;
  trophies: number | null;
}
/** `[level, copies]`, lowest first; empty for what was not owned. */
export type Copies = [level: number | null, copies: number][];
export interface Comparison {
  before: ImportSide;
  after: ImportSide;
  changes: { name: string; before: Copies; after: Copies }[];
}

/** The levels an item gains, as many copies of it together. */
export interface Gain {
  name: string;
  from: number;
  to: number;
  copies: number;
  /** Its artwork at the new level. */
  art: string | null;
  /** Its artwork at the old level, which turns into the new one. */
  oldArt: string | null;
  /** It is in the Builder Base. */
  builder: boolean;
}

/** An export that was read, before it is saved. */
export interface Review {
  token: number;
  tag: string;
  name: string;
  newProfile: boolean;
  alreadySaved: boolean;
  /** A newer export of the profile is saved: that one stays on screen. */
  older: boolean;
  exportedAt: number;
  townHall: number | null;
  builderHall: number | null;
  hallArt: string | null;
  /** What it raises over the newest import, the greatest first; empty for a new profile or an older export. */
  gains: Gain[];
  /** How many upgrades that are; walls count as one, whatever their number. */
  finished: number;
  timers: { name: string; level: number | null; endsAt: number | null; queue: "builder" | "lab" | "pet" }[];
  catalogReady: boolean;
  unknown: { type: string; dataId: number }[];
  warnings: string[];
}

export interface Timer {
  id: number;
  name: string;
  /** The name after what does the upgrade: "Lab · Electro Dragon". */
  title: string;
  from: number | null;
  to: number | null;
  /** Unix seconds. */
  endsAt: number;
  /** How long the whole upgrade takes, `null` when the game data does not say. */
  seconds: number | null;
  /** The potions that make it faster: so many seconds of it are done in each second until then, besides the one. */
  faster: Faster[];
  /** What the potions that run take off it, `null` without one. */
  saved: { by: string; seconds: number } | null;
  hallMax: number | null;
  art: string | null;
  /** It came with the import, which alone changes or removes it. */
  imported: boolean;
  reminder: boolean;
}

export interface Faster {
  until: number;
  extra: number;
}

/** A potion, a magic snack or the Clock Tower while it runs. */
export interface Potion {
  name: string;
  /** "Builders are 10 times faster". */
  what: string;
  art: string;
  /** Unix seconds. */
  endsAt: number;
}

export interface Overview {
  hall: number | null;
  /** `total` is `null` when it is not known, `nextFree` when none is busy; Unix seconds. */
  /** `ask`: the import lists no builders, so the player can say how many there are. */
  builders: { busy: number; total: number | null; ask: boolean; nextFree: number | null };
  /** The finished ones first, then the soonest. */
  timers: Timer[];
  potions: Potion[];
  /** When the Clock Tower can be used again, in Unix seconds; `null` in the Home Village and when the import doesn’t say. */
  clockTower: { readyAt: number; art: string | null } | null;
  /** Of all categories together. */
  percent: number | null;
  categories: {
    id: "defenses" | "army" | "heroes";
    current: number;
    maximum: number;
    percent: number;
    running: number;
    daysLeft: number | null;
    /** What the levels left still cost. */
    costs: CostLeft[];
    /** The up to three upgrades that take the shortest, each item once. */
    next: Upgrade[];
    /** Without any, what the others need first: "Needs Laboratory level 13". */
    locks: string[];
  }[];
  /** `null` without a snapshot of the official data. */
  stats: {
    updatedAt: number;
    trophies: number;
    league: string | null;
    /** The path of the league's troop, or of the Builder Hall. */
    picture: string | null;
    /** The URL of the league's own icon. */
    leagueIcon: string | null;
    bestTrophies: number | null;
    clan: string | null;
    /** The URL of the clan's badge. */
    clanBadge: string | null;
    warStars: number | null;
    capitalGold: number | null;
    warOptedIn: boolean | null;
  } | null;
}

export function parse<T>(json: string): T {
  const value: T | { error: string } = JSON.parse(json);
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as T;
}

/** Raised after every write, so that what was read from SQLite is read again. */
const version = signal(0);
export const revision = () => version();
export const changed = () => version.update((n) => n + 1);

/** The imported village, `null` before the first import. */
export const village = computed(() => {
  version();
  return parse<Village | null>(PlayerData.village(dataDir));
});

/** The boosts of the Gold Pass of the player shown: percent off, 0 without one, when the season ends, whether to ask for those of a new season, and those that the last two imports point to while none is set. */
export const goldPass = computed(() => {
  version();
  return parse<{ builder: number; research: number; until: number; ask: boolean; guess: { builder: number; research: number } | null }>(GoldPass.get(dataDir));
});
export const setGoldPass = (builder: number, research: number) => check(GoldPass.set(dataDir, builder, research));
/** Not before the next season again. */
export const skipSeason = () => check(GoldPass.skip(dataDir));
/** Whether a season ended between two moments: then the boosts and its end have to be read again. */
export function seasonEnded(before: number, now: number): boolean {
  const { until } = goldPass();
  return until > before && until <= now;
}

/** Something that the game repeats; in Unix seconds. */
export interface GameEvent {
  id: "raidWeekend" | "clanGames" | "warLeague" | "season";
  startsAt: number;
  endsAt: number;
  remind: boolean;
}

/** What runs, then what comes. */
export const events = computed(() => {
  version();
  return parse<GameEvent[]>(Events.list(dataDir));
});

/** The first added on top. */
export const profiles = computed(() => {
  version();
  return parse<Profile[]>(Profiles.list(dataDir));
});
export const selectProfile = (tag: string) => check(Profiles.select(dataDir, tag));
/** With its imports, timers and history. Its reminders go too: they follow every change. */
export const deleteProfile = (tag: string) => check(Profiles.delete(dataDir, tag));

/** Every one, with its imports, timers and history. The game data and the settings stay. */
export const deleteAllProfiles = () => check(Profiles.deleteAll(dataDir));

export type Theme = "system" | "light" | "dark";
/** The appearance the player chose. */
export const theme = () => {
  version();
  return Settings.theme(dataDir) as Theme;
};
export const setTheme = (to: Theme) => check(Settings.setTheme(dataDir, to));

/** Of all open-source work in the app, by license: `title` is its name. */
export const licenseTexts = () => parse<{ title: string; packages: string; text: string }[]>(Licenses.texts());

/** Newest first, of the profile that is shown. */
export const history = async () => parse<HistoryEntry[]>(await History.list(dataDir));
/** `null` without game data, or for a village the profile doesn't have. */
export const levelHistory = async (builderBase: boolean) =>
  parse<LevelHistory | null>(await History.progress(dataDir, builderBase));
/** With the import before it; `null` for the first. */
export const compareImport = (id: number) => parse<Comparison | null>(History.compare(dataDir, id));
/** Never the newest one: the other screens show it. */
export const deleteImport = (id: number) => check(History.delete(dataDir, id));

export function overview(builderBase: boolean) {
  version();
  return parse<Overview | null>(Overviews.get(dataDir, builderBase));
}
export const setBuilders = (total: number) => check(Overviews.setBuilders(dataDir, total));

export function listUpgrades(builderBase: boolean, tab: Tab, search: string, by: Arrangement) {
  version();
  return parse<UpgradePage>(Upgrades.list(dataDir, builderBase, tab, search, by.sort, by.show.join()));
}
export function listHeroes(builderBase: boolean, by: Arrangement) {
  version();
  return parse<{ heroes: Upgrade[]; equipment: Upgrade[] }>(Upgrades.heroes(dataDir, builderBase, by.sort, by.show.join()));
}
export const levelsAfter = (u: Upgrade) => parse<Level[]>(Upgrades.path(dataDir, u.id));

function check(error: string) {
  if (error) throw new Error(error);
  changed();
}
/** The upgrades a timer can be started for by hand, by name. */
export function timerChoices(builderBase: boolean) {
  version();
  return parse<Upgrade[]>(Upgrades.choices(dataDir, builderBase));
}
/** With the seconds that are left, and whether a reminder comes at the end. What `removeTimer` takes to undo it, `null` when the upgrade cannot have a timer now. */
export function startTimer(id: string, seconds: number, remind: boolean) {
  const started = parse<string | null>(Upgrades.start(dataDir, id, seconds));
  if (started && remind) check(Reminders.set(dataDir, Number(started.slice(1)), true));
  changed();
  return started;
}
/** When an upgrade is over that has these seconds left in the game, in Unix seconds: a potion that runs brings it forward. */
export const finishes = (id: string, left: number) => parse<number | null>(Upgrades.finishes(dataDir, id, left));
export const removeTimer = (id: string) => check(Upgrades.stop(dataDir, id));

/** Reads an export without saving it; rejects with what is wrong with it. Never log the text: it is private. */
export const reviewImport = async (json: string) => parse<Review>(await PlayerData.review(dataDir, json));
export async function saveImport(token: number) {
  await PlayerData.save(dataDir, token);
  changed();
}
export const discardImport = () => PlayerData.discard();

const ASSETS = "https://assets.clashk.ing/";
/** Pictures that server lacks, taken from the game's own files, and those whose smoke or glow is grey on a light page, without it or in its colour. */
const OWN_ART: Record<string, string> = {
  "buildings/home-village/blacksmith/level_11.webp": blacksmith11.url,
  "equipment/blizzard_axe.webp": blizzardAxe.url,
  "pets/phoenix/portrait.webp": phoenix.url,
  "pets/poison_lizard/portrait.webp": poisonLizard.url,
  "pets/unicorn/portrait.webp": unicorn.url,
  "troops/beta_minion/portrait.webp": betaMinion.url,
  "troops/dragon_rider/portrait.webp": dragonRider.url,
  "troops/dragons_squad/portrait.webp": dragonsSquad.url,
  "troops/druid/portrait.webp": druid.url,
  "troops/electro_titan/portrait.webp": electroTitan.url,
  "troops/healer/portrait.webp": healer.url,
  "troops/healer_squad/portrait.webp": healerSquad.url,
  "troops/pekka_titan_squad/portrait.webp": pekkaTitanSquad.url,
  "troops/super_dragon/portrait.webp": superDragon.url,
};
export const artUrl = (path: string) => OWN_ART[path] ?? ASSETS + path;

/** The whole figure of a hero, troop or pet, which is also larger than its icon; the artwork itself of anything else. */
export const figureUrl = (path: string) => artUrl(path.replace(/^((?:heroes|troops|pets)\/.+)\/icon\.webp$/, "$1/portrait.webp"));

/** "99,999", then "350.5K" and "1.5M", as in ClashMate. */
export function amount(n: number): string {
  if (n < 100_000) return String(n).replace(/\B(?=(\d{3})+$)/g, ",");
  if (n < 1_000_000) return `${Math.floor(n / 100) / 10}K`;
  if (n < 999_950_000) return `${(n / 1_000_000).toFixed(1).replace(".0", "")}M`;
  return `${(n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "")}B`;
}

/** Seconds as "14d 12h", "5h 30m" or "45m". */
export function duration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const d = Math.floor(minutes / 1440);
  const h = Math.floor(minutes / 60) % 24;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  const m = minutes % 60;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** The same for a screen reader: "14 days 12 hours". */
export function spokenDuration(seconds: number): string {
  const units: Record<string, string> = { d: "day", h: "hour", m: "minute" };
  return duration(seconds).replace(/(\d+)([dhm])/g, (_, n: string, unit: string) => `${n} ${units[unit]}${n === "1" ? "" : "s"}`);
}

/** "just now", "5 min ago", "3 hours ago", "2 days ago" or, from 14 days on, "2 weeks ago". */
export function age(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60);
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return ago(Math.floor(minutes / 60), "hour");
  const days = Math.floor(minutes / 1440);
  return days < 14 ? ago(days, "day") : ago(Math.floor(days / 7), "week");
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Today", "Yesterday", "Wed, 16 Dec", or with its year when that is another one. */
export function dayTitle(at: number, now: number): string {
  const day = (seconds: number, back = 0) => {
    const d = new Date(seconds * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
  };
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(now, 1)) return "Yesterday";
  const { weekday, day: date } = moment(at);
  const year = new Date(at * 1000).getFullYear();
  return `${weekday}, ${date}${year === new Date(now * 1000).getFullYear() ? "" : ` ${year}`}`;
}

/** The day something ends: "Today", "Tomorrow", then "Fri, 1 Jan". No upgrade takes long enough to need the year. */
export function comingDay(at: number, now: number): string {
  const days = (seconds: number, on = 0) => {
    const d = new Date(seconds * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + on).getTime();
  };
  if (days(at) === days(now)) return "Today";
  if (days(at) === days(now, 1)) return "Tomorrow";
  const { weekday, day } = moment(at);
  return `${weekday}, ${day}`;
}

/** "Wed", "23 Dec" and "15:36" in the device's time zone. */
export function moment(at: number) {
  const d = new Date(at * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return { weekday: DAYS[d.getDay()], day: `${d.getDate()} ${MONTHS[d.getMonth()]}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
}

/** "10:05" today, else "22 Dec", with its year when that is another one. */
export function updated(at: number, now: number): string {
  const { day, time } = moment(at);
  const title = dayTitle(at, now);
  if (title === "Today") return time;
  const year = new Date(at * 1000).getFullYear();
  return year === new Date(now * 1000).getFullYear() ? day : `${day} ${year}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "22 Dec 2026, 16:30" in the device's time zone. */
export function date(at: number): string {
  const d = new Date(at * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

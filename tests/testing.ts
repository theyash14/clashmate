// Each test file prepares its own SQLite database before opening the app.
import { Catalog, PlayerData, Profiles, Reminders, Settings } from "clashmate-core";
import { open, type OpenOptions } from "nsh/test";
import process from "process";
import catalog from "../ext/clashmate-core/tests/fixtures/catalog.json";

export const dir = process.dataDir ?? "";

/** Point the headless app at the fixtures prepared by this test file. */
export function openApp(options: OpenOptions) {
  return open("../App.tsx", {
    ...options,
    modules: {
      ...options.modules,
      process: { ...options.modules?.process, "default.dataDir": dir },
    },
  });
}

export const CATALOG = "https://clashmate.theyash.xyz/v1/catalog";
export const online = { [CATALOG]: { status: 200, headers: { etag: '"one"' }, body: catalog } };
export const offline = { [CATALOG]: { error: "offline" } };
export const now = () => Math.floor(Date.now() / 1000);

const done = (error: string) => {
  if (error) throw new Error(error);
};

/** No profiles, and the settings as they come. The game data, once there, cannot be taken away. */
export function empty() {
  done(Profiles.deleteAll(dir));
  done(Settings.setPlace(dir, ""));
  done(Settings.setTheme(dir, "system"));
  done(Settings.setBackedUp(dir, 0));
  for (const key of ["timer_finished", "builder_free", "lab_free", "clock_tower"]) done(Reminders.setSwitch(dir, key, true));
  for (const key of ["raid_weekend", "clan_games", "war_league", "season"]) done(Reminders.setSwitch(dir, `event_${key}`, false));
}

/** The same, with the game data (of `body`, else the fixture) downloaded just now. */
export async function fresh(body: object = catalog) {
  empty();
  await Catalog.save(dir, JSON.stringify(body), '"one"');
}

/** Imports made-up player data, copied from the game a minute ago unless it says when. */
export async function save(player: object) {
  const review = await PlayerData.review(dir, JSON.stringify({ tag: "#P0Y8", timestamp: now() - 60, ...player }));
  await PlayerData.save(dir, JSON.parse(review).token);
}

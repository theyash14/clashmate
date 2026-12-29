// What the screen tests share. Each test file has one database in memory, which `open` does not empty,
// so every test starts from `fresh` and saves what it needs: any of them runs alone (`nsh test --filter`).
import { Catalog, PlayerData, Profiles, Reminders, Settings } from "clashmate-core";
import process from "process";
import catalog from "../ext/clashmate-core/tests/fixtures/catalog.json";

export const dir = process.dataDir ?? "";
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
  for (const [key, on] of [["timer_finished", true], ["builder_free", true]] as const) done(Reminders.setSwitch(dir, key, on));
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

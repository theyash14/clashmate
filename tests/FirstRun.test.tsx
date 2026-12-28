// The first run, without game data: no test of this file may download it. The export is the Kotlin app's redacted fixture.
import { beforeEach, expect, open, test } from "nsh/test";
import { CATALOG, empty, offline } from "./testing";
import redacted from "../ext/clashmate-core/tests/fixtures/player_import_valid.json";

const android = { platform: "android", colorScheme: "dark" } as const;

beforeEach(empty);

test("says what is wrong with a paste, and saves nothing", async () => {
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: "{ not json" });
  await app.waitFor("Game data couldn’t download. You can still import.");
  expect(app.shows("Overview")).toBe(false);
  await app.press("Get started");
  // Its button pastes at once.
  await app.press("Paste from clipboard");
  await app.waitFor("Couldn’t read this player data");
  expect(app.shows("Not readable · mistake at line 1")).toBe(true);
  expect(app.shows("3. Don’t edit it in another app first.")).toBe(true);
  expect(app.shows("{ not json")).toBe(true);
  await app.press("Clear");
  expect(app.shows("Paste from clipboard")).toBe(true);
  expect(app.shows("Couldn’t read this player data")).toBe(false);
  expect(app.shows("Game data couldn’t download. You can still import.")).toBe(true);
  await app.back();
  expect(app.shows("Add your first profile")).toBe(true);
  await app.back();
  expect(app.shows("Get started")).toBe(true);
});

test("the steps lead back to the welcome", async () => {
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.press("Get started");
  expect(app.shows("Open the game’s settings")).toBe(true);
  await app.press("label:Back");
  expect(app.shows("Restore backup")).toBe(true);
});

test("a paste that was cut off says so", async () => {
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: '{"tag":"#P0Y8","timestamp":17977462' });
  await app.press("Get started");
  await app.press("Paste from clipboard");
  await app.waitFor("The text ends too early, so part of it is missing.");
  expect(app.shows("Not readable · ends too early at line 1")).toBe(true);
});

test("an empty clipboard is no error of the export", async () => {
  const app = await open("../App.tsx", { ...android, network: offline });
  await app.press("Get started");
  await app.press("Paste from clipboard");
  await app.waitFor("The clipboard has no text. Copy your player data in the game first.");
});

test("the first run retries the game data, imports without it and asks for reminders last", async () => {
  const text = JSON.stringify(redacted);
  const app = await open("../App.tsx", { ...android, network: offline, clipboard: text });
  await app.waitFor("Retry");
  await app.press("Retry");
  await app.waitUntil(() => app.requests().filter((r) => r.url === CATALOG).length === 2);
  await app.press("Get started");
  await app.press("Paste from clipboard");
  await app.waitFor("Test Chief");
  expect(app.shows("Town Hall 14 · #28PYLQGRJ")).toBe(true);
  await app.press("Add profile");
  await app.waitFor("Get notified");
  expect(app.shows("Import complete")).toBe(false);
  // Without the game data the next upgrade has no name.
  expect(app.shows("Next to finish")).toBe(false);
  // The clipboard stays as it was.
  expect(app.clipboard()).toBe(text);
  await app.press("Not now");
  await app.waitFor("Your import is saved. Progress shows here once the game data has downloaded.");
  await app.press("label:Upgrades page");
  await app.waitFor("Your upgrades show here once the game data has downloaded.");
});

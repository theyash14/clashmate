// Saving and restoring a backup. The phone's dialogs are stand-ins and the players are made up.
import { beforeEach, expect, open, test } from "nsh/test";
import { Settings } from "clashmate-core";
import { dir, empty, fresh, offline, save } from "./testing";

const android = { platform: "android", colorScheme: "dark" } as const;
const VILLAGE = { buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3 }] };

beforeEach(() => fresh());

/** A phone whose save dialog keeps the file here, or answers something else. */
function phone(answer: boolean | Error = true) {
  const files: { name: string; data: Uint8Array }[] = [];
  const save = (name: string, _type: string, text: string) => {
    if (answer instanceof Error) throw answer;
    if (answer) files.push({ name, data: new TextEncoder().encode(text) });
    return answer;
  };
  return { files, options: { ...android, network: offline, modules: { "nsh-save": { "SaveFile.save": save } } } };
}

async function settings(options: ReturnType<typeof phone>["options"]) {
  const app = await open("../App.tsx", options);
  await app.press("label:Settings");
  await app.waitFor("Save backup");
  return app;
}

test("a backup brings the profiles to an empty app, and the reminders are asked for", async () => {
  await save({ ...VILLAGE, name: "Chief" });
  await save({ tag: "#28PYLQGRJ", name: "Second", buildings: [{ data: 1000001, lvl: 13 }] });
  Settings.setTheme(dir, "light");
  const { files, options } = phone();
  const old = await settings(options);
  await old.press("Save backup");
  await old.waitFor("Saved");
  expect(/^ClashMate backup \d{4}-\d\d-\d\d\.json$/.test(files[0].name)).toBe(true);

  empty();
  const app = await open("../App.tsx", options);
  app.onPick(() => files);
  await app.press("Restore backup");
  await app.waitFor("Chief");
  expect(app.shows("Second")).toBe(true);
  expect(app.shows("Town Hall 14")).toBe(true);
  expect(app.shows("New profile · 1 import")).toBe(true);
  // Nothing is saved before the player agrees.
  await app.back();
  expect(app.shows("Get started")).toBe(true);
  await app.press("Restore backup");
  await app.waitFor("Chief");
  await app.press("Restore");
  await app.waitFor("Get notified");
  await app.press("Not now");
  // The one that was open.
  await app.waitFor("Second");
  expect(Settings.theme(dir)).toBe("light");
});

test("restoring what is here already has nothing to do", async () => {
  await save({ ...VILLAGE, name: "Chief" });
  const { files, options } = phone();
  const app = await settings(options);
  await app.press("Save backup");
  await app.waitFor("Saved");
  app.onPick(() => files);
  await app.press("Restore backup");
  await app.waitFor("Everything in this backup is already in the app.");
  expect(app.shows("Nothing new")).toBe(true);
  expect(app.shows("Restore")).toBe(false);
  expect(app.shows("Choose another file")).toBe(true);
});

test("a cancelled choice goes back, and another file says what is wrong", async () => {
  await save(VILLAGE);
  const app = await settings(phone().options);
  await app.press("Restore backup");
  await app.waitFor("Save backup");
  app.onPick(() => [{ name: "photo.json", data: new TextEncoder().encode('{"tag":"#P0Y8"}') }]);
  await app.press("Restore backup");
  await app.waitFor("This file isn’t a ClashMate backup.");
  // As strong as the errors of an import: the colour text-high.
  expect(app.spanStyle("text:This file isn’t a ClashMate backup.").color).toBe("#f5f5f6ff");
  // Cancelled now, what was wrong stays.
  app.onPick(() => null);
  await app.press("Choose another file");
  expect(app.shows("This file isn’t a ClashMate backup.")).toBe(true);
});

test("a backup that is cancelled or fails says so", async () => {
  await save(VILLAGE);
  const cancelled = await settings(phone(false).options);
  await cancelled.press("Save backup");
  await cancelled.waitFor("Everything in one private file");
  // The small lines of Settings are quieter than the text of a page: the colour text-low.
  expect(cancelled.spanStyle("text:Everything in one private file").color).toBe("#8a8a91ff");
  const failed = await settings(phone(new Error("disk full")).options);
  await failed.press("Save backup");
  await failed.waitFor("Couldn’t save the backup");
});

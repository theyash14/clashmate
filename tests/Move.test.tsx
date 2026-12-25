// The first start after updating from the Kotlin app. The files it moves are tested in Rust (legacy/tests.rs).
import { beforeEach, expect, open, test } from "nsh/test";
import { fresh, online, save } from "./testing";

beforeEach(() => fresh());

const start = (run: () => void) =>
  open("../App.tsx", { platform: "android", network: online, modules: { "clashmate-nsh-native": { "Move.needed": "yes", "Move.run": run } } });

test("moves the old data, then shows it", async () => {
  await save({ name: "Vega", buildings: [{ data: 1000001, lvl: 14 }] });
  let moved = 0;
  const app = await start(() => void moved++);
  await app.waitFor("Town Hall 14");
  expect(moved).toBe(1);
});

test("a move that fails says that nothing was lost, and can be tried again", async () => {
  await save({ name: "Vega", buildings: [{ data: 1000001, lvl: 14 }] });
  let full = true;
  const app = await start(() => {
    if (full) throw new Error("The disk is full.");
  });
  await app.waitFor("Your saved data couldn’t be updated");
  expect(app.texts().some((t) => t.includes("The disk is full."))).toBe(true);
  expect(app.shows("Nothing was lost. Your profiles and history are still on this phone, unchanged.")).toBe(true);
  expect(app.shows("label:Overview page")).toBe(false);
  full = false;
  await app.press("Try again");
  await app.waitFor("Town Hall 14");
});

test("the app can be used without the old data", async () => {
  const app = await start(() => {
    throw new Error("The disk is full.");
  });
  await app.press("Continue without it for now");
  await app.waitFor("Get started");
});

test("Delete all data says that it takes the old data too", async () => {
  await save({ name: "Vega", buildings: [{ data: 1000001, lvl: 14 }] });
  const app = await start(() => {
    throw new Error("The disk is full.");
  });
  await app.press("Continue without it for now");
  await app.press("label:Settings");
  await app.press("Delete all data");
  await app.waitFor(
    "text:This removes your profile, every saved timer and your full history from this device. It also removes the data of your earlier ClashMate version, which could not be moved yet. It can’t be undone.",
  );
});

// The app's own updates, always from a stand-in of NSH's updater: a test never asks GitHub.
import { Settings } from "clashmate-core";
import { beforeEach, expect, open, test } from "nsh/test";
import manifest from "../nsh.json";
import { dir, fresh, online, save } from "./testing";

const NOTES = "One sentence.\n\n**New**\n- A `first` thing\n- A **second** thing\n";
const OFFER = "label:Update, ClashMate 9.0.0";

type Fakes = { check?: () => unknown; download?: () => unknown; install?: () => unknown; id?: string; width?: number; clock?: { time: number } };

/** The Overview of the real app; `asked` has the calls of the updater. */
async function start({ check = () => ({ version: "9.0.0", notes: NOTES, url: "https://example.com", canInstall: true, shell: false }), download, install, id, width = 412, clock }: Fakes = {}) {
  const asked: string[] = [];
  const app = await open("../App.tsx", {
    platform: "android",
    colorScheme: "dark",
    width,
    ...(clock && { clock }),
    network: online,
    modules: {
      nsh: { appInfo: { id: id ?? "com.theyash.clashmate", name: "ClashMate", version: manifest.version, build: manifest.build, development: false } },
      "nsh/updater": {
        checkForUpdate: async () => (asked.push("check"), await check()),
        downloadUpdate: async () => (asked.push("download"), await download?.()),
        installAndRestart: async () => (asked.push("install"), await install?.()),
      },
    },
  });
  await app.waitFor("Progress");
  return { app, asked };
}

const failing = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

beforeEach(async () => {
  await fresh();
  Settings.setLater(dir, "");
  await save({ buildings: [{ data: 1000001, lvl: 14 }] });
});

test("the Overview's button opens the release notes, and Update there downloads it and opens the installer", async () => {
  const { app, asked } = await start();
  await app.waitFor(OFFER);
  expect(app.shows("ClashMate 9.0.0")).toBe(false);
  await app.press(OFFER);
  // The notes without their Markdown.
  for (const text of ["ClashMate 9.0.0", "One sentence.", "New", "A first thing", "A second thing"]) await app.waitFor(`text:${text}`);
  expect(asked).toEqual(["check"]);
  await app.press("text:Update >> nth=0");
  await app.waitFor("Install");
  expect(asked).toEqual(["check", "download", "install"]);
  // After a "no" in Android's installer it opens again without another download.
  await app.press("text:Install >> nth=0");
  await app.waitUntil(() => asked.length === 4);
  expect(asked[3]).toBe("install");
});

test("an update put off stays away after a restart, but not in the settings", async () => {
  const first = await start();
  await first.app.waitFor(OFFER);
  await first.app.press(OFFER);
  await first.app.press("Later");
  await first.app.waitUntil(() => !first.app.shows(OFFER) && !first.app.shows("ClashMate 9.0.0"));
  const { app, asked } = await start();
  await app.waitUntil(() => asked.length === 1);
  expect(app.shows(OFFER)).toBe(false);
  await app.press("label:Settings");
  await app.press("text:Update");
  await app.waitFor("One sentence.");
  await app.press("text:Update >> nth=0");
  await app.waitFor("Install");
  // The next version shows again.
  const next = await start({ check: () => ({ version: "9.1.0", url: "https://example.com", canInstall: true, shell: false }) });
  await next.app.waitFor("label:Update, ClashMate 9.1.0");
  // Without notes the sheet still installs it.
  await next.app.press("label:Update, ClashMate 9.1.0");
  await next.app.waitFor("ClashMate 9.1.0");
});

test("an app that stays open hears of the version after the one it offers", async () => {
  let version = "9.0.0";
  let up = true;
  const { app, asked } = await start({ check: () => (up ? { version, url: "https://example.com", canInstall: true, shell: false } : failing("offline")()), clock: { time: Date.now() } });
  await app.waitFor(OFFER);
  await app.press(OFFER);
  await app.press("Later");
  await app.waitUntil(() => !app.shows(OFFER));
  const comeBack = async (hours: number) => {
    await app.setLifecycle("background");
    await app.clock!.fastForward(hours * 3_600_000);
    await app.setLifecycle("active");
  };
  version = "9.1.0";
  // Not twice a day.
  await comeBack(2);
  expect(asked).toEqual(["check"]);
  // A check that fails takes nothing away and is made again.
  up = false;
  await comeBack(25);
  await app.waitUntil(() => asked.length === 2);
  up = true;
  await comeBack(0);
  await app.waitFor("label:Update, ClashMate 9.1.0");
});

test("a check in the settings says that the app is up to date, or that it failed", async () => {
  let online = true;
  const { app } = await start({ check: () => (online ? null : failing("offline")()) });
  await app.press("label:Settings");
  // The first one is that of the game data.
  await app.press("text:Check now >> nth=1");
  await app.waitFor(`Version ${manifest.version} · Up to date`);
  online = false;
  await app.press(`Version ${manifest.version} · Up to date`);
  await app.waitFor("Couldn’t check for updates");
});

test("a failed check at the start says nothing", async () => {
  const { app, asked } = await start({ check: failing("offline") });
  await app.waitUntil(() => asked.length === 1);
  await app.press("label:Settings");
  expect(app.shows("Couldn’t check for updates")).toBe(false);
});

test("a download that fails can be tried again, and a missing permission is named", async () => {
  let up = false;
  let allowed = false;
  const { app, asked } = await start({
    download: () => (up ? undefined : failing("offline")()),
    install: () => (allowed ? undefined : failing("ERR_NSH_UPDATE_PERMISSION_REQUIRED")()),
  });
  await app.waitFor(OFFER);
  await app.press(OFFER);
  await app.press("text:Update >> nth=0");
  await app.waitFor("Couldn’t download the update");
  up = true;
  await app.press("Retry >> nth=0");
  await app.waitFor("Android needs your permission to install it");
  allowed = true;
  await app.press("Retry >> nth=0");
  await app.waitFor("Install");
  expect(asked).toEqual(["check", "download", "download", "install", "install"]);
});

test("ClashMate Dev never looks for updates", async () => {
  const { app, asked } = await start({ id: "com.theyash.clashmate.dev" });
  await app.press("label:Settings");
  expect(app.shows(`label:ClashMate, ${manifest.version}`)).toBe(true);
  expect(asked).toEqual([]);
});

test("on a narrow phone the button is only an icon, with the same name", async () => {
  const { app } = await start({ width: 360 });
  await app.waitFor(OFFER);
  expect(app.shows("text:Update")).toBe(false);
  await app.press(OFFER);
  await app.waitFor("One sentence.");
});

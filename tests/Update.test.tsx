// The app's own updates, always from a stand-in of NSH's updater: a test never asks GitHub.
import { Settings } from "clashmate-nsh-native";
import { beforeEach, expect, open, test } from "nsh/test";
import manifest from "../nsh.json";
import { dir, fresh, online, save } from "./testing";

type Fakes = { check?: () => unknown; download?: () => unknown; install?: () => unknown; id?: string };

/** The Overview of the real app; `asked` has the calls of the updater. */
async function start({ check = () => ({ version: "9.0.0", url: "https://example.com", canInstall: true, shell: false }), download, install, id }: Fakes = {}) {
  const asked: string[] = [];
  const app = await open("../App.tsx", {
    platform: "android",
    colorScheme: "dark",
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

test("the Overview offers a new version, downloads it and opens the installer", async () => {
  const { app, asked } = await start();
  await app.waitFor("ClashMate 9.0.0 is available");
  expect(asked).toEqual(["check"]);
  await app.press("Update");
  await app.waitFor("Install");
  expect(asked).toEqual(["check", "download", "install"]);
  // After a "no" in Android's installer it opens again without another download.
  await app.press("Install");
  await app.waitUntil(() => asked.length === 4);
  expect(asked[3]).toBe("install");
});

test("an update put off stays away after a restart, but not in the settings", async () => {
  const first = await start();
  await first.app.waitFor("ClashMate 9.0.0 is available");
  await first.app.press("Later");
  await first.app.waitUntil(() => !first.app.shows("ClashMate 9.0.0 is available"));
  const { app, asked } = await start();
  await app.waitUntil(() => asked.length === 1);
  expect(app.shows("ClashMate 9.0.0 is available")).toBe(false);
  await app.press("label:Settings");
  await app.press("Update");
  await app.waitFor("Install");
  // The next version shows again.
  const next = await start({ check: () => ({ version: "9.1.0", url: "https://example.com", canInstall: true, shell: false }) });
  await next.app.waitFor("ClashMate 9.1.0 is available");
});

test("a check in the settings says that the app is up to date, or that it failed", async () => {
  let online = true;
  const { app } = await start({ check: () => (online ? null : failing("offline")()) });
  await app.press("label:Settings");
  await app.press("text:Check now >> nth=0");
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
  await app.waitFor("Update");
  await app.press("Update");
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

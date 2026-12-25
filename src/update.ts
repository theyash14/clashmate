import { appInfo, signal } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart } from "nsh/updater";
import { Settings } from "clashmate-core";
import { dataDir } from "./data";

// New versions of the app, from its releases on GitHub. The source is in nsh.json, and NSH does the requests: they
// say nothing about the player. Android installs a version only when it has the same key, and only after the player agrees.

const DAY = 24 * 60 * 60 * 1000;

/** Only the real app is on the releases page: ClashMate Dev could not install it. */
export const updates = appInfo().id === "com.theyash.clashmate";

export interface UpdateStatus {
  /** `current`: a check found nothing newer. `downloaded`: Android has asked, or can be asked again. */
  step: "idle" | "checking" | "current" | "downloading" | "downloaded";
  /** The newer version, `null` without one. */
  version: string | null;
  /** What is new in it, from docs/releases. */
  notes: string | null;
  percent: number;
  /** What went wrong last, in a sentence. */
  failure: string | null;
}

const NOTHING: UpdateStatus = { step: "idle", version: null, notes: null, percent: 0, failure: null };
const status = signal<UpdateStatus>(NOTHING);
const later = signal(updates ? Settings.later(dataDir) : "");
let checkedAt = 0;

export const updateStatus = () => status();
/** The Overview shows this update: it was not put off. */
export const updateOffered = () => status().version !== null && status().version !== later();

const busy = () => ["checking", "downloading"].includes(status().step);

/** Looks for a newer version, as the player asked. */
export async function checkUpdate() {
  if (!updates || busy()) return;
  status.set({ ...NOTHING, step: "checking" });
  try {
    const found = await checkForUpdate();
    checkedAt = Date.now();
    status.set(found ? { ...NOTHING, version: found.version, notes: found.notes ?? null } : { ...NOTHING, step: "current" });
  } catch (error) {
    console.warn("The check for a new version failed:", String(error));
    status.set({ ...NOTHING, failure: "Couldn’t check for updates" });
  }
}

/** The same by itself, at most once a day while the app is open. A failure is not worth a word then. */
export async function syncUpdate() {
  if (status().version || Math.abs(Date.now() - checkedAt) < DAY) return;
  await checkUpdate();
  if (!status().version && !busy()) status.set(NOTHING);
}

/** Downloads the update, then opens Android's installer. After that, or a "no" there, only the installer opens again. */
export async function installUpdate() {
  const { version, notes, step } = status();
  if (!version || busy()) return;
  const offer = { ...NOTHING, version, notes };
  try {
    if (step !== "downloaded") {
      status.set({ ...offer, step: "downloading" });
      await downloadUpdate(({ received, total }) => {
        if (total && status().step === "downloading") status.set({ ...status(), percent: Math.floor((100 * received) / total) });
      });
    }
    status.set({ ...offer, step: "downloaded" });
    await installAndRestart();
  } catch (error) {
    console.warn("The update was not installed:", String(error));
    const reason = `${(error as { code?: string }).code} ${error}`;
    if (reason.includes("ERR_NSH_UPDATE_PERMISSION_REQUIRED"))
      status.set({ ...status(), failure: "Android needs your permission to install it" });
    else if (status().step === "downloaded") status.set({ ...offer, failure: "Couldn’t open the installer" });
    else status.set({ ...offer, failure: "Couldn’t download the update" });
  }
}

/** Takes this update off the Overview; the settings still have it, and the next version shows again. */
export function putOff() {
  const { version } = status();
  if (!version) return;
  Settings.setLater(dataDir, version);
  later.set(version);
}

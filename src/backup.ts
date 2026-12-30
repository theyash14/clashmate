import { Picker, setColorScheme, signal } from "nsh";
import { Backup, Settings } from "clashmate-core";
import { SaveFile } from "nsh-save";
import { changed, dataDir, parse, theme } from "./data";

/** What restoring would do, before anything is changed. */
export interface BackupReview {
  token: number;
  /** Unix seconds. */
  madeAt: number;
  /** `imports`: how many it adds. */
  profiles: { tag: string; name: string; townHall: number | null; hallArt: string | null; newProfile: boolean; imports: number }[];
}

const MB = 1024 * 1024;
const LARGEST = 256 * MB;

/** The step of the last backup, `null` before the first and once one was cancelled. */
const step = signal<"saving" | "saved" | "failed" | null>(null);
export const backupStep = () => step();
export const forgetBackup = () => step.set(null);

/** When this phone last saved one, in Unix seconds; 0 when it never did. */
export const lastBackup = () => Settings.backedUp(dataDir);

/** "ClashMate backup 2026-12-26.json", with the device's date. */
function fileName() {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `ClashMate backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
}

/** Saves everything of the player where they choose. The text is private: it goes from Rust to that file only. */
export async function saveBackup() {
  if (step() === "saving") return;
  step.set("saving");
  try {
    const saved = await SaveFile.save(fileName(), "application/json", await Backup.make(dataDir));
    // The file is there, also when its time can't be kept.
    if (saved) Settings.setBackedUp(dataDir, Math.floor(Date.now() / 1000));
    step.set(saved ? "saved" : null);
  } catch {
    step.set("failed");
  }
}

/** Lets the player choose a backup and checks it; `null` when they cancel. Rejects with what is wrong with it. */
export async function pickBackup(onRead: () => void): Promise<BackupReview | null> {
  const [picked] = await Picker.pickFiles({ maxSize: LARGEST });
  if (!picked) return null;
  onRead();
  if (!picked.file) throw new Error("This file isn’t a ClashMate backup.");
  return parse<BackupReview>(await Backup.review(dataDir, await picked.file.text()));
}

export async function restoreBackup(token: number) {
  await Backup.restore(dataDir, token);
  changed();
  setColorScheme(theme());
}
export const discardBackup = () => Backup.discard();

import { signal } from "nsh";
import { Catalog } from "clashmate-nsh-native";
import { changed, dataDir, parse } from "./data";

const URL = "https://clashmate.theyash.xyz/v1/catalog";
const DAY = 24 * 60 * 60;

/** The stored game data, `null` before the first download. */
export interface CatalogStatus {
  version: string;
  etag: string | null;
  /** When the server was last asked, in Unix seconds. */
  checkedAt: number;
  items: number;
}

const read = () => parse<CatalogStatus | null>(Catalog.status(dataDir));
const status = signal(read());
const phase = signal<"idle" | "loading" | "failed">("idle");
export const catalogStatus = () => status();
export const catalogPhase = () => phase();

/**
 * Downloads the game data when there is none or the last check is a day old (`force`: now). It
 * replaces the stored one as a whole; after a failure the stored one stays. Resolves with what a
 * check found, or `null` when there was none, as while another one runs.
 */
export async function syncCatalog(force = false): Promise<"new" | "same" | "failed" | null> {
  const stored = status();
  if (phase() === "loading") return null;
  if (!force && stored && Math.abs(Date.now() / 1000 - stored.checkedAt) < DAY) return null;
  phase.set("loading");
  try {
    const response = await fetch(URL, {
      headers: stored?.etag ? { "If-None-Match": stored.etag } : {},
      signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 304) {
      await Catalog.unchanged(dataDir);
    } else if (response.status === 200) {
      await Catalog.save(dataDir, await response.text(), response.headers.get("etag"));
      changed();
    } else {
      throw new Error(`HTTP ${response.status}`);
    }
    status.set(read());
    phase.set("idle");
    return response.status === 200 ? "new" : "same";
  } catch (error) {
    // Only the public game data's request: nothing of the player is in it.
    console.warn("The game data did not download:", String(error));
    phase.set("failed");
    return "failed";
  }
}

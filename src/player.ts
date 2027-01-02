import { effect, lifecycle, signal, untracked } from "nsh";
import { Official } from "clashmate-core";
import { changed, dataDir, profiles, village } from "./data";

const URL = "https://clashmate.theyash.xyz/v1/players/";
/** How long a try counts when the app comes back; the backend keeps its answers for a while too. */
const AGAIN = 5 * 60 * 1000;

/** The backend's own codes, as its contract lists them. */
const CODES = [
  "INVALID_PLAYER_TAG",
  "PLAYER_NOT_FOUND",
  "COC_API_MAINTENANCE",
  "COC_API_UNAVAILABLE",
  "CATALOG_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

/** Why a refresh failed. `requestId` finds a backend error in its log. */
export type Failure =
  | { kind: "backend"; code: (typeof CODES)[number] | "UNKNOWN"; requestId: string | null }
  | { kind: "offline" | "timeout" | "malformed" | "database" };

interface State {
  loading: boolean;
  failure: Failure | null;
}

const states = signal<Record<string, State>>({});
const IDLE: State = { loading: false, failure: null };
/** The refresh of the profile that is shown. */
export const officialState = () => states()[village()?.tag ?? ""] ?? IDLE;

const running = new Map<string, Promise<void>>();

/** Fetches and saves the official data of a profile. A second call joins the first; a failure keeps what is saved. */
export function refreshOfficial(tag: string): Promise<void> {
  const same = running.get(tag);
  if (same) return same;
  const set = (state: State) => states.update((all) => ({ ...all, [tag]: state }));
  set({ loading: true, failure: null });
  const refresh = fetchOfficial(tag).then((failure) => {
    running.delete(tag);
    // Never the tag, the address or the answer: they are the player's.
    if (failure) {
      console.warn("Official data:", failure.kind === "backend" ? `${failure.code} ${failure.requestId ?? ""}` : failure.kind);
    }
    set({ loading: false, failure });
  });
  running.set(tag, refresh);
  return refresh;
}

async function fetchOfficial(tag: string): Promise<Failure | null> {
  let status: number;
  let body: string;
  try {
    const response = await fetch(URL + encodeURIComponent(tag), { signal: AbortSignal.timeout(30_000) });
    status = response.status;
    body = await response.text();
  } catch (error) {
    return { kind: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "offline" };
  }
  if (status !== 200) return backendFailure(body);
  let saved: string;
  try {
    saved = await Official.save(dataDir, tag, body);
  } catch {
    return { kind: "database" };
  }
  if (saved === "malformed") return { kind: "malformed" };
  changed();
  return null;
}

function backendFailure(body: string): Failure {
  let error: { code?: unknown; requestId?: unknown } | undefined;
  try {
    error = JSON.parse(body)?.error;
  } catch {
    // A proxy's page, for one.
  }
  return {
    kind: "backend",
    code: CODES.find((c) => c === error?.code) ?? "UNKNOWN",
    requestId: typeof error?.requestId === "string" ? error.requestId : null,
  };
}

/** Refreshes the profile that is shown: at the start, for another profile or import, and on a return after a while. */
export function keepOfficial() {
  const tried = new Map<string, { exportedAt: number; at: number }>();
  effect(() => {
    const shown = village();
    // A deleted profile lost its official data too: imported again, it needs them at once.
    const kept = new Set(untracked(profiles).map((p) => p.tag));
    for (const tag of [...tried.keys()]) if (!kept.has(tag)) tried.delete(tag);
    if (lifecycle() !== "active" || !shown) return;
    const last = tried.get(shown.tag);
    const now = Date.now();
    if (last && last.exportedAt === shown.exportedAt && Math.abs(now - last.at) < AGAIN) return;
    tried.set(shown.tag, { exportedAt: shown.exportedAt, at: now });
    // After this run: the refresh writes what the screens read.
    queueMicrotask(() => void refreshOfficial(shown.tag));
  });
}

/** What to say where there are no stats to show. */
export function failureText(failure: Failure): string {
  if (failure.kind === "offline") return "You’re offline.";
  if (failure.kind === "timeout") return "The refresh took too long. Try again.";
  if (failure.kind === "backend") {
    if (failure.code === "PLAYER_NOT_FOUND") return "The game has no player with this tag.";
    if (failure.code === "INVALID_PLAYER_TAG") return "This player tag is not valid.";
    if (failure.code === "COC_API_MAINTENANCE") return "Clash of Clans is in maintenance. Try again later.";
    if (failure.code === "COC_API_UNAVAILABLE") return "Clash of Clans isn’t responding. Try again later.";
  }
  if (failure.kind === "database") return "The official stats could not be saved on this device.";
  return "The official stats could not be loaded.";
}

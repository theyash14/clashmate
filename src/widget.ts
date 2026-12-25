import { effect, lifecycle, signal, untracked } from "nsh";
import { Overview } from "clashmate-nsh-native";
import { Widget } from "nsh-widget";
import { artUrl, dataDir, revision } from "./data";
import { switches } from "./reminders";

/** Gives the home screen widget what to show, at the start, on each return to the app and after every change. */
export function keepWidget() {
  effect(() => {
    revision();
    lifecycle();
    untracked(() => {
      Widget.update(Overview.widget(dataDir), switches().onTime);
      void keepArt();
    });
  });
}

/** What was no picture is not asked for again until the next start. */
const refused = new Set<string>();
let loading = false;

/** Downloads the pictures of the widget's timers once each: the widget itself never goes online. */
async function keepArt() {
  if (loading) return;
  loading = true;
  let kept = false;
  const tried = new Set(refused);
  try {
    // Read again for each one, as the timers can change meanwhile.
    for (;;) {
      const missing: string[] = JSON.parse(Widget.missingArt());
      const path = missing.find((p) => !tried.has(p));
      if (path === undefined) break;
      tried.add(path);
      const response = await fetch(artUrl(path), { signal: AbortSignal.timeout(30_000) });
      if (response.ok && Widget.saveArt(path, new Uint8Array(await response.arrayBuffer()))) kept = true;
      else refused.add(path);
    }
  } catch {
    // Offline: the widget has an icon in its place, and the next change or return tries again.
  } finally {
    loading = false;
  }
  if (kept) Widget.redraw();
}

/** Someone pressed a paste button; the import page takes it from here as soon as it may read the clipboard. */
const asked = signal(false);
export const pasteAsked = () => asked();
export const askPaste = (on = true) => asked.set(on);

/**
 * The link of the widget's paste button; `null` for another link. Any app can send one like it, so only `own`, with the
 * token that the button alone has and that works once, may read the clipboard.
 */
export function pasteLink(url: string): { own: boolean } | null {
  const link = /^clashmate:\/\/paste\/([0-9a-f]{32})$/.exec(url);
  return link && { own: Widget.takePaste(link[1]) };
}

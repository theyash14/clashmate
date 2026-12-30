import { cleanup, computed, effect, untracked } from "nsh";
import { arrangement } from "./arrange";
import { artUrl, figureUrl, listHeroes, listUpgrades, overview, village } from "./data";
import { tab } from "./place";
import { prefetchArtwork } from "./ui/Icon";

/** The page the app opened on comes first. */
const WAIT = 1200;
/** Between two steps, so that none of them holds up a touch. */
const PAUSE = 120;
/** About what a screen shows of a list. */
const ROWS = 10;

/** Loads the artwork of the other pages and the other village while nothing else happens, so that it shows with their text. */
export function loadArtworkAhead() {
  // Fresh data of the same village needs nothing new.
  const of = computed(() => {
    const v = village();
    return v?.catalogReady ? `${v.tag} ${v.builderHall !== null}` : "";
  });
  effect(() => {
    if (!of()) return;
    const villages = untracked(village)?.builderHall === null ? [false] : [false, true];
    const steps = villages.flatMap((builder) => [
      () => listHeroes(builder, arrangement()).heroes.map((h) => h.art && figureUrl(h.art)),
      () => {
        const of = overview(builder);
        const next = (of?.categories ?? []).flatMap((c) => [...c.next.flatMap((u) => [u.art, u.resourceArt]), ...c.costs.map((r) => r.art)]);
        return [...(of?.timers ?? []).map((t) => t.art), ...next].map((art) => art && artUrl(art));
      },
      () => {
        const { rows, progress, walls } = listUpgrades(builder, tab(), "", arrangement());
        const costs = (progress ?? walls)?.costs ?? [];
        return [...rows.slice(0, ROWS).flatMap((u) => [u.art, u.resourceArt]), ...costs.map((c) => c.art)].map((art) => art && artUrl(art));
      },
    ]);
    let timer = setTimeout(function next() {
      for (const url of untracked(steps.shift()!)) if (url) prefetchArtwork(url);
      if (steps.length) timer = setTimeout(next, PAUSE);
    }, WAIT);
    cleanup(() => clearTimeout(timer));
  });
}

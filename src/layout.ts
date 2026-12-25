import { computed, fontScale, safeArea, windowSize } from "nsh";
import { GUTTER } from "./theme";

// Android's width classes: compact below 600dp, medium below 840dp, then expanded.

const MEDIUM = 600;
const EXPANDED = 840;
/** The navigation rail that takes the place of the bar. */
export const RAIL = 80;

/** The width between the camera cutouts and system bars at the sides, which `App.tsx` keeps clear. */
const width = computed(() => windowSize().width - safeArea().left - safeArea().right);

/** Whether the navigation is a rail beside the page rather than a bar below it. */
export const railed = computed(() => width() >= MEDIUM);
/** What a page of `HomeScreen` has beside the rail. */
const pageWidth = computed(() => width() - (railed() ? RAIL : 0));

/** Whether a page of `HomeScreen` has room for two columns. */
export const twoColumns = computed(() => pageWidth() >= EXPANDED);
/** How many heroes stand in a row. */
export const heroColumns = computed(() => (pageWidth() >= EXPANDED ? 4 : pageWidth() >= MEDIUM ? 3 : 2));

/** Whether the window is so low, as a phone on its side, that what is only for looks takes too much of it. */
export const low = computed(() => windowSize().height < 480);

/** Whether the text is so large that what stands side by side needs more than one line. */
export const largeText = computed(() => fontScale() >= 1.5);

/** Whether a top bar has no room for a word beside its icons and title. */
export const narrow = computed(() => width() < 400);

/** A sheet is at most this wide, in the middle of the screen. */
const SHEET = 640;
export const sheetMargin = computed(() => Math.max(0, (windowSize().width - SHEET) / 2));

/** The space at both sides of a page that is at most `most` wide, in the middle of a wider screen. */
const side = (available: number, most: number) => GUTTER + Math.max(0, (available - most) / 2);
/**
 * For a page of `HomeScreen`, its title included. Without room for two columns, as on a phone on its side, all pages have
 * one width and nothing moves from page to page; from there each is at most `most` wide.
 */
export const pageGutter = (most: number) => side(pageWidth(), twoColumns() ? most : 720);
/** For a page over the others, which has no rail. */
export const gutter = (most: number) => side(width(), most);

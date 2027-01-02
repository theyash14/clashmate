import { computed, reduceMotion, token } from "nsh";
import Geist from "../../assets/fonts/Geist-Regular.ttf";
import "../../assets/fonts/Geist-SemiBold.ttf";
import "../../assets/fonts/Geist-Bold.ttf";

// The type and shapes of ClashMate's Elyx design; its colours are in theme.json, light and dark.

/** The palette of the system's appearance: read it inside a binding, so that it follows a change. */
export const colors = computed(() => ({
  background: token("background"),
  surface1: token("surface-1"),
  surface2: token("surface-2"),
  surface3: token("surface-3"),
  textHigh: token("text-high"),
  textMedium: token("text-medium"),
  textLow: token("text-low"),
  outline: token("outline"),
  outlineSubtle: token("outline-subtle"),
  accent: token("accent"),
  onAccent: token("on-accent"),
  accentContainer: token("accent-container"),
  onAccentContainer: token("on-accent-container"),
  upgrading: token("upgrading"),
  upgradingContainer: token("upgrading-container"),
  ready: token("ready"),
  readyContainer: token("ready-container"),
  error: token("error"),
  errorContainer: token("error-container"),
  onError: token("on-error"),
  inverseSurface: token("inverse-surface"),
  inverseText: token("inverse-text"),
  inverseAccent: token("inverse-accent"),
  scrim: token("scrim"),
  /** Under the pictures of spells, which fade out into a dark page. */
  artGround: token("art-ground"),
  /** The fine line inside a part of the glass ring. */
  shine: token("shine"),
  /** The glass bar: what is laid over the page behind it, thin enough to see the page and dense enough for the icons over anything. */
  glass: token("glass"),
  glassEdge: token("glass-edge"),
  glassSelected: token("glass-selected"),
  glassText: token("glass-text"),
  /** A soft edge around the names, which need more contrast than the icons. */
  glassHalo: token("glass-halo"),
  glassShadow: token("glass-shadow"),
  /** The resource most spent on defenses, army and heroes: gold, elixir and dark elixir. `light` is for its edges. None of them means a state. */
  chart: [
    { base: token("chart-1"), light: token("chart-1-light") },
    { base: token("chart-2"), light: token("chart-2-light") },
    { base: token("chart-3"), light: token("chart-3-light") },
  ],
}));

/** The colour of a tab's levels: that of the Overview's chart where it has one. */
export function tabColor(tab: string): string {
  const at = ["defenses", "army", "heroes"].indexOf(tab);
  return at < 0 ? colors().accent : colors().chart[at].base;
}

const text = (fontSize: number, lineHeight: number, fontWeight: 400 | 600 | 700) => ({
  fontFamily: Geist,
  fontSize,
  lineHeight,
  fontWeight,
});
const numeral = (fontSize: number, lineHeight: number) => ({
  ...text(fontSize, lineHeight, 700),
  fontVariant: ["tabular-nums" as const],
});

const figures = (fontSize: number, lineHeight: number) => ({
  ...text(fontSize, lineHeight, 400),
  fontVariant: ["tabular-nums" as const],
});
/** Large and light, for what a page or sheet is about; its figures keep their width. */
const large = (fontSize: number, lineHeight: number) => ({
  ...figures(fontSize, lineHeight),
  letterSpacing: -0.36,
});

export const type = {
  /** What an import added up to. */
  result: large(60, 72),
  /** How far a tab of Upgrades is. */
  summary: large(48, 52),
  /** The levels gained, in the History. */
  levels: large(44, 54),
  /** The name of the app, at its first start. */
  welcome: text(40, 48, 600),
  displaySmall: { ...numeral(36, 44), letterSpacing: -0.36 },
  /** The level or time of a sheet or card. */
  displaySmallLight: large(36, 44),
  headlineLarge: text(32, 40, 600),
  /** The percentage in the ring. */
  headlineLargeLight: text(32, 40, 400),
  headlineMedium: text(28, 36, 600),
  headlineSmall: text(24, 32, 600),
  /** A figure with its name below it. */
  headlineSmallLight: figures(24, 32),
  titleLarge: text(22, 28, 600),
  titleMedium: text(16, 24, 600),
  titleSmall: text(14, 20, 600),
  bodyLarge: text(16, 24, 400),
  bodyMedium: text(14, 20, 400),
  bodySmall: text(12, 16, 400),
  labelLarge: text(14, 20, 600),
  labelMedium: text(12, 16, 600),
  numeralMedium: numeral(16, 24),
  /** A figure in a sentence, or with a stronger one beside it. */
  numeralLarge: figures(16, 24),
  numeralText: figures(14, 20),
  numeralCaption: figures(12, 16),
  numeralBody: numeral(14, 20),
  numeralSmall: numeral(12, 16),
};

/** Pills (`full`) are for buttons, chips and round marks only. What lies in a rounded box takes the next smaller one. */
export const radius = { xs: 3, sm: 8, md: 10, lg: 12, xl: 20, full: 999 };
/** A row inside a card or sheet that can be pressed: its ripple is rounded and reaches a little past the content. */
export const pressRow = { marginHorizontal: -8, paddingHorizontal: 8, borderRadius: radius.lg };
/** The line above a row, for all rows but the first. */
export const divider = (shown = true) => ({ borderTopWidth: shown ? 1 : 0, borderColor: colors().outlineSubtle });
/** What `android` takes for a press on a card or a row; nothing where a press does nothing. */
export const ripple = (pressable = true) => ({ ripple: pressable ? { color: colors().surface3 } : undefined });
/** How a change of `property` moves: short, and at once when the player asked Android for less motion. */
export const motion = (property: "transform" | "colors" | "transform, opacity", duration = 180) => ({
  transitionProperty: property,
  transitionDuration: reduceMotion() ? 0 : duration,
  transitionTimingFunction: "ease-out" as const,
});
/** How long the mark of a choice slides to another one, in milliseconds. */
export const SLIDE = 260;
export const sliding = () => ({ ...motion("transform", SLIDE), transitionTimingFunction: "cubic-bezier(0.2, 0, 0, 1)" as const });
/** What a button or a card does under the finger. */
export const PRESSED = { scale: 0.96 };
export const CARD_PRESSED = { scale: 0.98 };
export const pressing = () => motion("transform, opacity", 130);
/** The change to green when a timer finishes: seen, but together with the builders that it frees. Not in a list, which reuses its rows for other items. */
export const finishing = () => motion("colors", 250);
/** The space at the sides of a phone screen. */
export const GUTTER = 24;

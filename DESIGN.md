# Design in code

How the app keeps to NSH's [design guides](https://nsh.dev/docs/design-guides/) and
[coding guides](https://nsh.dev/docs/coding-guides/). What the screens look like is decided in the Elyx project
`../clashmate-design`; [docs/architecture.md](docs/architecture.md#design) says where the app differs from it.

## Tokens

| What | Where |
| --- | --- |
| Colours, light and dark | `theme.json`, read as `colors()` from `src/ui/theme.ts` |
| Text styles, corners, spaces at the sides | `type`, `radius` and `GUTTER` in `src/ui/theme.ts` |
| Times and curves | `motion`, `sliding`, `pressing` and `finishing` in `src/ui/theme.ts`; `SETTLE`, `createFade` and `smoothly` in `src/ui/motion.ts` |
| Widths for larger screens | `src/ui/layout.ts` |

A screen names a token, never a colour, a text size or a corner. When none fits, add one with a name that says what it is for.

## Controls

`src/ui/` holds the app's own controls, one file for each kind. Each one wraps its counterpart in `nsh/base`, which brings
the role, the keyboard and what a screen reader hears; the look comes from here. Screens take controls only from `src/ui/`.
A caller gives a control what it says and does, and rows the layout of their content, but no colours or sizes. A look that is
missing becomes a property of the control.

| For | Take |
| --- | --- |
| A button | `Action`, `TextAction`, `IconButton`, `PillButton` |
| A row or card that can be pressed | `PressRow`, `ListRow` when only some can be, `PressCard` |
| One of a few | `Choices`, or `RadioGroup` with `RadioRow` in a sheet |
| Several of a few | `CheckChip` |
| A filter or a part of a page | `FilterChip`, `PartChip` |
| The village, the tabs of a page, the pages | `VillageSwitch`, `ScrollTabs`, `Navigation` |
| A setting | `Group` with `SettingRow` and `SwitchRow` |
| Text or a number to type | `SearchInput`, `NumberField` |
| What lies over a page | `Panel`, `DeleteDialog`, `MoreMenu`, `Snackbar` |

On purpose not a control of `nsh/base`:

- The mark of a choice, a tab or a page slides on a curve that stops at its end; NSH's own indicator is a spring and goes past it.
- What still acts when it is chosen already (`NumberTile`, `PartChip`, the profiles) is a `Button` with the role of a radio button:
  a `Radio` reports nothing then.
- "Start timer" in a row of upgrades is an image that can be pressed, so that a long list has no view more for each row.
- The ring needs to know where it was pressed, which a `Button` does not say. The rows below it do the same for a screen reader.

## Motion

With animations off in Android each of these is there at once, without the way to it.

| Change | Motion | With |
| --- | --- | --- |
| Another page, village or tab | The mark slides, 260 ms | `sliding` |
| What depends on the village, tab or part | Fades in, 220 ms | `createFade` |
| Another page of the bar | Fades in, 150 ms | animated value in `HomeScreen.tsx` |
| Finger on a button or card | Gives way, 130 ms; rows have only Android's ripple | `pressing`, `PRESSED`, `CARD_PRESSED` |
| A switch | The thumb slides, 180 ms | `motion` |
| A bar that grows | Slides, 180 ms or what the page asks for | `Bar` with `moves` |
| A sheet that shows something else | Slides to its height, 240 ms; the content fades in | `smoothly`, `PanelContent` |
| A part of the progress opens or closes | The rest slides to its place, 240 ms; the page glides to it | `smoothly`, `OverviewScreen.tsx` |
| A timer ends on its page | Turns green in its place, 250 ms, then moves to the ready ones | `finishing`, `smoothly` |
| The ring, for each village | Draws itself, 900 ms | `GlassRing.tsx` |
| Another part of the ring is picked | The others grow dim, 200 ms | `ProgressChart.tsx` |
| The History opens | Its line draws itself | `LevelsLine.tsx` |
| An import is saved | Picture and level change, then the bar grows, in under a second | `ImportScreen.tsx` |
| A message comes or goes | Fades and slides, 200 ms | `Snackbar` |

Rows that a list reuses never animate on their own: they would move while scrolling.

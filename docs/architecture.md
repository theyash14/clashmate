# Architecture

## Where things are

```text
App.tsx                      the entry: moves the Kotlin app's data first, then opens the pages
src/                         the screens, their rows and sheets, and access to data
  HomeScreen.tsx             the navigation bar, or rail, with Overview, Upgrades, Heroes and Timers
  data.ts                    reads from Rust, with types and text formats; changed() makes the screens read again
  catalog.ts, player.ts      the network: game data and official data
  update.ts, UpdateSheet.tsx  new versions of the app, with NSH's updater; their button on the Overview and the sheet it opens
  backup.ts, RestoreScreen.tsx  saves a backup where the player chooses; reads, reviews and restores one
  reminders.ts               schedules what the timers ask for
  widget.ts                  gives the home screen widget its plan and pictures; its paste link
  place.ts                   the page and filters shown, to reopen them after Android closed the app
  arrange.tsx                sorting and filtering
  sheet.tsx, timers.ts       the sheet of an upgrade; starting and removing timers, with the message that takes it back
  clock.ts                   the time each second, and reading again when a timer or boost ends
  FirstRunScreen.tsx         the first start: the welcome, how to copy the export, and the reminders after the first import
  FocusCard.tsx              the one large card of a page
  PotionStrip.tsx            the potions that run and the Clock Tower, on Timers; the Overview's row about the Gold Pass
  EventsPart.tsx             the game's regular events, on Timers
  SheetHead.tsx              the top of an upgrade's or timer's sheet and of an import: name, level, picture and facts
  ProgressChart.tsx          the progress of the Overview: its ring, the rows that name the parts, and what a picked part still needs
  LevelsLine.tsx             the line of History: the levels gained since the first import, and what a finger on it reads
  GlassRing.tsx              draws that ring on a canvas, as parts of lit and dim glass
  ui/                        the shared controls, on those of nsh/base (DESIGN.md); screens take them only from here
    theme.ts, layout.ts, motion.ts  colours, text styles and corners; widths for larger screens; fades and slides
    CollapsingHeader.tsx, RefreshIndicator.tsx  a header that folds away; pull to refresh (both after shadcn-nsh, MIT)
theme.json                   the design's colours, light and dark
assets/                      the Geist fonts, the launcher icon, in brand/ the logos and the pictures of the launch screen, and in art/ the pictures of the game that ClashKing's server lacks or that need another cut, and the Gold Pass
ext/clashmate-core/          Rust: data and rules
  src/upgrades.rs            what TSX can call
  src/import.rs, player.rs   checks an export; saves it
  src/backup.rs              the text of a backup, its checks and what restoring adds
  src/catalog.rs, official.rs  check and save the game data and the official data
  src/boosts.rs, potions.rs  the Gold Pass's boosts; the potions that run and when an upgrade is over with them
  src/village.rs             joins an import to the game data: rows, limits, locks, queues; overview.rs has the progress
  src/history.rs             imports, the upgrades between them, and the levels gained
  src/reminders.rs           which timers get a notification, and when the Clock Tower has one
  src/events.rs              when the game's regular events are, and their notifications
  src/db.rs, legacy.rs       the database and its versions; the move from the Kotlin app
modules/nsh-alarms/          Rust and Java around Android's AlarmManager
modules/nsh-save/            Android's dialog to save a file, in Rust alone
modules/nsh-widget/          the home screen widget: Rust, Java and Android layouts (docs/widget.md)
tests/                       screen tests
tools/                       the release script and the license list
nsh.json                     version, build number and settings, with ClashMate Dev's ID
```

## How a screen gets its data

A screen calls a function in `src/data.ts`, which calls Rust and gets JSON text back. `revision()` in it is a signal:
whatever changes data calls `changed()`, and every screen that has read it reads again. NSH components run once, and only
what reads a signal in JSX or a closure is updated.

History, Settings, licenses and import open above the navigation bar's pages, on the stack in
`App.tsx`. After Android closed the app, it opens where it was for half an hour. An open sheet, a search or an import does
not come back; the text of an import is private and is not kept for that.

## Design

The design is the Elyx project `../clashmate-design`; read it with the `elyx` CLI. It has phone screens only. From 600dp
the navigation is a rail, pages keep a largest width, which is one for all until there is room for two columns (`src/ui/layout.ts`). Sheets are at most
640dp wide.

Text follows Android's size up to 200%. Only the labels of the navigation bar and the numbers in the rings stop at 130%
and 120%, as they have no room; a screen reader has both in full. With animations off in Android, the switches stop
moving; NSH's own sheets, dialogs and messages were not checked for that.

The navigation bar is glass and floats over the pages, which scroll under it (`Glass` in `src/ui/Navigation.tsx`). It is NSH's own clear
glass from Android 13, a blur on Android 12 and solid before that. The colour laid over the glass is thin, so that the page shows
through; the names have a soft edge around them so that they can be read over anything, and a test keeps it so. What ends a page, or floats there, stays `pageBottom()` above the edge.

Motion is short and says something, mostly in 150 to 250 ms (`src/ui/motion.ts`, and the times in `src/ui/theme.ts`). [DESIGN.md](../DESIGN.md#motion) lists all of it; in short:

- One mark slides between the pages of the bar, the villages and the tabs of Upgrades. What depends on it fades in.
- Buttons and cards give way under the finger. Rows of a list have only Android's ripple.
- After an import the picture and level of the greatest upgrade change from the old to the new, then the bar grows. All of it
  takes under a second and holds up no press.
- A sheet that changes what it shows slides to its new height, and shows the new content from the first frame (`smoothly`, `PanelContent`).
- A timer that ends while its page is open turns green in its place, then moves to the ready ones.
- The ring draws itself in for each village (`GlassRing.tsx`), and its other parts grow dim when one is picked. The line of
  History draws itself when its page opens.

Rows that a list reuses never animate on their own, as they would move while scrolling. With animations off in Android all of it
is at once: transitions, animated values and layout animations each have to look at `reduceMotion` for that.

`ahead.ts` loads the artwork of the other pages and the other village shortly after the start, the resources' too, so that it shows with their text.

On purpose not as designed: values the data does not have are left out or replaced by true ones (clan role, when an
upgrade began, storage size).

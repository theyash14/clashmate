# Home screen widget

One widget, "Timers". It starts at 4 × 2 cells, can shrink to one row or get wider, and shows the profile that is open in the app.

| Size | Shows |
|---|---|
| 4 × 2 | The builders, and the timers that end next, a line each: three timers, or four where the cells are higher |
| 4 × 2 with fewer timers | In the free rows the shortest upgrades a builder could start, with how long they take; none while every builder is busy |
| 4 × 1 | The timer that ends next and how many Home Village builders are free; without timers only the builders |

Before 1.8.0 the widget could have other sizes, and one that is placed keeps its size. A narrow one shows the name and time
of the next timer, a higher one more timers.

The timers are those of both villages in the order they end, so finished ones come first and stay as Ready until the next
import, as in the app. Without a profile the whole widget is a paste button.

## Who does what

- **Rust decides.** `Overview.widget` (`WidgetPlan` in `village/overview.rs`) gives the builders, the timers and the shortest upgrades as JSON. Because
  the widget changes while the app is closed, the plan says ahead how many builders are busy until when.
- **`src/widget.ts` hands it over**, at the start, on each return to the app and after every change. When the last profile is
  deleted the plan is `null`, and the module deletes what it had kept, pictures too.
- **`modules/nsh-widget` draws.** Its Java keeps the plan in the app's own storage and draws from it alone. It knows no rule
  of the game and has no network.

The plan has no player tag and no name of a profile.

The module is an Android library (`java/out/nsh-widget.aar`) with its layouts, colours and manifest entries. After a change in
`modules/nsh-widget/java`, run `modules/nsh-widget/build-aar.ps1` and commit the library too.

## Look

The layout follows from the width and height, and from Android's text size: larger text means fewer rows. Where a name would be cut,
its levels are left out. The rows are lower than the
48dp a finger needs, so the list is one button. After
a change of the text size the old layout stays until the next drawing, as Android doesn't tell a widget. The colours are
those of `theme.json`, written down again as Android resources because the home screen draws the widget; a Rust test
compares them. They follow the system's light and dark, also when the app has an appearance of its own. Widgets can't
load fonts, so the text is in the system's, not in Geist. The corners are Android's own from version 12 on, before that 24dp.

A widget can hold only a few kinds of views, which Android's documentation of `RemoteViews` lists. A plain `<View>` is
none of them: with one, the home screen shows an error in place of the widget. The home screen also keeps the state of
views by their ID when it draws them again, as in a new theme. The layouts share theirs, so a bar would need
`saveEnabled="false"` to not get the length of another one. And it draws over the last views where the layout is the same, so
`Draw.java` sets everything each time, also what is hidden or empty.

`src/widget.ts` downloads each picture once, from the same host as all others. The module keeps it at 160 pixels at most
and deletes it once the plan has it no more. Until it is there, an icon stands in its place.

## Time

Under a day, Android itself counts down. Above, the text is "3d 4h". One alarm draws the widget again at what comes first:

| When | Why |
|---|---|
| The next timer ends | Ready, and a builder is free. In the very second; without exact alarms, within a minute of someone looking |
| A long timer loses an hour or drops below a day | The text, or the change to a countdown |

The alarm never wakes the phone; one that is due comes once the phone is awake. There is none without a widget or a running
timer. The widget is also drawn again after a restart, an update of the app, and a change of the clock or time zone.
The reminders have alarms of their own ([reminders.md](reminders.md)).

## What a tap does

The list and the builders open Timers. The single timer of a low or narrow widget opens Timers at it (`clashmate://timers/<timer>`).

The paste button opens the import page, which reads the clipboard at once and shows the review. Only the player saves it.
A review that is open already stays, whatever is tapped; a saved import gives way.

Any app can send a `clashmate://` link, and none of them may make ClashMate read the clipboard. So the button's link has a
random token that only the module knows (`clashmate://paste/<token>`). It works once, then the button gets another. With a
wrong or used one the page opens and waits for a press on Paste. Android gives the clipboard only to the app in front, so
after a cold start the page waits until it is (`pasteAsked`).

## Looking at it

Tests cover the plan, the pictures and the links, but not the drawing. For that, use an emulator with its network off and
made-up data ([testing.md](testing.md)): both sizes and a narrow one in light and dark, no, one and many timers, large text, a timer that ends while the app is
closed, a restart, and the paste button with the app open and closed.

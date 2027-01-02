# Timers and reminders

## Timers

A timer ends at the export's time plus its seconds, or earlier while a potion runs ([data.md](data.md#potions)). This was checked with two exports taken a day apart; their redacted
copies are test fixtures. Timers come from the newest import of a profile, or are started in the app. One whose level the
official data already has, after a book or gems, goes, and its reminder with it.

A finished timer shows as Ready until the next import, in Timers and as the state of its upgrade, which isn't offered again
meanwhile. One started in the app goes then too, as an export from after its end says what became of the upgrade. It stays in the
database, because the history takes its time from it.

## Which notification comes

`reminders.rs` decides, with at most one for each deadline:

| | Notification |
|---|---|
| The timer's own reminder is on, and "Timer finished" too | "Upgrade complete" |
| Otherwise, when "Builder free" is on and the upgrade takes a builder | "A builder is free" |
| Otherwise, when "Laboratory or Pet House free" is on and the upgrade is one of theirs | "The Laboratory is free", or the Star Laboratory or Pet House |
| Otherwise | none |

Two more don't come from a timer. "Clock Tower ready" is for the moment that the newest export gives ([data.md](data.md#potions)). Each
event of the game has its own reminder in its sheet, off until the player turns it on ([data.md](data.md#events)); the plan has
the next two of each, as the app may not be opened in between. Their IDs are far above those of the timers.

A timer's own reminder is off until the player turns it on, when starting the timer or later. The switches in Settings are on from
the start, but nothing shows until Android allows notifications. The app asks for that
when a reminder is turned on. Until then the settings show "Turn on notifications" first, and the switches wait, shown as off.

A press on a notification opens the app with the link `clashmate://timers/<timer>`, which shows Timers in that timer's
profile and village (`follow` in `src/place.ts`). Any app can send such a link, so it only ever shows a page. A review of
an import stays open over it. Removing a timer takes its notification away too.

All reminders are in one group of the app's own, with a silent head that Android needs for it. Without a group, Android 16
puts them in one itself while an older one still shows, and then the new one makes no sound.

## Alarms

`src/reminders.ts` gives the whole plan to `nsh-alarms` at the start, on each return to the app and after every change. The
module sets the alarms again after a restart, an update of the app, and a change of the clock or time zone.

Each reminder has two alarms, one with a window of ten minutes and one that also works while the phone sleeps. The first
to come shows the notification and removes the other.

| Android's exact alarms | Seen on Yash's phone |
|---|---|
| Not allowed | 2 seconds to 14 minutes late; Android can hold one for up to an hour to save battery |
| Allowed | In the very second, with the phone awake |

Every reminder asks for the exact time. From Android 13 the app has that from its installation, with `USE_EXACT_ALARM`. Android
12 has the "Alarms & reminders" access for it (`SCHEDULE_EXACT_ALARM`), on until the player takes it back; then reminders still
come, but late, and the settings show a row that leads there.

Google Play takes `USE_EXACT_ALARM` only from alarm clocks and calendars. A version for it would need `SCHEDULE_EXACT_ALARM`
for all versions of Android, which is off at first from Android 14: the row then shows there too.

## After an update from the Kotlin app

Android keeps the alarms of the old app, but the class they start is gone. `OldAlarms.java` sets them again right after the
update, before the app is opened. The first opening replaces them with the app's own.

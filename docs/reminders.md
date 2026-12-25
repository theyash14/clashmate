# Timers and reminders

## Timers

A timer ends at the export's time plus its seconds. This was checked with two exports taken a day apart; their redacted
copies are test fixtures. Timers come from the newest import of a profile, or are started in the app. One whose level the
official data already has, after a book or gems, goes, and its reminder with it.

A finished timer shows as Ready until the next import.

## Which notification comes

`reminders.rs` decides, with at most one for each deadline:

| | Notification |
|---|---|
| The timer's own reminder is on, and "Timer finished" too | "Upgrade complete" |
| Otherwise, when "Builder free" is on and the upgrade takes a builder | "A builder is free" |
| Otherwise | none |

A timer's own reminder is off until the player turns it on, when starting the timer or later. Laboratory and Pet House upgrades take no builder, so they need
it. Both switches in Settings are on from the start, but nothing shows until Android allows notifications, which the app
asks for when a reminder is turned on.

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

| On-time reminders | Seen on Yash's phone |
|---|---|
| Off, as at first | 2 seconds to 14 minutes late; Android can hold one for up to an hour to save battery |
| On | In the very second, with the phone awake |

On-time reminders needs Android's "Alarms & reminders" access, which only the player can give. Without it, or once it is
taken back, reminders come as if the option were off.

## After an update from the Kotlin app

Android keeps the alarms of the old app, but the class they start is gone. `OldAlarms.java` sets them again right after the
update, before the app is opened. The first opening replaces them with the app's own.

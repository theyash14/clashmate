import { effect, lifecycle, Notifications, signal, untracked } from "nsh";
import { AppSettings } from "nsh/mobile";
import { Reminders } from "clashmate-core";
import { Alarms } from "nsh-alarms";
import { changed, dataDir, parse, revision } from "./data";
import { attempt } from "./ui/Snackbar";

export type SwitchKey =
  | "timer_finished"
  | "builder_free"
  | "lab_free"
  | "clock_tower"
  | "event_raid_weekend"
  | "event_clan_games"
  | "event_war_league"
  | "event_season";

/** Those for all timers and the Clock Tower, on until turned off. */
export const switches = () => {
  revision();
  return parse<{ timerFinished: boolean; builderFree: boolean; labFree: boolean; clockTower: boolean }>(Reminders.switches(dataDir));
};

const android = { allowed: signal(Alarms.notificationsEnabled()), exact: signal(Alarms.canScheduleExact()) };

/** Whether Android shows the app's notifications; read again on each return to the app. */
export const allowed = () => android.allowed();

/** Whether Android lets the app keep to the exact time, as it does unless the player took that back on Android 12. */
export const exactAllowed = () => android.exact();

/**
 * Asks for the permission if a reminder is being turned on. Android shows its prompt only the
 * first times; after that only its settings can allow notifications.
 */
export async function permitted(on: boolean): Promise<boolean> {
  if (on) android.allowed.set((await Notifications.requestPermission()) === "granted");
  return !on || allowed();
}

/** For a press on "Turn on notifications": Android's prompt or, once that was refused, its settings. */
export async function allowNotifications() {
  if ((await Notifications.permission()) === "default") await permitted(true);
  else AppSettings.open();
}

function check(error: string) {
  if (error) throw new Error(error);
  changed();
}

/** Resolves with `false` when notifications are not allowed, which leaves the reminder off. */
export async function setReminder(timer: number, on: boolean): Promise<boolean> {
  if (!(await permitted(on))) return false;
  attempt("The reminder could not be changed.", () => check(Reminders.set(dataDir, timer, on)));
  return true;
}

export async function setSwitch(key: SwitchKey, on: boolean): Promise<boolean> {
  if (!(await permitted(on))) return false;
  check(Reminders.setSwitch(dataDir, key, on));
  return true;
}

export const openExactSettings = () => Alarms.openExactSettings();

/** Schedules what the timers ask for, at the start, on each return to the app and after every change. */
export function keepReminders() {
  effect(() => {
    revision();
    lifecycle();
    untracked(() => {
      android.allowed.set(Alarms.notificationsEnabled());
      android.exact.set(Alarms.canScheduleExact());
      Alarms.sync(Reminders.plan(dataDir), true);
    });
  });
}

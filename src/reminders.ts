import { effect, lifecycle, Notifications, signal, untracked } from "nsh";
import { Reminders } from "clashmate-nsh-native";
import { Alarms } from "nsh-alarms";
import { changed, dataDir, parse, revision } from "./data";
import { attempt } from "./Snackbar";

export type SwitchKey = "timer_finished" | "builder_free";

/** "Timer finished" and "Builder free", on until turned off, and "On-time reminders", off until turned on. */
export const switches = () => {
  revision();
  return parse<{ timerFinished: boolean; builderFree: boolean; onTime: boolean }>(Reminders.switches(dataDir));
};

/** Whether Android shows the app's notifications; read again on each return to the app. */
export const allowed = signal(Alarms.notificationsEnabled());

/** Whether Android lets the app keep to the exact time; read again on each return to the app. */
export const exactAllowed = signal(Alarms.canScheduleExact());

/**
 * Asks for the permission if a reminder is being turned on. Android shows its prompt only the
 * first times; after that only its settings can allow notifications.
 */
export async function permitted(on: boolean): Promise<boolean> {
  if (on) allowed.set((await Notifications.requestPermission()) === "granted");
  return !on || allowed();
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

/** Works without the access too: reminders stay inexact until Android has it. */
export const setOnTime = (on: boolean) => check(Reminders.setSwitch(dataDir, "on_time", on));
export const openExactSettings = () => Alarms.openExactSettings();

/** Schedules what the timers ask for, at the start, on each return to the app and after every change. */
export function keepReminders() {
  effect(() => {
    revision();
    lifecycle();
    untracked(() => {
      allowed.set(Alarms.notificationsEnabled());
      exactAllowed.set(Alarms.canScheduleExact());
      Alarms.sync(Reminders.plan(dataDir), switches().onTime);
    });
  });
}

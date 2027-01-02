import { Alarms } from "nsh-alarms";
import { removeTimer, startTimer, type Upgrade } from "./data";
import { attempt, say } from "./ui/Snackbar";

/** Removes a timer, and its notification if that still shows. */
export const removed = (id: string) =>
  attempt("The timer could not be removed.", () => {
    removeTimer(id);
    Alarms.dismiss(Number(id.split("t")[1]));
  });

/** Starts a timer with the seconds that are left, and offers to take it back. */
export function started(item: Upgrade, left: number, remind: boolean) {
  const id = attempt("The timer could not be saved.", () => startTimer(item.id, left, remind) ?? "");
  // Fresh data can have changed the upgrade while its time was set.
  if (id === "") say({ text: `${item.name} can’t have a timer now` });
  else if (id !== null) say({ text: `Timer started for ${item.name}`, action: { label: "Undo", run: () => removed(id) } });
}

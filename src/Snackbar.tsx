import { effect, reduceMotion, safeArea, signal, Text, untracked, View } from "nsh";
import { Toast } from "nsh/base";
import { Alarms } from "nsh-alarms";
import { removeTimer, startTimer, type Upgrade } from "./data";
import { railed } from "./layout";
import { colors, radius, type } from "./theme";

const SECONDS = 8;
/** How long its way out takes, in milliseconds, as `duration-200` below. */
const LEAVES = 200;

interface Message {
  text: string;
  action: string | null;
  run: () => void;
}

const message = signal<Message | null>(null);
/** The message leaves the screen and can no longer be pressed. */
const leaving = signal(false);

function show(next: Message) {
  leaving.set(false);
  message.set(next);
}

/** Says that a timer started, and takes it back on request. */
function timerStarted(item: Upgrade, undo: string | null) {
  if (undo !== null) show({ text: `Timer started for ${item.name}`, action: "Undo", run: () => removed(undo) });
}

/** Says that the saved stats stay, and offers another try. It never takes the place of an Undo. */
export function refreshFailed(retry: () => void) {
  if (untracked(leaving) || untracked(message)?.action !== "Undo") show({ text: "Couldn’t refresh official stats", action: "Retry", run: retry });
}

/** Runs `change`; when it could not be saved nothing changed, and this says so. */
export function attempt<T>(failure: string, change: () => T): T | null {
  try {
    return change();
  } catch {
    show({ text: failure, action: null, run: () => {} });
    return null;
  }
}
/** Removes a timer, and its notification if that still shows. */
export const removed = (id: string) =>
  attempt("The timer could not be removed.", () => {
    removeTimer(id);
    Alarms.dismiss(Number(id.split("t")[1]));
  });
/** Starts a timer with the seconds that are left, and offers Undo. */
export const started = (item: Upgrade, left: number, remind: boolean) =>
  timerStarted(item, attempt("The timer could not be saved.", () => startTimer(item.id, left, remind)));

/** The last message for a few seconds, at the bottom of the view around it. */
export function Snackbar() {
  effect(() => {
    if (!message()) return;
    const timer = leaving()
      ? setTimeout(() => untracked(() => message.set(null)), reduceMotion() ? 0 : LEAVES)
      : setTimeout(() => leaving.set(true), SECONDS * 1000);
    return () => clearTimeout(timer);
  });
  return (
    <If when={message()}>
      {(m) => (
        // Beside the rail the view goes down to the edge of the screen; otherwise the bar is below it.
        <View style={{ position: "absolute", left: 16, right: 16, bottom: 12 + (railed() ? safeArea().bottom : 0), alignItems: "center" }}>
          <Toast
            role="status"
            accessibilityLabel={[m().text, m().action].filter(Boolean).join(" ")}
            // "starting" is only its first frame, which its way in begins from.
            transitionStatus={leaving() ? "ending" : "starting"}
            class={reduceMotion() ? "" : "transition duration-200 ease-out"}
            startingClass={reduceMotion() ? "" : "opacity-0 translate-y-4"}
            endingClass={reduceMotion() ? "" : "opacity-0 translate-y-4"}
            onDismissRequest={() => leaving.set(true)}
            style={{
              width: "100%",
              maxWidth: 600,
              minHeight: 56,
              flexDirection: "row",
              alignItems: "center",
              paddingLeft: 16,
              paddingRight: 4,
              borderRadius: radius.lg,
              backgroundColor: colors().inverseSurface,
            }}
          >
            <Text style={[type.bodyMedium, { flex: 1, color: colors().inverseText }]}>{m().text}</Text>
            <If when={m().action}>
              {(action) => (
                <View
                  role="button"
                  onPress={() => {
                    if (leaving()) return;
                    const { run } = m();
                    leaving.set(true);
                    run();
                  }}
                  activeStyle={{ opacity: 0.6 }}
                  style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 12 }}
                >
                  <Text style={[type.labelLarge, { color: colors().inverseAccent }]}>{action()}</Text>
                </View>
              )}
            </If>
          </Toast>
        </View>
      )}
    </If>
  );
}

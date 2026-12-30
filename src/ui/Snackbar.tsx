import { effect, reduceMotion, signal, Text, untracked, View } from "nsh";
import { Toast } from "nsh/base";
import { TextAction } from "./Button";
import { pageBottom } from "./layout";
import { colors, radius, type } from "./theme";

const SECONDS = 8;
/** How long its way out takes, in milliseconds, as `duration-200` below. */
const LEAVES = 200;

interface Message {
  text: string;
  /** What can be done about it. An Undo stays: a message that `yields` does not take its place. */
  action?: { label: "Undo" | "Retry"; run: () => void };
}

const message = signal<Message | null>(null);
/** The message leaves the screen and can no longer be pressed. */
const leaving = signal(false);

/** Shows a message in place of the last one. */
export function say(next: Message, yields = false) {
  if (yields && !untracked(leaving) && untracked(message)?.action?.label === "Undo") return;
  leaving.set(false);
  message.set(next);
}

/** Runs `change`; when it could not be saved nothing changed, and this says so. */
export function attempt<T>(failure: string, change: () => T): T | null {
  try {
    return change();
  } catch {
    say({ text: failure });
    return null;
  }
}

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
        <View style={{ position: "absolute", left: 16, right: 16, bottom: 12 + pageBottom(), alignItems: "center" }}>
          <Toast
            role="status"
            accessibilityLabel={[m().text, m().action?.label].filter(Boolean).join(" ")}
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
                <TextAction
                  inverse
                  label={action().label}
                  onPress={() => {
                    if (leaving()) return;
                    const { run } = action();
                    leaving.set(true);
                    run();
                  }}
                />
              )}
            </If>
          </Toast>
        </View>
      )}
    </If>
  );
}

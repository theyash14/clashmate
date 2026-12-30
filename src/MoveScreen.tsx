import { safeArea, signal, Text, View } from "nsh";
import { ShieldCheck } from "nsh-icon-lucide";
import { Move } from "clashmate-core";
import { changed, dataDir } from "./data";
import { Action } from "./ui/Button";
import { gutter } from "./ui/layout";
import { Note } from "./ui/Note";
import { colors, type } from "./ui/theme";

/**
 * Shown once, at the first start after updating from the Kotlin app, while its data is moved. When
 * that fails nothing has changed, so the player can try again or go on without the old data.
 */
export function MoveScreen(props: { onDone: () => void }) {
  const error = signal<string | null>(null);
  const move = async () => {
    error.set(null);
    try {
      await Move.run(dataDir);
      changed();
      props.onDone();
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    }
  };
  void move();
  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        gap: 16,
        paddingHorizontal: gutter(560),
        paddingTop: safeArea().top,
        paddingBottom: safeArea().bottom,
        backgroundColor: colors().background,
      }}
    >
      <If
        when={error()}
        else={
          <Text style={[type.bodyMedium, { textAlign: "center", color: colors().textMedium }]}>Updating your saved data</Text>
        }
      >
        {(text) => (
          <>
            <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Your saved data couldn’t be updated</Text>
            <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{text()}</Text>
            <Note icon={ShieldCheck} text="Nothing was lost. Your profiles and history are still on this phone, unchanged." />
            <Action label="Try again" primary onPress={() => void move()} />
            <Action label="Continue without it for now" onPress={props.onDone} />
          </>
        )}
      </If>
    </View>
  );
}

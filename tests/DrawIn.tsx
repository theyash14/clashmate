// The draw-in of the ring alone, for Ring.test.tsx: what it stands at is no part of the screens.
import { mount, signal, Text } from "nsh";
import { createDrawIn } from "../src/GlassRing";

function App() {
  const village = signal({ tag: "one" });
  const at = signal(-1);
  const shown = createDrawIn(() => village().tag);
  return (
    <>
      <Text onPress={() => village.set({ tag: "one" })}>Fresh data</Text>
      <Text onPress={() => village.set({ tag: "two" })}>Another village</Text>
      <Text onPress={() => void shown.getValue().then((value) => at.set(value))}>Look</Text>
      <Text>{`Drawn: ${at()}`}</Text>
    </>
  );
}

mount(() => <App />);

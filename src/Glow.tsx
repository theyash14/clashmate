import { View } from "nsh";
import { colors } from "./theme";

/** The soft light behind a figure of the game that stands on the page without a card. It reaches past the view it is in. */
export function Glow(props: { x: number; y: number }) {
  return (
    <View
      style={{
        position: "absolute",
        left: -props.x,
        right: -props.x,
        top: -props.y,
        bottom: -props.y,
        backgroundImage: `radial-gradient(closest-side, ${colors().stage}, ${colors().stageEnd})`,
      }}
    />
  );
}

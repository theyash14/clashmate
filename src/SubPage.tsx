import { safeArea, Text, View, type JSX } from "nsh";
import { ArrowLeft } from "nsh-icon-lucide";
import { IconButton } from "./controls";
import { gutter } from "./layout";
import { colors, type } from "./theme";

/** A page over the others: a back arrow and its title, which stand above its content of at most `most` wide. */
export function SubPage(props: { title: string; most?: number; onBack: () => void; children?: JSX.Element }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: gutter(props.most ?? 720) - 12, paddingRight: gutter(props.most ?? 720), gap: 4 }}>
        <IconButton icon={ArrowLeft} label="Back" onPress={props.onBack} />
        <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>{props.title}</Text>
      </View>
      {props.children}
    </View>
  );
}

import { safeArea, Text, View, type JSX } from "nsh";
import { ArrowLeft } from "nsh-icon-lucide";
import { IconButton } from "./controls";
import { colors, type } from "./theme";

/** A page over the others: a back arrow and its title. */
export function SubPage(props: { title: string; onBack: () => void; children?: JSX.Element }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: 12, paddingRight: 24, gap: 4 }}>
        <IconButton icon={ArrowLeft} label="Back" onPress={props.onBack} />
        <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>{props.title}</Text>
      </View>
      {props.children}
    </View>
  );
}

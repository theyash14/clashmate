import { safeArea, Scroll, Text, View, type JSX } from "nsh";
import { Sheet } from "nsh/base";
import { Icon } from "./Icon";
import { colors, divider, GUTTER, pressRow, radius, ripple, type } from "./theme";
import { sheetMargin } from "./layout";
import { createFade } from "./motion";

/** A bottom sheet with a grabber, closed by a swipe, back or a press beside it. */
export function Panel(props: { open: boolean; label: string; onClose: () => void; children?: JSX.Element }) {
  return (
    <Sheet
      open={props.open}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      closeOnSwipe
      accessibilityLabel={props.label}
      backdropStyle={{ backgroundColor: colors().scrim }}
      popupStyle={{
        maxHeight: "92%",
        marginHorizontal: sheetMargin(),
        borderTopLeftRadius: radius.xl,
        borderTopRightRadius: radius.xl,
        backgroundColor: colors().surface1,
        overflow: "hidden",
      }}
    >
      {/* Not the sheet's own grabber: that is for sheets with several heights, and TalkBack reads it as a slider. */}
      <View testID="handle" style={{ alignItems: "center", paddingVertical: 12 }}>
        <View style={{ width: 32, height: 4, borderRadius: radius.full, backgroundColor: colors().outline }} />
      </View>
      {props.children}
    </Sheet>
  );
}

/** What a panel shows, scrolled when it is taller than the screen. It fades in again each time that `of` changes. */
export function PanelContent(props: { of?: unknown; children?: JSX.Element }) {
  const fade = createFade(() => props.of);
  return (
    <Scroll
      style={{ flexShrink: 1 }}
      keyboardShouldPersistTaps="handled"
      contentStyle={{ paddingHorizontal: GUTTER, paddingTop: 4, paddingBottom: GUTTER + safeArea().bottom }}
    >
      <View style={{ gap: 16, opacity: fade }}>{props.children}</View>
    </Scroll>
  );
}

/** One thing a panel offers to do; with `line` it stands below another. */
export function PanelOption(props: { icon: string; title: string; danger?: boolean; line?: boolean; onPress: () => void }) {
  return (
    <View style={divider(props.line ?? false)}>
      <View
        role="button"
        accessibilityLabel={props.title}
        onPress={props.onPress}
        android={ripple()}
        style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 8 }]}
      >
        <Icon icon={props.icon} tone={props.danger ? "error" : "medium"} />
        <Text style={[type.bodyLarge, { flex: 1, color: props.danger ? colors().error : colors().textHigh }]}>{props.title}</Text>
      </View>
    </View>
  );
}

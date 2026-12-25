import { Scroll, signal, Text, View } from "nsh";
import { Dialog } from "nsh/base";
import { Trash2 } from "nsh-icon-lucide";
import { Icon } from "./Icon";
import { colors, radius, type } from "./theme";

/** Asks before something is deleted for good. It stays open, with `failure`, when `onDelete` throws. */
export function DeleteDialog(props: {
  open: boolean;
  title: string;
  text: string;
  /** What the button that deletes says. */
  action: string;
  failure: string;
  onDelete: () => void;
  onClose: () => void;
}) {
  const failed = signal(false);
  const close = () => {
    failed.set(false);
    props.onClose();
  };
  return (
    <Dialog
      open={props.open}
      animation="fade"
      role="alertdialog"
      accessibilityLabel={props.title}
      onOpenChange={(e) => {
        if (!e.open) close();
      }}
      backdropStyle={{ backgroundColor: colors().scrim }}
      style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 36, pointerEvents: "box-none" }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 340,
          maxHeight: "100%",
          alignItems: "center",
          gap: 16,
          padding: 24,
          borderRadius: radius.xl,
          backgroundColor: colors().surface2,
        }}
      >
        <Scroll style={{ alignSelf: "stretch", flexGrow: 0, flexShrink: 1 }} contentStyle={{ alignItems: "center", gap: 16 }}>
          <Icon icon={Trash2} tone="medium" />
          <Text role="header" style={[type.headlineSmall, { color: colors().textHigh, textAlign: "center" }]}>{props.title}</Text>
          <Text style={[type.bodyMedium, { color: colors().textMedium, textAlign: "center" }]}>{props.text}</Text>
          <If when={failed()}>
            <Text role="alert" style={[type.bodySmall, { color: colors().error, textAlign: "center" }]}>{props.failure}</Text>
          </If>
        </Scroll>
        <View style={{ alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
          <DialogButton label="Cancel" onPress={close} />
          <DialogButton
            label={props.action}
            danger
            onPress={() => {
              try {
                props.onDelete();
                close();
              } catch {
                failed.set(true);
              }
            }}
          />
        </View>
      </View>
    </Dialog>
  );
}

function DialogButton(props: { label: string; danger?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      testID={props.danger ? "confirm-delete" : undefined}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.85 }}
      style={{
        minHeight: 48,
        justifyContent: "center",
        paddingHorizontal: props.danger ? 24 : 12,
        borderRadius: radius.full,
        backgroundColor: props.danger ? colors().error : "transparent",
      }}
    >
      <Text style={[type.labelLarge, { color: props.danger ? colors().onError : colors().accent }]}>{props.label}</Text>
    </View>
  );
}

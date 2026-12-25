import { computed, Text, View } from "nsh";
import { Bar, TextAction } from "./controls";
import { colors, radius, type } from "./theme";
import { installUpdate, putOff, updateOffered, updateStatus } from "./update";

/** A new version of the app, until it is installed or put off. */
export function UpdateCard() {
  const loading = computed(() => updateStatus().step === "downloading");
  const action = computed(() => {
    const { step, failure } = updateStatus();
    return failure ? "Retry" : step === "downloaded" ? "Install" : "Update";
  });
  return (
    <If when={updateOffered()}>
      <View style={{ paddingTop: 20, paddingBottom: loading() ? 20 : 8, paddingHorizontal: 20, borderRadius: radius.xl, backgroundColor: colors().surface1 }}>
        <Text style={[type.titleSmall, { color: colors().textHigh }]}>{`ClashMate ${updateStatus().version} is available`}</Text>
        <If when={updateStatus().failure}>
          {(failure) => (
            <Text accessibilityLiveRegion="polite" style={[type.bodySmall, { color: colors().textMedium }]}>{failure()}</Text>
          )}
        </If>
        <If
          when={loading()}
          else={
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
              <TextAction label="Later" onPress={putOff} />
              <TextAction label={action()} onPress={() => void installUpdate()} />
            </View>
          }
        >
          <View accessible role="progressbar" accessibilityLabel={`Downloading, ${updateStatus().percent}%`} style={{ gap: 8, paddingTop: 4 }}>
            <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{`Downloading ${updateStatus().percent}%`}</Text>
            <Bar percent={updateStatus().percent} color={colors().accent} height={4} />
          </View>
        </If>
      </View>
    </If>
  );
}

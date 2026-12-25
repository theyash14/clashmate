import { computed, safeArea, Scroll, Text, View } from "nsh";
import { Download } from "nsh-icon-lucide";
import { Action, Bar } from "./controls";
import { Icon } from "./Icon";
import { largeText, narrow } from "./layout";
import { Panel } from "./Panel";
import { colors, GUTTER, radius, type } from "./theme";
import { installUpdate, putOff, updateOffered, updateStatus } from "./update";

/**
 * On the Overview while a new version is offered: opens its sheet, and shows how far a download is. Where its word
 * would squeeze the profile's name it is only an icon.
 */
export function UpdateButton(props: { onPress: () => void }) {
  const label = computed(() => {
    const { step, percent } = updateStatus();
    return step === "downloading" ? `${percent}%` : step === "downloaded" ? "Install" : "Update";
  });
  const small = computed(() => narrow() || largeText());
  return (
    <If when={updateOffered()}>
      <View
        role="button"
        accessibilityLabel={`${label()}, ClashMate ${updateStatus().version}`}
        onPress={props.onPress}
        activeStyle={{ opacity: 0.85 }}
        style={{ minHeight: 48, justifyContent: "center", alignItems: "center", minWidth: 48, paddingHorizontal: 4 }}
      >
        <View style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: small() ? 0 : 12, borderRadius: radius.full, backgroundColor: colors().accent }}>
          <If when={!small()} else={<Icon icon={Download} size={18} tone="onAccent" />}>
            <Text style={[type.labelLarge, { color: colors().onAccent, numberOfLines: 1 }]}>{label()}</Text>
          </If>
        </View>
      </View>
    </If>
  );
}

/** A new version with its release notes, to install or put off. */
export function UpdateSheet(props: { open: boolean; onClose: () => void }) {
  const loading = computed(() => updateStatus().step === "downloading");
  const action = computed(() => {
    const { step, failure } = updateStatus();
    return failure ? "Retry" : step === "downloaded" ? "Install" : "Update";
  });
  const lines = computed(() => noteLines(updateStatus().notes));
  return (
    <Panel open={props.open} label="Update" onClose={props.onClose}>
      <Scroll style={{ flexShrink: 1 }} contentStyle={{ paddingHorizontal: GUTTER, paddingTop: 4, paddingBottom: 16, gap: 8 }}>
        <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>{`ClashMate ${updateStatus().version}`}</Text>
        <Each of={lines()} key={(_, i) => i}>
          {(line) => (
            <If
              when={line().kind !== "title"}
              else={<Text role="header" style={[type.titleSmall, { paddingTop: 8, color: colors().textHigh }]}>{line().text}</Text>}
            >
              <View style={{ flexDirection: "row", gap: 8 }}>
                <If when={line().kind === "item"}>
                  <Text accessible={false} style={[type.bodyMedium, { color: colors().textLow }]}>•</Text>
                </If>
                <Text style={[type.bodyMedium, { flex: 1, color: colors().textMedium }]}>{line().text}</Text>
              </View>
            </If>
          )}
        </Each>
      </Scroll>
      <View style={{ gap: 12, paddingHorizontal: GUTTER, paddingTop: 8, paddingBottom: GUTTER + safeArea().bottom }}>
        <If when={updateStatus().failure}>
          {(failure) => <Text accessibilityLiveRegion="polite" style={[type.bodySmall, { color: colors().textMedium }]}>{failure()}</Text>}
        </If>
        <If
          when={loading()}
          else={
            <View style={{ flexDirection: "row", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Action
                  label="Later"
                  onPress={() => {
                    putOff();
                    props.onClose();
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Action label={action()} primary onPress={() => void installUpdate()} />
              </View>
            </View>
          }
        >
          <View
            accessible
            role="progressbar"
            accessibilityLabel={`Downloading, ${updateStatus().percent}%`}
            style={{ minHeight: 48, justifyContent: "center", gap: 8 }}
          >
            <Text style={[type.numeralSmall, { color: colors().textMedium }]}>{`Downloading ${updateStatus().percent}%`}</Text>
            <Bar percent={updateStatus().percent} color={colors().accent} height={4} />
          </View>
        </If>
      </View>
    </Panel>
  );
}

/** The little Markdown of docs/releases: a **title** alone on its line, "- " items and plain sentences. */
function noteLines(notes: string | null) {
  return (notes ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const kind = /^\*\*[^*]+\*\*$/.test(line) ? ("title" as const) : line.startsWith("- ") ? ("item" as const) : ("text" as const);
      return { kind, text: line.replace(/^- /, "").replace(/\*\*|`/g, "") };
    });
}

import { computed, Text, View } from "nsh";
import { ClipboardPaste, Trash2, UserPlus } from "nsh-icon-lucide";
import { Action, MoreMenu, RadioMark } from "./controls";
import { age, artUrl, deleteProfile, profiles, selectProfile, type Profile } from "./data";
import { DeleteDialog } from "./DeleteDialog";
import { Artwork } from "./Icon";
import { Panel, PanelContent } from "./Panel";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";

/** Every profile on the device, the one that is shown selected; opened from the Overview. */
export function ProfilesSheet(props: { open: boolean; now: number; onClose: () => void; onImport: () => void; onDelete: (profile: Profile) => void }) {
  return (
    <Panel open={props.open} label="Profiles" onClose={props.onClose}>
      <PanelContent>
        <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Profiles</Text>
        <View role="radiogroup">
          <Each of={profiles()} key={(p) => p.tag}>
            {(p, i) => (
              <View style={[divider(i() > 0), { flexDirection: "row", alignItems: "center" }]}>
                <Row
                  profile={p()}
                  now={props.now}
                  onPress={() => {
                    if (!p().active) selectProfile(p().tag);
                    props.onClose();
                  }}
                />
                <View style={{ marginRight: -12 }}>
                  <MoreMenu
                    label={`Options for ${p().name}`}
                    items={[
                      { icon: ClipboardPaste, label: "Import player data", onSelect: props.onImport },
                      { icon: Trash2, label: "Delete profile", danger: true, onSelect: () => props.onDelete(p()) },
                    ]}
                  />
                </View>
              </View>
            )}
          </Each>
        </View>
        <Action icon={UserPlus} label="Add profile" onPress={props.onImport} />
      </PanelContent>
    </Panel>
  );
}

function Row(props: { profile: Profile; now: number; onPress: () => void }) {
  const updated = computed(() => {
    const at = props.profile.exportedAt;
    return at === null ? "" : `Updated ${age(at, Math.max(props.now, at))}`;
  });
  return (
    <View
      role="radio"
      accessibilityLabel={[`${props.profile.name}, ${props.profile.tag}`, updated()].filter(Boolean).join(". ")}
      accessibilityState={{ checked: props.profile.active }}
      onPress={props.onPress}
      android={ripple()}
      style={[pressRow, { flex: 1, marginRight: 0, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }]}
    >
      <Artwork url={props.profile.hallArt && artUrl(props.profile.hallArt)} size={56} corner={radius.lg} bare />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.titleMedium, { color: colors().textHigh, numberOfLines: 1 }]}>{props.profile.name}</Text>
        <Text style={[type.numeralSmall, { color: colors().textMedium }]}>
          {props.profile.townHall === null ? props.profile.tag : `Town Hall ${props.profile.townHall} · ${props.profile.tag}`}
        </Text>
        <If when={updated()}>{(text) => <Text style={[type.bodySmall, { color: colors().textLow }]}>{text()}</Text>}</If>
      </View>
      <RadioMark checked={props.profile.active} />
    </View>
  );
}

/** Asks before a profile and all it has are deleted; `null` closes it. */
export function DeleteProfileDialog(props: { profile: Profile | null; onClose: () => void }) {
  let last: Profile | null = null;
  const profile = computed(() => (last = props.profile ?? last));
  return (
    <DeleteDialog
      open={props.profile !== null}
      title={`Delete ${profile()?.name ?? "profile"}?`}
      text={`This removes ${profile()?.name} (${profile()?.tag}), its timers and its history from this device. It can’t be undone.`}
      action="Delete profile"
      failure="The profile couldn’t be deleted. Nothing was changed."
      onDelete={() => {
        if (props.profile) deleteProfile(props.profile.tag);
      }}
      onClose={props.onClose}
    />
  );
}

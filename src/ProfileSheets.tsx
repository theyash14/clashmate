import { computed, Text, View } from "nsh";
import { Check, ClipboardPaste, Trash2, UserPlus } from "nsh-icon-lucide";
import { Action, RadioMark } from "./controls";
import { artUrl, deleteProfile, profiles, selectProfile, type Profile } from "./data";
import { DeleteDialog } from "./DeleteDialog";
import { Artwork } from "./Icon";
import { Panel, PanelContent, PanelOption } from "./Panel";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";

/** Every profile on the device, the one that is shown selected; opened from the Overview. */
export function SwitchProfileSheet(props: { open: boolean; onClose: () => void; onAdd: () => void }) {
  return (
    <Panel open={props.open} label="Switch profile" onClose={props.onClose}>
      <PanelContent>
        <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Switch profile</Text>
        <View role="radiogroup">
          <Each of={profiles()} key={(p) => p.tag}>
            {(p, i) => (
              <View style={divider(i() > 0)}>
                <View
                  role="radio"
                  accessibilityLabel={`${p().name}, ${p().tag}`}
                  accessibilityState={{ checked: p().active }}
                  onPress={() => {
                    if (!p().active) selectProfile(p().tag);
                    props.onClose();
                  }}
                  android={ripple()}
                  style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }]}
                >
                  <Who profile={p()} />
                  <RadioMark checked={p().active} />
                </View>
              </View>
            )}
          </Each>
        </View>
        <Action icon={UserPlus} label="Add profile" onPress={props.onAdd} />
      </PanelContent>
    </Panel>
  );
}

/** Artwork, name, tag and hall in one line. */
function Who(props: { profile: Profile }) {
  return (
    <>
      <Artwork url={props.profile.hallArt && artUrl(props.profile.hallArt)} size={44} corner={radius.md} bare />
      <View style={{ flex: 1 }}>
        <Text style={[type.titleMedium, { color: colors().textHigh }]}>{props.profile.name}</Text>
        <Text style={[type.numeralSmall, { color: colors().textLow }]}>
          {props.profile.townHall === null ? props.profile.tag : `${props.profile.tag} · TH${props.profile.townHall}`}
        </Text>
      </View>
    </>
  );
}

/** Switch to this profile, import and delete, for the profile with `tag`; `null` closes it. */
export function ProfileOptions(props: { tag: string | null; onClose: () => void; onImport: () => void; onDelete: (profile: Profile) => void }) {
  const found = computed(() => profiles().find((p) => p.tag === props.tag) ?? null);
  // It stays in the sheet while that closes.
  let last: Profile | null = null;
  const profile = computed(() => (last = found() ?? last));
  return (
    <Panel open={found() !== null} label={`Options for ${profile()?.name ?? "this profile"}`} onClose={props.onClose}>
      <PanelContent>
        <If when={profile()}>
          {(p) => (
            <View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 8 }}>
                <Who profile={p()} />
              </View>
              <If when={!p().active}>
                <PanelOption
                  icon={Check}
                  title="Switch to this profile"
                  line
                  onPress={() => {
                    selectProfile(p().tag);
                    props.onClose();
                  }}
                />
              </If>
              <PanelOption icon={ClipboardPaste} title="Import player data" line onPress={props.onImport} />
              <PanelOption
                icon={Trash2}
                title="Delete profile"
                danger
                line
                onPress={() => props.onDelete(p())}
              />
            </View>
          )}
        </If>
      </PanelContent>
    </Panel>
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

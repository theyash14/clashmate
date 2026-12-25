import { cleanup, computed, safeArea, Scroll, signal, Text, View } from "nsh";
import { EllipsisVertical, Settings, UserPlus } from "nsh-icon-lucide";
import { Action, MoreMenu } from "./controls";
import { age, artUrl, profiles, type Profile } from "./data";
import { Artwork, Icon } from "./Icon";
import { DeleteProfileDialog, ProfileOptions } from "./ProfileSheets";
import { colors, divider, pressRow, radius, ripple, type } from "./theme";
import { pageGutter } from "./layout";

const seconds = () => Math.floor(Date.now() / 1000);

/** The profiles on this device; a press on one opens what can be done with it. */
export function ProfilesScreen(props: { onImport: () => void; onSettings: () => void }) {
  const options = signal<string | null>(null);
  const deleting = signal<Profile | null>(null);
  const now = signal(seconds());
  const clock = setInterval(() => now.set(seconds()), 30_000);
  cleanup(() => clearInterval(clock));
  return (
    <View style={{ flex: 1, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: pageGutter(640), paddingRight: pageGutter(640) - 12 }}>
        <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>Profiles</Text>
        <MoreMenu items={[{ icon: Settings, label: "Settings", onSelect: props.onSettings }]} />
      </View>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: pageGutter(640), paddingTop: 8, paddingBottom: 24 }}>
        <Each of={profiles()} key={(p) => p.tag}>
          {(p, i) => (
            <View style={divider(i() > 0)}>
              <Row profile={p()} now={now()} onOpen={() => options.set(p().tag)} />
            </View>
          )}
        </Each>
        <View style={{ paddingTop: 24 }}>
          <Action icon={UserPlus} label="Add profile" primary onPress={props.onImport} />
        </View>
      </Scroll>
      <ProfileOptions
        tag={options()}
        onClose={() => options.set(null)}
        onImport={() => {
          options.set(null);
          props.onImport();
        }}
        onDelete={(profile) => {
          options.set(null);
          deleting.set(profile);
        }}
      />
      <DeleteProfileDialog profile={deleting()} onClose={() => deleting.set(null)} />
    </View>
  );
}

function Row(props: { profile: Profile; now: number; onOpen: () => void }) {
  const updated = computed(() => {
    const { active, exportedAt } = props.profile;
    if (exportedAt === null) return active ? "Active" : "";
    const ago = age(exportedAt, Math.max(props.now, exportedAt));
    return active ? `Active · updated ${ago}` : `Updated ${ago}`;
  });
  return (
    <View
      role="button"
      accessibilityLabel={`Options for ${props.profile.name}, ${props.profile.tag}. ${updated()}`}
      onPress={props.onOpen}
      android={ripple()}
      style={[pressRow, { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }]}
    >
      <Artwork url={props.profile.hallArt && artUrl(props.profile.hallArt)} size={56} corner={radius.lg} bare />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.titleMedium, { color: colors().textHigh, numberOfLines: 1 }]}>{props.profile.name}</Text>
        <Text style={[type.numeralSmall, { color: colors().textMedium }]}>
          {props.profile.townHall === null ? props.profile.tag : `Town Hall ${props.profile.townHall} · ${props.profile.tag}`}
        </Text>
        <If when={updated()}>
          {(text) => <Text style={[type.bodySmall, { color: props.profile.active ? colors().textHigh : colors().textLow }]}>{text()}</Text>}
        </If>
      </View>
      <Icon icon={EllipsisVertical} tone="medium" />
    </View>
  );
}

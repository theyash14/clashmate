import { cleanup, computed, safeArea, Scroll, setColorScheme, signal, Text, View } from "nsh";
import { Move } from "clashmate-core";
import { ArchiveRestore, ClipboardList, ClipboardPaste, Database, Info, Save, Ticket, Trash2 } from "nsh-icon-lucide";
import manifest from "../nsh.json";
import { backupStep, forgetBackup, lastBackup, saveBackup } from "./backup";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { dataDir, dayTitle, deleteAllProfiles, goldPass, moment, profiles, setTheme, theme, type Theme, village } from "./data";
import { GoldPassSheet } from "./GoldPassSheet";
import { ReminderSettings } from "./ReminderSettings";
import { DeleteDialog } from "./ui/DeleteDialog";
import { gutter } from "./ui/layout";
import { Choices } from "./ui/Segments";
import { Group, SettingRow } from "./ui/Settings";
import { SubPage } from "./ui/SubPage";
import { colors, type } from "./ui/theme";
import { checkUpdate, updates, updateStatus } from "./update";
import { UpdateSheet } from "./UpdateSheet";

const THEMES: { id: Theme; title: string }[] = [
  { id: "system", title: "System" },
  { id: "light", title: "Light" },
  { id: "dark", title: "Dark" },
];

// Supercell asks for this notice, or one much like it.
const FAN_CONTENT = "ClashMate is unofficial and is not endorsed by Supercell. See supercell.com/fan-content-policy.";

/** Appearance, notifications, data and about. */
export function SettingsScreen(props: { onBack: () => void; onImport: () => void; onRestore: () => void; onLicenses: () => void; onDeleted: () => void }) {
  const deleting = signal(false);
  const updating = signal(false);
  const passing = signal(false);
  const boosts = computed(() => {
    const { builder, research, until } = goldPass();
    const set = builder || research ? `Builders ${builder}%, research ${research}%, until ${moment(until).day}` : "No boosts";
    // They belong to the profile that is shown, which goes without saying for the only one.
    return profiles().length > 1 ? `${village()?.name} · ${set}` : set;
  });
  const count = computed(() => profiles().length);
  const retry = computed(() => catalogPhase() === "failed" || !catalogStatus());
  // What the last tap found. It syncs by itself each day too.
  const found = signal<"new" | "same" | "failed" | null>(null);
  const check = async () => {
    const result = await syncCatalog(true);
    if (result) found.set(result);
  };
  const gameData = computed(() => {
    if (catalogPhase() === "loading") return { value: "Checking…" };
    const value = retry() ? "Retry" : found() ? "" : "Check now";
    if (!catalogStatus()) return { value, detail: "Not downloaded yet" };
    if (catalogPhase() === "failed") return { value, detail: "Couldn’t check for updates" };
    if (found() === "new") return { value, detail: "Updated just now" };
    return { value, detail: found() === "same" ? "Up to date" : "Updated daily" };
  });
  const app = computed(() => {
    const { step, version, percent, failure } = updateStatus();
    const own = `Version ${manifest.version}`;
    if (step === "checking") return { detail: own, value: "Checking…" };
    if (step === "downloading") return { detail: `Downloading ${version}`, value: `${percent}%` };
    if (failure) return { detail: failure, value: "Retry" };
    if (version) return { detail: `${own} · ${version} is available`, value: step === "downloaded" ? "Install" : "Update" };
    return { detail: step === "current" ? `${own} · Up to date` : own, value: step === "current" ? "" : "Check now" };
  });
  cleanup(forgetBackup);
  const backup = computed(() => {
    const step = backupStep();
    if (step === "saving") return { value: "Saving…" };
    if (step === "failed") return { value: "Retry", detail: "Couldn’t save the backup" };
    if (step === "saved") return { value: "", detail: "Saved just now" };
    const at = lastBackup();
    if (!at) return { value: "", detail: "Everything in one private file" };
    const day = dayTitle(at, Date.now() / 1000);
    return { value: "", detail: `Last saved ${/^(Today|Yesterday)$/.test(day) ? day.toLowerCase() : `on ${day}`}` };
  });
  return (
    <SubPage title="Settings" onBack={props.onBack}>
      <Scroll
        testID="settings"
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: gutter(720), paddingTop: 8, paddingBottom: 32 + safeArea().bottom, gap: 32 }}
      >
        <View style={{ gap: 12 }}>
          <Text role="header" style={[type.titleMedium, { color: colors().textHigh }]}>Appearance</Text>
          <Choices
            of={THEMES}
            chosen={theme()}
            onChange={(id) => {
              setTheme(id);
              setColorScheme(id);
            }}
          />
        </View>
        <ReminderSettings title="Notifications" />
        <Group title="Data">
          <SettingRow icon={ClipboardPaste} title="Import player data" onPress={props.onImport} />
          <If when={village()}>
            <SettingRow icon={Ticket} title="Gold Pass" detail={boosts()} onPress={() => passing.set(true)} />
          </If>
          <SettingRow
            icon={Save}
            title="Save backup"
            detail={backup().detail}
            value={backup().value}
            live
            onPress={() => void saveBackup()}
          />
          <SettingRow icon={ArchiveRestore} title="Restore backup" onPress={props.onRestore} />
          <SettingRow
            icon={Database}
            title="Game data"
            detail={gameData().detail}
            value={gameData().value}
            live
            onPress={() => void check()}
          />
          <SettingRow icon={Trash2} title="Delete all data" danger onPress={() => deleting.set(true)} />
        </Group>
        <Group title="About" note={FAN_CONTENT}>
          <If when={updates} else={<SettingRow icon={Info} title="ClashMate" value={manifest.version} />}>
            <SettingRow
              icon={Info}
              title="ClashMate"
              detail={app().detail}
              value={app().value}
              live
              onPress={() => (updateStatus().version ? updating.set(true) : void checkUpdate())}
            />
          </If>
          <SettingRow icon={ClipboardList} title="Open-source licenses" onPress={props.onLicenses} />
        </Group>
      </Scroll>
      <GoldPassSheet open={passing()} onClose={() => passing.set(false)} />
      <UpdateSheet open={updating()} onClose={() => updating.set(false)} />
      <DeleteDialog
        open={deleting()}
        title="Delete all data?"
        text={`This removes ${count() === 1 ? "your profile" : `all ${count()} profiles`}, every saved timer and your full history from this device.${
          Move.needed(dataDir) === "yes" ? " It also removes the data of your earlier ClashMate version, which could not be moved yet." : ""
        } It can’t be undone.`}
        action="Delete everything"
        failure="Your data couldn’t be deleted. Nothing was changed."
        onDelete={() => {
          deleteAllProfiles();
          props.onDeleted();
        }}
        onClose={() => deleting.set(false)}
      />
    </SubPage>
  );
}

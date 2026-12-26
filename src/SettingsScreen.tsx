import { cleanup, computed, safeArea, Scroll, setColorScheme, signal, Text, View } from "nsh";
import { Move } from "clashmate-core";
import { ArchiveRestore, ClipboardList, ClipboardPaste, Database, Info, Save, Trash2 } from "nsh-icon-lucide";
import manifest from "../nsh.json";
import { backupStep, forgetBackup, saveBackup } from "./backup";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { Group, RadioMark, SettingRow } from "./controls";
import { dataDir, deleteAllProfiles, profiles, setTheme, theme, type Theme } from "./data";
import { DeleteDialog } from "./DeleteDialog";
import { ReminderSettings } from "./ReminderSettings";
import { SubPage } from "./SubPage";
import { colors, divider, pressRow, ripple, type } from "./theme";
import { checkUpdate, updateStatus, updates } from "./update";
import { UpdateSheet } from "./UpdateSheet";
import { gutter } from "./layout";

const THEMES: { id: Theme; title: string }[] = [
  { id: "system", title: "System" },
  { id: "light", title: "Light" },
  { id: "dark", title: "Dark" },
];

const FAN_CONTENT =
  "This material is unofficial and is not endorsed by Supercell. For more information see Supercell’s Fan Content Policy: www.supercell.com/fan-content-policy.";

/** Appearance, notifications, data and about. */
export function SettingsScreen(props: { onBack: () => void; onImport: () => void; onRestore: () => void; onLicenses: () => void; onDeleted: () => void }) {
  const deleting = signal(false);
  const updating = signal(false);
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
    return { value: "", detail: step === "saved" ? "Saved" : "Everything in one private file" };
  });
  return (
    <SubPage title="Settings" onBack={props.onBack}>
      <Scroll
        testID="settings"
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: gutter(720), paddingTop: 8, paddingBottom: 32 + safeArea().bottom, gap: 24 }}
      >
        <Group title="Appearance">
          <View role="radiogroup">
            <Each of={THEMES}>
              {(t) => (
                <View style={divider()}>
                  <View
                    role="radio"
                    accessibilityLabel={t().title}
                    accessibilityState={{ checked: theme() === t().id }}
                    onPress={() => {
                      setTheme(t().id);
                      setColorScheme(t().id);
                    }}
                    android={ripple()}
                    style={[pressRow, { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 8 }]}
                  >
                    <Text style={[type.bodyLarge, { flex: 1, color: colors().textHigh }]}>{t().title}</Text>
                    <RadioMark checked={theme() === t().id} />
                  </View>
                </View>
              )}
            </Each>
          </View>
        </Group>
        <ReminderSettings title="Notifications" />
        <Group
          title="Data"
          note="Profiles, history and timers stay on this device. Only your player tag is sent, to fetch official stats."
        >
          <SettingRow icon={ClipboardPaste} title="Import player data" onPress={props.onImport} />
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
            icon={Trash2}
            title="Delete all data"
            danger
            onPress={() => deleting.set(true)}
          />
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
          <SettingRow
            icon={Database}
            title="Game data"
            detail={gameData().detail}
            value={gameData().value}
            live
            onPress={() => void check()}
          />
          <SettingRow icon={ClipboardList} title="Open-source licenses" onPress={props.onLicenses} />
        </Group>
      </Scroll>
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

import { cleanup, computed, safeArea, Scroll, signal, Text, View } from "nsh";
import { FolderOpen, Info, TriangleAlert } from "nsh-icon-lucide";
import { type BackupReview, discardBackup, pickBackup, restoreBackup } from "./backup";
import { artUrl, date } from "./data";
import { RemindersStep } from "./FirstRunScreen";
import { Action } from "./ui/Button";
import { Artwork } from "./ui/Icon";
import { gutter } from "./ui/layout";
import { Note } from "./ui/Note";
import { SubPage } from "./ui/SubPage";
import { colors, divider, radius, type } from "./ui/theme";

/**
 * Opens the phone's file picker at once, shows what is in the chosen backup and restores it once the player agrees.
 * With `first` it ends with the reminders, which another phone has not allowed yet.
 */
export function RestoreScreen(props: { first?: boolean; onBack: () => void; onDone: () => void }) {
  const phase = signal<"choosing" | "reading" | "idle" | "restoring" | "done">("choosing");
  const review = signal<BackupReview | null>(null);
  const error = signal<string | null>(null);
  let left = false;
  cleanup(() => {
    left = true;
    discardBackup();
  });
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const choose = async () => {
    phase.set("choosing");
    try {
      const read = await pickBackup(() => {
        review.set(null);
        error.set(null);
        phase.set("reading");
      });
      if (read) review.set(read);
      else if (!review() && !error()) return left || props.onBack();
    } catch (e) {
      error.set(message(e));
    }
    // Leaving during the check must not keep the backup in memory.
    if (left) discardBackup();
    else phase.set("idle");
  };
  const restore = async (read: BackupReview) => {
    phase.set("restoring");
    error.set(null);
    try {
      await restoreBackup(read.token);
      if (left) return;
      phase.set("done");
      if (!props.first) props.onDone();
    } catch (e) {
      error.set(message(e));
      phase.set("idle");
    }
  };
  void choose();
  const adds = computed(() => review()?.profiles.some((p) => p.newProfile || p.imports > 0) ?? false);
  const busy = computed(() => phase() !== "idle");
  return (
    <If when={props.first && phase() === "done"} else={<Page />}>
      <RemindersStep onDone={props.onDone} />
    </If>
  );

  function Page() {
    return (
      <SubPage title="Restore backup" most={640} onBack={props.onBack}>
        <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 24, gap: 16 }}>
          <If when={phase() === "reading"}>
            <Text role="status" style={[type.bodyMedium, { color: colors().textMedium }]}>Checking the backup</Text>
          </If>
          <If when={review()}>
            {(read) => (
              <>
                <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{`Saved on ${date(read().madeAt)}`}</Text>
                <View style={{ paddingHorizontal: 16, borderRadius: radius.xl, backgroundColor: colors().surface1, overflow: "hidden" }}>
                  <Each of={read().profiles} key={(p) => p.tag}>{(p, i) => <ProfileRow profile={p()} line={i() > 0} />}</Each>
                </View>
                <Note
                  icon={Info}
                  text={adds() ? "Nothing that is already in the app is changed or removed." : "Everything in this backup is already in the app."}
                />
              </>
            )}
          </If>
          <If when={error()}>
            {(text) => (
              <View role="alert" style={{ padding: 16, borderRadius: radius.lg, backgroundColor: colors().errorContainer }}>
                <Note icon={TriangleAlert} text={text()} strong />
              </View>
            )}
          </If>
        </Scroll>
        <View style={{ gap: 8, paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 16 + safeArea().bottom }}>
          <If when={adds() ? review() : null}>
            {(read) => (
              <Action label={phase() === "restoring" ? "Restoring" : "Restore"} primary disabled={busy()} onPress={() => void restore(read())} />
            )}
          </If>
          <If when={review() || error()}>
            <Action label="Choose another file" icon={FolderOpen} primary={!adds()} disabled={busy()} onPress={() => void choose()} />
          </If>
        </View>
      </SubPage>
    );
  }
}

/** A profile of the backup and what it brings. */
function ProfileRow(props: { profile: BackupReview["profiles"][number]; line: boolean }) {
  const brings = computed(() => {
    const { newProfile, imports } = props.profile;
    const count = `${imports} ${imports === 1 ? "import" : "imports"}`;
    if (newProfile) return imports ? `New profile · ${count}` : "New profile";
    return imports ? `Adds ${count}` : "Nothing new";
  });
  const hall = computed(() => (props.profile.townHall === null ? null : `Town Hall ${props.profile.townHall}`));
  return (
    <View
      accessible
      accessibilityLabel={[props.profile.name, hall(), brings()].filter(Boolean).join(", ")}
      style={[divider(props.line), { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }]}
    >
      <Artwork url={props.profile.hallArt && artUrl(props.profile.hallArt)} size={56} corner={radius.lg} bare />
      <View style={{ flex: 1 }}>
        <Text style={[type.titleSmall, { color: colors().textHigh, numberOfLines: 1 }]}>{props.profile.name}</Text>
        <If when={hall()}>
          {(text) => <Text style={[type.bodySmall, { color: colors().textMedium }]}>{text()}</Text>}
        </If>
        <Text style={[type.bodySmall, { color: colors().textMedium }]}>{brings()}</Text>
      </View>
    </View>
  );
}

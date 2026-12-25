import { cleanup, Clipboard, computed, effect, lifecycle, safeArea, Scroll, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh/types";
import { ArrowLeft, Check, ClipboardList, ClipboardPaste, Crown, FlaskConical, Hammer, Info, PawPrint, ShieldCheck, Sparkles, TriangleAlert, Users } from "nsh-icon-lucide";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { Action, IconButton, Note, TextAction } from "./controls";
import { age, artUrl, discardImport, duration, reviewImport, saveImport, type Review } from "./data";
import { RemindersStep } from "./FirstRunScreen";
import { Artwork, Icon } from "./Icon";
import { colors, GUTTER, radius, type } from "./theme";
import { gutter } from "./layout";
import { askPaste, pasteAsked } from "./widget";

const seconds = () => Math.floor(Date.now() / 1000);
const saved = signal(false);
/** The import page shows a saved import: nothing on it is lost when a link leads away. */
export const importSaved = () => saved();
/** How much of the pasted text the screen shows. */
const PREVIEW = 400;
const EMPTY = "The clipboard has no text. Copy your player data in the game first.";

/**
 * Pastes the game's export, shows what is in it and saves it once the player agrees. The text goes
 * from the clipboard to Rust, and only its start stays here to be shown; nothing may log either. After a press on Paste in
 * the first run or on the widget (`pasteAsked`) it pastes at once. With `first` it ends with the reminders.
 */
export function ImportScreen(props: { first?: boolean; onBack: () => void; onDone: () => void }) {
  const phase = signal<"idle" | "reading" | "saving" | "done">("idle");
  const review = signal<Review | null>(null);
  const pasted = signal<{ start: string } | null>(null);
  const error = signal<string | null>(null);
  const now = signal(seconds());
  const clock = setInterval(() => now.set(seconds()), 1000);
  let left = false;
  cleanup(() => {
    left = true;
    saved.set(false);
    clearInterval(clock);
    askPaste(false);
    discardImport();
  });

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const clear = () => {
    saved.set(false);
    discardImport();
    error.set(null);
    review.set(null);
    pasted.set(null);
  };
  const paste = async () => {
    clear();
    phase.set("reading");
    try {
      const text = await Clipboard.readText();
      if (text.trim()) {
        pasted.set({ start: text.slice(0, PREVIEW) });
        review.set(await reviewImport(text));
      } else error.set(EMPTY);
    } catch (e) {
      error.set(message(e));
    }
    // Leaving during the check must not keep the export in memory.
    if (left) discardImport();
    else phase.set("idle");
  };
  const save = async (read: Review) => {
    phase.set("saving");
    error.set(null);
    try {
      await saveImport(read.token);
      phase.set("done");
      saved.set(!props.first);
    } catch (e) {
      error.set(message(e));
      phase.set("idle");
    }
  };
  const canSave = computed(() => (review() && !review()!.alreadySaved ? review() : null));
  const busy = computed(() => phase() === "reading" || phase() === "saving");
  effect(() => {
    // Android gives the clipboard only to the app in front, which it is not yet while it starts.
    if (!pasteAsked() || lifecycle() !== "active") return;
    untracked(() => {
      askPaste(false);
      // What can be saved stays until the player decides; the end of the first run does too.
      const reviewing = canSave() !== null && phase() !== "done";
      if (!busy() && !reviewing && !(props.first && phase() === "done")) void paste();
    });
  });

  return (
    <If when={props.first && phase() === "done"} else={<Page />}>
      <RemindersStep onDone={props.onDone} />
    </If>
  );

  function Page() {
    return (
      <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
        <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: gutter(640) - 12, paddingRight: gutter(640), gap: 4 }}>
          <IconButton icon={ArrowLeft} label="Back" onPress={props.onBack} />
          <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>Import player data</Text>
        </View>
        <If when={phase() === "done" ? review() : null} else={
          <>
            <Scroll
              style={{ flex: 1 }}
              contentStyle={{ paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 24, gap: 16 }}
            >
              <If when={review()}>{(read) => <ReviewCard review={read()} now={now()} />}</If>
              <PastedCard
                pasted={pasted()}
                reading={phase() === "reading"}
                problem={review() ? null : error()}
                onClear={phase() === "idle" ? clear : undefined}
              />
              <If when={error()}>
                {(text) => <Problem text={text()} help={pasted() !== null && !review()} />}
              </If>
              <Note icon={ShieldCheck} text="Your data stays on this device. Only your player tag is sent, to fetch official stats." />
              <GameData />
            </Scroll>
            <View style={{ gap: 8, paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 16 + safeArea().bottom }}>
              <If when={canSave()}>
                {(read) => (
                  <Action
                    label={phase() === "saving" ? "Saving" : read().newProfile ? "Add profile" : `Import to ${read().name}`}
                    primary
                    disabled={busy()}
                    onPress={() => void save(read())}
                  />
                )}
              </If>
              <If when={!canSave()}>
                <Action
                  label={review() || error() ? "Paste again" : "Paste from clipboard"}
                  icon={ClipboardPaste}
                  primary
                  disabled={busy()}
                  onPress={() => void paste()}
                />
              </If>
            </View>
          </>
        }>
          {(read) => <Done review={read()} now={now()} onClose={props.onDone} />}
        </If>
      </View>
    );
  }
}

function Card(props: { failed?: boolean; children: JSX.Element }) {
  return (
    <View
      style={{
        gap: 12,
        padding: 16,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: props.failed ? colors().error : colors().surface1,
        backgroundColor: colors().surface1,
      }}
    >
      {props.children}
    </View>
  );
}

/** How to get the player data, or the start of what was pasted when it can’t be read. */
function PastedCard(props: {
  pasted: { start: string } | null;
  reading: boolean;
  problem: string | null;
  onClear?: () => void;
}) {
  const failed = computed(() => props.pasted !== null && props.problem !== null);
  const status = computed(() => {
    if (props.reading) return "Checking";
    if (!failed()) return "";
    const [short, reason] = (props.problem ?? "").split("\n");
    return reason ? short : "Couldn’t check it";
  });
  return (
    <Card failed={failed()}>
      <View style={{ minHeight: 24, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon icon={ClipboardList} size={20} tone="medium" />
        <Text style={[type.titleSmall, { flex: 1, color: colors().textHigh }]}>Player data</Text>
        <If when={props.pasted && props.onClear}>
          <View style={{ marginVertical: -12, marginRight: -12 }}>
            <TextAction label="Clear" onPress={() => props.onClear?.()} />
          </View>
        </If>
      </View>
      {/* The text itself only helps when something is wrong with it. */}
      <If when={!props.pasted || failed()}>
        <Text testID="pasted" style={[type.bodyMedium, { color: colors().textMedium, numberOfLines: 4 }]}>
          {props.pasted?.start ??
            "In Clash of Clans, go to Settings › More Settings › Data Export and tap Copy, then paste it here."}
        </Text>
      </If>
      <If when={status()}>
        {(text) => (
          <Text role="status" style={[type.labelMedium, { color: failed() ? colors().error : colors().textMedium }]}>{text()}</Text>
        )}
      </If>
    </Card>
  );
}

/** What went wrong; with `help` it was the pasted text, and this says how to copy it again. */
function Problem(props: { text: string; help: boolean }) {
  const reason = computed(() => props.text.split("\n").pop() ?? "");
  return (
    <View role="alert" style={{ gap: 4, padding: 16, borderRadius: radius.lg, backgroundColor: colors().errorContainer }}>
      <If when={props.help}>
        <Text style={[type.titleSmall, { color: colors().error }]}>
          {props.text.startsWith("Not readable") ? "Couldn’t read this player data" : "This player data can’t be imported"}
        </Text>
      </If>
      <Text style={[type.bodySmall, { color: colors().textHigh }]}>{reason()}</Text>
      <If when={props.help}>
        <Each
          of={[
            "1. In the game, copy the player data again.",
            "2. Paste all of it here: it starts with { and ends with }.",
            "3. Don’t edit it in another app first.",
          ]}
        >
          {(step) => <Text style={[type.bodySmall, { color: colors().textHigh }]}>{step()}</Text>}
        </Each>
      </If>
    </View>
  );
}

/** Whose export it is, and what changes in the app when it is saved. */
function ReviewCard(props: { review: Review; now: number }) {
  const unknown = computed(() => {
    const n = props.review.unknown.length;
    return n === 1
      ? "1 item isn’t recognized yet. It’s saved and will appear after a game data update."
      : `${n} items aren’t recognized yet. They’re saved and will appear after a game data update.`;
  });
  const heroes = computed(() => {
    const [first, ...more] = props.review.heroes;
    return first && `${first.name} ${first.from} → ${first.to}${more.length ? ` + ${more.length} more` : ""}`;
  });
  /** A builder can have company, so those are only counted. */
  const timers = (queue: Review["timers"][number]["queue"]) => {
    const running = props.review.timers.filter((t) => t.queue === queue && (t.endsAt === null || t.endsAt > props.now));
    const [first] = running;
    if (!first) return "";
    return queue !== "builder" && running.length === 1 && first.endsAt !== null
      ? `${first.name} ${duration(first.endsAt - props.now)}`
      : `${running.length} running`;
  };
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Artwork url={props.review.hallArt && artUrl(props.review.hallArt)} size={56} corner={radius.lg} bare />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[type.titleLarge, { color: colors().textHigh, numberOfLines: 1 }]}>{props.review.name}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <If when={props.review.name !== props.review.tag}>
              <Text style={[type.labelMedium, { color: colors().textLow }]}>{props.review.tag}</Text>
            </If>
            <If when={props.review.townHall}>
              {(hall) => (
                <Text
                  style={[
                    type.labelMedium,
                    { color: colors().textHigh, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: colors().surface2 },
                  ]}
                >
                  {`Town Hall ${hall()}`}
                </Text>
              )}
            </If>
          </View>
          <Text style={[type.bodySmall, { color: colors().textMedium }]}>
            {`Copied from the game ${age(props.review.exportedAt, props.now)}`}
          </Text>
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: colors().outlineSubtle }} />
      <Text role="header" style={[type.titleSmall, { color: colors().textHigh }]}>What will change</Text>
      <Change
        icon={Users}
        label="Profile"
        value={props.review.alreadySaved ? "" : props.review.newProfile ? "New profile" : `Updates ${props.review.name}`}
      />
      <Change icon={Crown} label="Heroes" value={heroes() ?? ""} />
      <Change
        icon={Sparkles}
        label="Other upgrades"
        value={props.review.others ? `${props.review.others} ${props.review.others === 1 ? "item" : "items"}` : ""}
      />
      <Change icon={Hammer} label="Builder timers" value={timers("builder")} />
      <Change icon={FlaskConical} label="Lab timer" value={timers("lab")} />
      <Change icon={PawPrint} label="Pet timer" value={timers("pet")} />

      <If when={props.review.alreadySaved}>
        <Note icon={Info} text={`You already imported this copy for ${props.review.name}.`} />
      </If>
      <If when={props.review.older && !props.review.alreadySaved}>
        <Note icon={Info} text="You already have a newer import of this profile. This one is only added to its history." />
      </If>
      <If when={props.review.catalogReady && props.review.unknown.length > 0}>
        <Note icon={Info} text={unknown()} />
      </If>
      <Each of={props.review.warnings}>{(warning) => <Note icon={TriangleAlert} text={`${warning()}.`} />}</Each>
    </Card>
  );
}

/** One thing that changes; without a value it doesn't, and shows nothing. */
function Change(props: { icon: string; label: string; value: string }) {
  return (
    <If when={props.value}>
      <View accessible accessibilityLabel={`${props.label}: ${props.value}`} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Icon icon={props.icon} size={20} tone="medium" />
        <Text style={[type.bodyMedium, { flexGrow: 1, flexShrink: 1, color: colors().textMedium }]}>{props.label}</Text>
        <Text style={[type.titleSmall, { flexShrink: 1, color: colors().textHigh, textAlign: "right" }]}>{props.value}</Text>
      </View>
    </If>
  );
}

/** Nothing once names, costs and artwork are on the device. */
function GameData() {
  const text = computed(() => {
    if (catalogPhase() === "loading") return "Downloading game data";
    return "Game data couldn’t download. You can still import.";
  });
  return (
    <If when={!catalogStatus()}>
      <View style={{ gap: 12 }}>
        <Note icon={Info} text={text()} />
        <If when={catalogPhase() === "failed"}>
          <Action label="Retry download" onPress={() => void syncCatalog(true)} />
        </If>
      </View>
    </If>
  );
}

function Done(props: { review: Review; now: number; onClose: () => void }) {
  const running = computed(() => props.review.timers.filter((t) => t.endsAt !== null && t.endsAt > props.now).length);
  const text = computed(() => {
    const hall = props.review.townHall === null ? "" : ` · Town Hall ${props.review.townHall}`;
    const parts = running() ? [running() === 1 ? "1 timer is running" : `${running()} timers are running`] : [];
    const ended = props.review.timers.filter((t) => t.endsAt !== null && t.endsAt <= props.now);
    if (ended.length) parts.push(ended.length === 1 ? `${ended[0].name} is ready` : `${ended.length} upgrades are ready`);
    return `${props.review.name}${hall} is up to date.${parts.length ? ` ${parts.join(" and ")}.` : ""}`;
  });
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingVertical: GUTTER, paddingHorizontal: gutter(640) }}>
      <View
        style={{
          width: 96,
          height: 96,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radius.xl,
          backgroundColor: colors().readyContainer,
        }}
      >
        <Icon icon={Check} size={48} tone="ready" />
      </View>
      <Text role="header" style={[type.headlineSmall, { color: colors().textHigh }]}>Import complete</Text>
      <Text style={[type.bodyMedium, { color: colors().textMedium, textAlign: "center" }]}>{text()}</Text>
      <Action label="Go to overview" primary onPress={props.onClose} />
    </View>
  );
}

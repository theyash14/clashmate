import { cleanup, Clipboard, computed, createAnimatedValue, effect, lifecycle, reduceMotion, safeArea, Scroll, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh/types";
import { ArrowLeft, ClipboardList, ClipboardPaste, Info, ShieldCheck, TriangleAlert } from "nsh-icon-lucide";
import { BuilderStrip, plural } from "./BuilderStrip";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { age, artUrl, discardImport, type Gain, overview, type Review, reviewImport, saveImport, village } from "./data";
import { RemindersStep } from "./FirstRunScreen";
import { Fact, Facts, Figure, SheetHead } from "./SheetHead";
import { Bar } from "./ui/Bar";
import { Action, IconButton, TextAction } from "./ui/Button";
import { Artwork, Icon } from "./ui/Icon";
import { gutter } from "./ui/layout";
import { SETTLE } from "./ui/motion";
import { Note } from "./ui/Note";
import { colors, radius, type } from "./ui/theme";
import { askPaste, pasteAsked } from "./widget";

const seconds = () => Math.floor(Date.now() / 1000);
const saved = signal(false);
/** The import page shows a saved import: nothing on it is lost when a link leads away. */
export const importSaved = () => saved();
/** How much of the pasted text the screen shows. */
const PREVIEW = 400;
/** The progress of a village: its percentage, and its levels done and left. */
type Levels = { percent: number; done: number; left: number };
function levelsOf(builderBase: boolean): Levels | null {
  const { percent, categories } = overview(builderBase) ?? { percent: null, categories: [] };
  const sum = (of: "current" | "maximum") => categories.reduce((n, c) => n + c[of], 0);
  return percent === null ? null : { percent, done: sum("current"), left: sum("maximum") - sum("current") };
}
type Before = { home: Levels | null; builder: Levels | null };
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
  /** Those before the import was saved, of the same profile. */
  const before = signal<Before | null>(null);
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
      before.set(untracked(() => (village()?.tag === read.tag ? { home: levelsOf(false), builder: levelsOf(true) } : null)));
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
          <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>
            {phase() === "done" ? "Import complete" : "Import player data"}
          </Text>
          <If when={review() && phase() === "idle"}>
            <View style={{ marginRight: -12 }}>
              <TextAction label="Clear" onPress={clear} />
            </View>
          </If>
        </View>
        <If when={phase() === "done" ? review() : null} else={
          <>
            <Scroll
              style={{ flex: 1 }}
              contentStyle={{ paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 24, gap: 16 }}
            >
              <If when={review()}>{(read) => <ReviewCard review={read()} now={now()} />}</If>
              <If when={!review()}>
                <PastedCard
                  pasted={pasted()}
                  reading={phase() === "reading"}
                  problem={error()}
                  onClear={phase() === "idle" ? clear : undefined}
                />
              </If>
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
          {(read) => <Done review={read()} before={before()} now={now()} onClose={props.onDone} />}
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
          key={(step) => step}
        >
          {(step) => <Text style={[type.bodySmall, { color: colors().textHigh }]}>{step()}</Text>}
        </Each>
      </If>
    </View>
  );
}

/** How many finished upgrades the review lists, and the end. */
const FEW = 5;
const MANY = 30;

/** Whose export it is, and what finished since the last one. */
function ReviewCard(props: { review: Review; now: number }) {
  const unknown = computed(() => {
    const n = props.review.unknown.length;
    return n === 1
      ? "1 item isn’t in the game data. It’s saved, but not shown."
      : `${n} items aren’t in the game data. They’re saved, but not shown.`;
  });
  const running = computed(() => props.review.timers.filter((t) => t.endsAt === null || t.endsAt > props.now).length);
  /** A later export of a profile that is there: what finished can be said. */
  const later = computed(() => !props.review.newProfile && !props.review.alreadySaved && !props.review.older && props.review.catalogReady);
  return (
    <View style={{ gap: 20 }}>
      <SheetHead
        name={props.review.name}
        of={[playerHall(props.review), props.review.name !== props.review.tag && props.review.tag].filter(Boolean).join(" · ")}
        level={null}
        to={null}
        detail={`Copied ${age(props.review.exportedAt, props.now)}`}
        art={props.review.hallArt}
      />
      <Facts>
        <If when={props.review.newProfile}>
          <Fact label="Profile" value="New" spoken="New profile" />
        </If>
        <If when={later()}>
          <Fact label="Finished" value={`${props.review.finished}`} spoken={`${plural(props.review.finished, "upgrade")} finished`} />
        </If>
        <Fact label="Running" value={`${running()}`} spoken={`${plural(running(), "upgrade")} running`} />
      </Facts>
      <If when={props.review.gains.length}>
        <Gains title="Since your last import" of={props.review.gains} most={FEW} />
      </If>
      <If when={props.review.alreadySaved}>
        <Note icon={Info} text={`You already imported this copy for ${props.review.name}.`} />
      </If>
      <If when={props.review.older && !props.review.alreadySaved}>
        <Note icon={Info} text="You already have a newer import of this profile. This one is only added to its history." />
      </If>
      <If when={props.review.catalogReady && props.review.unknown.length > 0}>
        <Note icon={Info} text={unknown()} />
      </If>
      <Each of={props.review.warnings} key={(_, i) => i}>{(warning) => <Note icon={TriangleAlert} text={`${warning()}.`} />}</Each>
    </View>
  );
}

const playerHall = (review: Review) => (review.townHall === null ? null : `Town Hall ${review.townHall}`);

/** Finished upgrades with their new level, at most so many. */
function Gains(props: { title: string; of: Gain[]; most: number }) {
  const more = computed(() => props.of.length - props.most);
  return (
    <View>
      <Text role="header" style={[type.titleMedium, { paddingBottom: 4, color: colors().textHigh }]}>{props.title}</Text>
      <Each of={props.of.slice(0, props.most)} key={(_, i) => i}>
        {(gain) => {
          const name = computed(() => (gain().copies > 1 ? `${gain().name} × ${gain().copies}` : gain().name));
          return (
            <View
              accessible
              accessibilityLabel={`${name()}, level ${gain().from} to ${gain().to}`}
              style={{ minHeight: 68, flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 6 }}
            >
              <Artwork url={gain().art && artUrl(gain().art!)} size={56} corner={radius.lg} bare />
              <Text style={[type.titleMedium, { flex: 1, color: colors().textHigh }]}>{name()}</Text>
              <Step from={`${gain().from}`} to={`${gain().to}`} />
            </View>
          );
        }}
      </Each>
      <If when={more() > 0}>
        <Text style={[type.bodyMedium, { paddingTop: 8, color: colors().textMedium }]}>{`And ${more()} more`}</Text>
      </If>
    </View>
  );
}

/** "84 → 85", the new one stronger; without `from` it alone. */
function Step(props: { from: string | null; to: string }) {
  return (
    <Text style={[type.numeralMedium, { fontWeight: 400, color: colors().textMedium }]}>
      {props.from === null ? "" : `${props.from} → `}
      <Text style={{ fontWeight: 600, color: colors().textHigh }}>{props.to}</Text>
    </Text>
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

/** The steps of the result, in milliseconds: the picture and level first, then the bar. */
const CHANGE = { delay: 300, duration: 420 };
const GROW = { delay: 480, duration: 480 };

/** From 0 to 1 once, when it is made; at once when the player asked for less motion. */
function createStep(of: { delay: number; duration: number }) {
  const still = untracked(reduceMotion);
  const at = createAnimatedValue(still ? 1 : 0);
  if (!still) at.timing(1, { ...of, easing: SETTLE });
  return at;
}
type Progress01 = ReturnType<typeof createStep>;

/** The picture of the old level turns into that of the new one; one picture for what looks the same at both. */
function Changing(props: { gain: Gain; at: Progress01; size: number }) {
  const same = props.gain.oldArt === props.gain.art;
  const range = (inputRange: number[], outputRange: number[]) => props.at.interpolate({ inputRange, outputRange });
  return (
    <View style={{ width: props.size, height: props.size }}>
      <If when={!same}>
        <View style={{ position: "absolute", opacity: range([0.45, 0.85], [1, 0]), transform: [{ scale: range([0, 1], [1, 1.06]) }] }}>
          <Figure art={props.gain.oldArt} size={props.size} />
        </View>
      </If>
      <View
        style={{
          opacity: same ? 1 : range([0, 0.55], [0, 1]),
          transform: [{ scale: same ? range([0, 0.5, 1], [1, 1.05, 1]) : range([0, 1], [0.9, 1]) }],
        }}
      >
        <Figure art={props.gain.art} size={props.size} />
      </View>
    </View>
  );
}

const LINE = 72;
/** The old level rolls up to the new one; only the digits that change move. */
function Rolling(props: { from: number; to: number; at: Progress01 }) {
  const places = (() => {
    const length = `${props.to}`.length;
    const [old, now] = [`${props.from}`.padStart(length, " "), `${props.to}`];
    return [...now].map((to, i) => ({ from: old[i], to }));
  })();
  return (
    <View style={{ flexDirection: "row" }}>
      <Each of={places} key={(_, i) => i}>
        {(p) => (
          <View style={{ height: LINE, overflow: "hidden" }}>
            <View style={{ transform: [{ translateY: p().from === p().to ? 0 : props.at.interpolate({ inputRange: [0, 1], outputRange: [0, -LINE] }) }] }}>
              <View style={{ opacity: p().from === p().to ? 1 : props.at.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0] }) }}>
                <Digit text={p().from} />
              </View>
              <If when={p().from !== p().to}>
                <View style={{ opacity: props.at.interpolate({ inputRange: [0.2, 0.9], outputRange: [0, 1] }) }}>
                  <Digit text={p().to} />
                </View>
              </If>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}
function Digit(props: { text: string }) {
  return (
    <Text allowFontScaling={false} style={[type.displaySmall, { fontSize: 60, lineHeight: LINE, height: LINE, fontWeight: 400, color: colors().textHigh }]}>
      {props.text}
    </Text>
  );
}

/** What the import added up to: the greatest upgrade, else the player's hall, then the progress and the rest. */
function Done(props: { review: Review; before: Before | null; now: number; onClose: () => void }) {
  const best = computed(() => props.review.gains[0] ?? null);
  const change = createStep(CHANGE);
  /** The bar starts where it was before the import. */
  const grown = signal(untracked(reduceMotion));
  const growing = setTimeout(() => grown.set(true), GROW.delay);
  cleanup(() => clearTimeout(growing));
  const enter = createStep({ delay: 0, duration: 200 });
  const rest = computed(() => props.review.gains.slice(1));
  /** The village it is about: the Builder Base only when nothing finished in the other. */
  const builder = computed(() => best() !== null && props.review.gains.every((g) => g.builder));
  const levels = computed(() => (props.review.older ? null : levelsOf(builder())));
  const before = computed(() => props.before?.[builder() ? "builder" : "home"] ?? null);
  /** Only when it went up: a new hall allows more levels, which makes it less. */
  const from = computed(() => {
    const [old, percent] = [before()?.percent, levels()?.percent ?? 0];
    return old !== undefined && old < percent ? `${old}%` : null;
  });
  /** Most imports move the percentage too little to see, so the levels are counted as well. */
  const counted = computed(() => {
    const { done, left } = levels() ?? { done: 0, left: 0 };
    const gained = before() ? done - before()!.done : 0;
    return [gained > 0 && `${plural(gained, "level")} gained`, left ? `${plural(left, "level")} left` : "All at the maximum"].filter(Boolean).join(" · ");
  });
  const text = computed(() => {
    if (props.review.older) return "Added to its history. You already have a newer import of this profile.";
    if (props.review.newProfile || !props.review.catalogReady) return playerHall(props.review);
    return "Nothing finished since your last import";
  });
  return (
    <View style={{ flex: 1, opacity: enter }}>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(640), paddingTop: 8, paddingBottom: 24, gap: 28 }}>
        <View style={{ alignItems: "center", gap: 4 }}>
          <If when={best()} else={<Figure art={props.review.hallArt} size={212} />}>
            {(gain) => <Changing gain={gain()} at={change} size={212} />}
          </If>
          <If
            when={best()}
            else={
              <>
                <Text style={[type.headlineSmall, { marginTop: 8, textAlign: "center", color: colors().textHigh }]}>{props.review.name}</Text>
                <If when={text()}>
                  {(t) => <Text style={[type.bodyMedium, { textAlign: "center", color: colors().textMedium }]}>{t()}</Text>}
                </If>
              </>
            }
          >
            {(gain) => (
              <View accessible accessibilityLabel={`${gain().name}, level ${gain().from} to ${gain().to}`} style={{ alignItems: "center" }}>
                <Text style={[type.titleMedium, { marginTop: 8, textAlign: "center", color: colors().textMedium }]}>
                  {gain().copies > 1 ? `${gain().name} × ${gain().copies}` : gain().name}
                </Text>
                <Rolling from={gain().from} to={gain().to} at={change} />
                <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{`Up from level ${gain().from}`}</Text>
              </View>
            )}
          </If>
        </View>
        <If when={levels()}>
          {(of) => (
            <View accessible accessibilityLabel={`${of().percent}% of all levels done${from() ? `, ${from()} before` : ""}. ${counted()}`} style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Text style={[type.titleMedium, { flex: 1, color: colors().textHigh }]}>{builder() ? "Builder Base levels" : "All levels"}</Text>
                <Step from={from()} to={`${of().percent}%`} />
              </View>
              <Bar percent={grown() ? of().percent : (before()?.percent ?? of().percent)} color={colors().ready} height={8} moves={GROW.duration} />
              <Text style={[type.bodySmall, { color: colors().textMedium }]}>{counted()}</Text>
            </View>
          )}
        </If>
        <If when={rest().length}>
          <Gains title="Also finished" of={rest()} most={MANY} />
        </If>
      </Scroll>
      <View style={{ gap: 8, paddingHorizontal: gutter(640), paddingTop: 4, paddingBottom: 16 + safeArea().bottom }}>
        <If when={props.review.older ? null : overview(builder())?.builders}>
          {(builders) => <BuilderStrip builders={builders()} now={props.now} />}
        </If>
        <Action label="Go to overview" primary onPress={props.onClose} />
      </View>
    </View>
  );
}

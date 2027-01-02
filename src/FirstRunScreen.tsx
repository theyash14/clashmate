import { computed, Image, safeArea, Scroll, signal, Text, View, windowSize, type JSX } from "nsh";
import { BackHandler } from "nsh/mobile";
import { ArrowLeft, Bell, ClipboardPaste, CloudOff, Download, Hammer, ShieldCheck, Timer } from "nsh-icon-lucide";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { figureUrl, overview } from "./data";
import { setSwitch } from "./reminders";
import { Next } from "./TimersScreen";
import { Action, IconButton, TextAction } from "./ui/Button";
import { createArtwork, Icon } from "./ui/Icon";
import { gutter, low } from "./ui/layout";
import { Note } from "./ui/Note";
import { colors, divider, type } from "./ui/theme";

/** Shows while there is no profile: the welcome, then how to copy the export. The reminders follow the first import. */
export function FirstRunScreen(props: { top: boolean; onPaste: () => void; onRestore: () => void }) {
  const adding = signal(false);
  BackHandler.on("press", () => {
    if (!props.top || !adding()) return false;
    adding.set(false);
    return true;
  });
  return (
    <If when={adding()} else={<Welcome onStart={() => adding.set(true)} onRestore={props.onRestore} />}>
      <Step
        title="Add your first profile"
        onBack={() => adding.set(false)}
        actions={<Action label="Paste from clipboard" icon={ClipboardPaste} primary onPress={props.onPaste} />}
      >
        <Steps
          of={[
            ["Open the game’s settings", "In Clash of Clans, go to Settings › More Settings."],
            ["Copy your player data", "Tap Data Export, then tap Copy."],
            ["Paste it here", "You see what is in it before it is saved."],
          ]}
        />
        <Note icon={ShieldCheck} text="Your data stays on this device. Only your player tag is sent, to fetch official stats." />
      </Step>
    </If>
  );
}

/** The heroes of the welcome, the first one behind the others. */
const HEROES = ["grand_warden", "barbarian_king", "archer_queen"].map((name) => figureUrl(`heroes/${name}/icon.webp`));

/** What the app is, under three heroes of the game. Without a connection they are left out. */
function Welcome(props: { onStart: () => void; onRestore: () => void }) {
  /** On a smaller phone the heroes leave room for the text. */
  const scale = computed(() => Math.min(1, windowSize().width / 390, windowSize().height / 844));
  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <Scroll style={{ flex: 1 }} contentStyle={{ flexGrow: 1, justifyContent: "flex-end", paddingHorizontal: gutter(560), paddingTop: 24, paddingBottom: 24, gap: 40 }}>
        <If when={!low()}>
          <View style={{ width: 350 * scale(), height: 330 * scale(), alignSelf: "center" }}>
            <Hero url={HEROES[0]} size={210 * scale()} left={70 * scale()} bottom={120 * scale()} />
            <Hero url={HEROES[1]} size={220 * scale()} left={-22 * scale()} bottom={0} />
            <Hero url={HEROES[2]} size={220 * scale()} left={152 * scale()} bottom={0} />
          </View>
        </If>
        <View style={{ gap: 12 }}>
          <Text role="header" style={[type.welcome, { color: colors().textHigh }]}>ClashMate</Text>
          <Text style={[type.bodyLarge, { color: colors().textMedium }]}>
            Track upgrades, heroes and timers for all your Clash of Clans accounts.
          </Text>
          <GameData />
        </View>
      </Scroll>
      <Actions>
        <Action label="Get started" primary onPress={props.onStart} />
        <TextAction label="Restore backup" onPress={props.onRestore} />
      </Actions>
    </View>
  );
}

function Hero(props: { url: string; size: number; left: number; bottom: number }) {
  const art = createArtwork(() => props.url);
  return (
    <If when={art.url()}>
      {(url) => (
        <Image
          src={url()}
          onError={art.fail}
          style={{ position: "absolute", left: props.left, bottom: props.bottom, width: props.size, height: props.size, objectFit: "contain" }}
        />
      )}
    </If>
  );
}

/** After the first import. Only "Turn on reminders" asks for Android's permission; either way the app goes on. */
export function RemindersStep(props: { onDone: () => void }) {
  const asking = signal(false);
  const now = Math.floor(Date.now() / 1000);
  /** The player's own next upgrade, which shows what a reminder is for; without the game data it has no name. */
  const next = computed(() => (catalogStatus() && overview(false)?.timers.find((timer) => timer.endsAt > now)) || null);
  const turnOn = async () => {
    asking.set(true);
    try {
      // They can be off from before all data was deleted.
      if (await setSwitch("timer_finished", true)) for (const key of ["builder_free", "lab_free", "clock_tower"] as const) await setSwitch(key, true);
    } finally {
      props.onDone();
    }
  };
  return (
    <Step
      title="Get notified"
      actions={
        <>
          <Action label="Turn on reminders" icon={Bell} primary disabled={asking()} onPress={() => void turnOn()} />
          <TextAction label="Not now" disabled={asking()} onPress={props.onDone} />
        </>
      }
    >
      <If when={low() ? null : next()}>{(timer) => <Next timer={timer()} now={now} />}</If>
      <View>
        <Reason icon={Timer} title="An upgrade is finished" detail="For timers with a reminder turned on" />
        <Reason icon={Hammer} title="A builder is free" divided />
      </View>
    </Step>
  );
}

function Actions(props: { children: JSX.Element }) {
  return (
    <View style={{ gap: 4, paddingHorizontal: gutter(560), paddingTop: 12, paddingBottom: 24 + safeArea().bottom }}>
      {props.children}
    </View>
  );
}

function Step(props: { title: string; onBack?: () => void; actions: JSX.Element; children: JSX.Element }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, justifyContent: "center", paddingHorizontal: gutter(560) - 12 }}>
        <If when={props.onBack}>{(back) => <IconButton icon={ArrowLeft} label="Back" onPress={() => back()()} />}</If>
      </View>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(560), paddingTop: 8, paddingBottom: 24, gap: 32 }}>
        <Text role="header" style={[type.headlineLarge, { color: colors().textHigh }]}>{props.title}</Text>
        {props.children}
      </Scroll>
      <Actions>{props.actions}</Actions>
    </View>
  );
}

/** Numbered steps, one under the other. */
function Steps(props: { of: [title: string, detail: string][] }) {
  return (
    <View style={{ gap: 28 }}>
      <Each of={props.of} key={(step) => step[0]}>
        {(step, i) => (
          <View accessible accessibilityLabel={`${i() + 1}. ${step()[0]}. ${step()[1]}`} style={{ flexDirection: "row", gap: 16 }}>
            <Text maxFontSizeMultiplier={1.4} style={[type.displaySmallLight, { width: 36, color: colors().textHigh }]}>{`${i() + 1}`}</Text>
            <View style={{ flex: 1, gap: 2, paddingTop: 6 }}>
              <Text style={[type.titleMedium, { color: colors().textHigh }]}>{step()[0]}</Text>
              <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{step()[1]}</Text>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** What a notification comes for. */
function Reason(props: { icon: string; title: string; detail?: string; divided?: boolean }) {
  return (
    <View accessible style={[divider(props.divided === true), { flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 16 }]}>
      <Icon icon={props.icon} tone="medium" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.titleMedium, { color: colors().textHigh }]}>{props.title}</Text>
        <If when={props.detail}>{(text) => <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{text()}</Text>}</If>
      </View>
    </View>
  );
}

/** Nothing once the game data is here. An import works without it. */
function GameData() {
  const failed = () => catalogPhase() === "failed";
  return (
    <If when={!catalogStatus() && catalogPhase() !== "idle"}>
      <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon icon={failed() ? CloudOff : Download} size={18} tone="medium" />
        <Text style={[type.bodySmall, { flex: 1, color: colors().textMedium }]}>
          {failed() ? "Game data couldn’t download. You can still import." : "Downloading game data"}
        </Text>
        <If when={failed()}>
          <TextAction label="Retry" onPress={() => void syncCatalog(true)} />
        </If>
      </View>
    </If>
  );
}

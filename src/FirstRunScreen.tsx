import { safeArea, Scroll, signal, Text, View, type JSX } from "nsh";
import { BackHandler } from "nsh/mobile";
import { Bell, ClipboardList, ClipboardPaste, CloudOff, Crown, Download, Hammer, Timer } from "nsh-icon-lucide";
import { catalogPhase, catalogStatus, syncCatalog } from "./catalog";
import { Action, TextAction } from "./controls";
import { FocusCard } from "./FocusCard";
import { Icon, iconImage } from "./Icon";
import { setSwitch } from "./reminders";
import { colors, divider, radius, type } from "./theme";
import { gutter } from "./layout";

const crown = iconImage(Crown, 40);

/** Shows while there is no profile: the welcome, then how to copy the export. The reminders follow the first import. */
export function FirstRunScreen(props: { top: boolean; onPaste: () => void; onRestore: () => void }) {
  const adding = signal(false);
  BackHandler.on("press", () => {
    if (!props.top || !adding()) return false;
    adding.set(false);
    return true;
  });
  return (
    <If
      when={adding()}
      else={
        <Step
          icon={Crown}
          title="ClashMate"
          body="Track upgrades, heroes and timers for all your Clash of Clans accounts."
          actions={
            <>
              <Action label="Get started" primary onPress={() => adding.set(true)} />
              <TextAction label="Restore backup" onPress={props.onRestore} />
            </>
          }
        >
          <GameData />
          <Example />
        </Step>
      }
    >
      <Step
        icon={ClipboardList}
        title="Add your first profile"
        actions={<Action label="Paste from clipboard" icon={ClipboardPaste} primary onPress={props.onPaste} />}
      >
        <Lines
          of={[
            "In Clash of Clans, go to Settings › More Settings.",
            "Tap Data Export, then tap Copy.",
            "Come back here and paste it.",
          ]}
        />
      </Step>
    </If>
  );
}

/** After the first import. Only "Turn on reminders" asks for Android's permission; either way the app goes on. */
export function RemindersStep(props: { onDone: () => void }) {
  const asking = signal(false);
  const turnOn = async () => {
    asking.set(true);
    try {
      // They can be off from before all data was deleted.
      if (await setSwitch("timer_finished", true)) await setSwitch("builder_free", true);
    } finally {
      props.onDone();
    }
  };
  return (
    <Step
      icon={Bell}
      title="Get notified"
      actions={
        <>
          <Action label="Turn on reminders" icon={Bell} primary disabled={asking()} onPress={() => void turnOn()} />
          <TextAction label="Not now" disabled={asking()} onPress={props.onDone} />
        </>
      }
    >
      <Lines
        icons={[Timer, Hammer]}
        of={[
          "When an upgrade finishes, for timers with a reminder turned on",
          "When a builder is free",
        ]}
      />
    </Step>
  );
}

function Step(props: { icon: string; title: string; body?: string; actions: JSX.Element; children?: JSX.Element }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors().background, paddingTop: safeArea().top }}>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(560), paddingTop: 40, paddingBottom: 24, gap: 24 }}>
        <View style={{ gap: 12 }}>
          <View
            style={{
              width: 96,
              height: 96,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.xl,
              backgroundColor: colors().surface1,
            }}
          >
            <Icon icon={props.icon} size={40} tone="high" />
          </View>
          <Text role="header" style={[type.headlineLarge, { color: colors().textHigh }]}>{props.title}</Text>
          <If when={props.body}>
            {(body) => <Text style={[type.bodyLarge, { color: colors().textMedium }]}>{body()}</Text>}
          </If>
        </View>
        {props.children}
      </Scroll>
      <View style={{ gap: 4, paddingHorizontal: gutter(560), paddingTop: 12, paddingBottom: 24 + safeArea().bottom }}>
        {props.actions}
      </View>
    </View>
  );
}

/** Numbered steps, or lines with their icons. */
function Lines(props: { of: string[]; icons?: string[] }) {
  return (
    <View>
      <Each of={props.of}>
        {(line, i) => (
          <View accessible accessibilityLabel={line()} style={[divider(i() > 0), { flexDirection: "row", gap: 12, paddingVertical: 12 }]}>
            <If
              when={props.icons?.[i()]}
              else={
                <View
                  style={{
                    minWidth: 28,
                    minHeight: 28,
                    alignSelf: "flex-start",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: radius.sm,
                    backgroundColor: colors().surface2,
                  }}
                >
                  <Text style={[type.numeralSmall, { color: colors().textHigh }]}>{`${i() + 1}`}</Text>
                </View>
              }
            >
              {(icon) => <Icon icon={icon()} tone="medium" />}
            </If>
            <Text style={[type.bodyMedium, { flex: 1, color: colors().textHigh }]}>{line()}</Text>
          </View>
        )}
      </Each>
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

const HOUR = 3600;

/** What a tracked upgrade looks like; nothing here is the player's. */
function Example() {
  return (
    <FocusCard
      label="Example"
      time="3d 4h"
      title="Archer Queen"
      detail="Level 90 → 91"
      art="heroes/archer_queen/icon.webp"
      placeholder={crown}
      endsAt={76 * HOUR}
      seconds={168 * HOUR}
      now={0}
      accessibilityLabel="Example: Archer Queen, level 90 → 91, 3 days 4 hours left"
    />
  );
}

import { effect, lifecycle, mount, safeArea, setColorScheme, signal, untracked, UrlScheme, View } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { Move } from "clashmate-core";
import { syncCatalog } from "./src/catalog";
import { dataDir, profiles, theme } from "./src/data";
import { FirstRunScreen } from "./src/FirstRunScreen";
import { HistoryScreen } from "./src/HistoryScreen";
import { HomeScreen } from "./src/HomeScreen";
import { ImportScreen, importSaved } from "./src/ImportScreen";
import { LicenseScreen, LicensesScreen } from "./src/LicensesScreen";
import { MoveScreen } from "./src/MoveScreen";
import { follow, keepPlace, page, reopen } from "./src/place";
import { keepOfficial } from "./src/player";
import { ReminderScreen } from "./src/ReminderScreen";
import { keepReminders } from "./src/reminders";
import { RestoreScreen } from "./src/RestoreScreen";
import { SettingsScreen } from "./src/SettingsScreen";
import { colors } from "./src/theme";
import { syncUpdate } from "./src/update";
import { askPaste, keepWidget, pasteLink } from "./src/widget";

/** The appearance the player chose; without one the app follows the system. */
function applyTheme() {
  const chosen = untracked(theme);
  if (chosen !== "system") setColorScheme(chosen);
}

/** The data of the Kotlin app comes first: nothing may show or change before it is here. */
function App() {
  const moving = signal(Move.needed(dataDir) === "yes");
  applyTheme();
  const done = () => {
    applyTheme();
    moving.set(false);
  };
  return (
    // Beside a camera cutout or system bars the app shows only its background.
    <View style={{ flex: 1, backgroundColor: colors().background, paddingLeft: safeArea().left, paddingRight: safeArea().right }}>
      <If when={moving()} else={<Main />}>
        <MoveScreen onDone={done} />
      </If>
    </View>
  );
}

type Route = "home" | "import" | "first-import" | "restore" | "first-restore" | "reminders" | "history" | "settings" | "licenses" | { license: string };

function Main() {
  const above = untracked(profiles).length > 0 ? reopen() : null;
  const stack = createNavStack<Route>(above ? ["home", above] : ["home"]);
  keepPlace(() => stack.routes()[1]);
  keepReminders();
  keepWidget();
  keepOfficial();
  UrlScheme.on("open", ({ url }) => {
    // An import that is being reviewed stays: its text is not kept.
    const importing = ["import", "first-import"].includes(String(untracked(stack.routes).at(-1)));
    const paste = pasteLink(url);
    if (paste) {
      // Without the widget's token it is only the page, with its own Paste button.
      if (paste.own) askPaste();
      if (!importing) stack.push(paste.own && untracked(profiles).length === 0 ? "first-import" : "import");
      return;
    }
    if (follow(url) && (!importing || untracked(importSaved))) stack.popToRoot();
  });
  /** Back to the Overview, or to the first run when no profile is left. */
  const restart = () => {
    page.set("overview");
    stack.popToRoot();
  };
  // At the start and on each return to the app; both ask at most once a day.
  effect(() => {
    if (lifecycle() !== "active") return;
    untracked(() => {
      void syncCatalog();
      void syncUpdate();
    });
  });
  return (
    <NavStack state={stack} style={{ flex: 1 }}>
      {(route) => (
        <NavPage headerVisible={false}>
          {route === "import" || route === "first-import" ? (
            // From History or the settings too: the saved import shows on the Overview.
            <ImportScreen first={route === "first-import"} onBack={() => stack.pop()} onDone={restart} />
          ) : route === "restore" || route === "first-restore" ? (
            <RestoreScreen first={route === "first-restore"} onBack={() => stack.pop()} onDone={restart} />
          ) : route === "reminders" ? (
            <ReminderScreen onBack={() => stack.pop()} />
          ) : route === "settings" ? (
            <SettingsScreen
              onBack={() => stack.pop()}
              onImport={() => stack.push("import")}
              onRestore={() => stack.push("restore")}
              onLicenses={() => stack.push("licenses")}
              onDeleted={restart}
            />
          ) : route === "licenses" ? (
            <LicensesScreen onBack={() => stack.pop()} onOpen={(license) => stack.push({ license })} />
          ) : typeof route === "object" ? (
            <LicenseScreen id={route.license} onBack={() => stack.pop()} />
          ) : route === "history" ? (
            <HistoryScreen onBack={() => stack.pop()} onImport={() => stack.push("import")} />
          ) : (
            <If
              when={profiles().length > 0}
              else={
                <FirstRunScreen
                  top={stack.routes().length === 1}
                  onPaste={() => {
                    askPaste();
                    stack.push("first-import");
                  }}
                  onRestore={() => stack.push("first-restore")}
                />
              }
            >
              <HomeScreen
                top={stack.routes().length === 1}
                onImport={() => stack.push("import")}
                onReminders={() => stack.push("reminders")}
                onHistory={() => stack.push("history")}
                onSettings={() => stack.push("settings")}
              />
            </If>
          )}
        </NavPage>
      )}
    </NavStack>
  );
}

mount(() => <Window id="main">{App}</Window>);

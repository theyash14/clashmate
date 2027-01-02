# ClashMate

ClashMate is an Android companion app for Clash of Clans. Players keep several profiles on one phone, paste the JSON the
game exports, and see progress, upgrades, history and upgrade timers with reminders. It is built with
[Native Shell](https://nsh.dev) (NSH): the screens in TSX, the data and rules in Rust.

This project is the maintained app, `com.theyash.clashmate`. Version 1.0.0 replaced the Kotlin app on 23 December 2026.
This file has the binding rules; the guides in `docs/` explain how things work and give way to it. Change both together.

## Sources of truth

| Source | Where | Owns |
|---|---|---|
| Backend guide | `../clashmate-api/AGENTS.md` | API contract, product and data ownership |
| This file | here | The app: rules, architecture, storage, releases |
| Elyx design | `../clashmate-design` | Look, composition, tokens, component states |

When they disagree, that order counts, and all three count more than the code. Don't change the backend or the design as
a side effect of work here. The Kotlin app before it, and everything up to 25 December 2026, is in Yash's private repository
`clashmate-archive`; it no longer decides anything.

## Never

- **Never uninstall or clear `com.theyash.clashmate`** on a phone: that deletes the player's data. Update in place only.
  When Android refuses an update, stop.
- **Ask Yash before every install on a phone.** One yes covers one install.
- Never read the clipboard, or print, log, commit or upload a real export, a real player tag or an official answer.
- Never open, copy or commit the signing key, its password or its credential file. Yash runs the signing step.
- Never push to `main`, tag, release or make the repository public without being asked. Changes go through a pull request.
- Never push anything here from `clashmate-archive` or the local project `clashmate-nsh`: old commits in both hold a real player tag.
- Never let an app with made-up data reach the live server: switch the emulator's network off first, or build a copy
  that points at a server on this PC.

## Product rules

**The app owns** profiles, exports and their checks, imported and official history, the stored game data, progress, timers,
reminders and deletion. **The backend owns** access to the official API, the game data and stable errors.

Not wanted without a new decision: accounts, uploads or cloud sync of player data, server-side history or timers, polling
in the background, push notifications, a planner, a paid version, iOS.

- **Profiles** are local and named by the player tag. A tag is trimmed, put in capitals, `O` becomes `0`, one leading `#`
  is dropped, and 3 to 15 characters of `0289PYLQGRJCUV` must remain. It is stored and requested with the `#`. The backend
  does the same; `player_tag_parity.tsv` keeps both alike.
- **Imports** are checked, shown for review, then saved whole or not at all. Each adds a snapshot. They are the player's:
  never removed automatically.
- **Which value counts.** Buildings, traps, helpers and timers come from the export; trophies, clan, league and wins from
  the official data. Heroes, troops, spells, pets and equipment show the official level when it was fetched after the
  export and is not lower. Both are kept, and the detail sheet names the export's when it differs.
- **Game data** gives names, costs, times, limits and pictures. Items it lacks are saved and show once the game data has them;
  the app doesn’t mention them, as a player can do nothing about it.
- **Gold Pass** boosts are set by the player for each profile and end with the season. They lower the cost and time of the
  next upgrades; what all levels still cost stays at the full price. A new season asks for them
  again, once, and when two imports point to a boost that is not set, it asks; it never sets one itself. The rules are in [docs/data.md](docs/data.md).
- **Events** of the game are worked out from fixed dates, without a network; each has a reminder of its own.
- **Timers** end at the export's time plus their seconds, earlier while a potion, a magic snack or the Clock Tower runs. Only the end is stored, in UTC.
- **Reminders** are opt-in, and there is at most one for each deadline of a timer. Permission is asked when a reminder is turned on.
  They come at the exact time; there is no setting for that.
- **The widget** shows the open profile's builders and timers, in free rows the shortest upgrades, and saves nothing. Its paste button leads to the same review as
  every import; the clipboard is read only with the button's one-use token, never for a link alone.
- **App updates** come from the newest release on GitHub. The app looks at most once a day and downloads only when the
  player presses Update; Android installs it only with the same key and the player's yes. ClashMate Dev never looks.
- **Backup** is a file the player saves where they choose, and restores by choosing it. It is as private as an export, so nothing
  logs it. Restoring only adds what is missing, after a review, in one transaction.
- **Offline first.** Screens read the database. A failed refresh keeps what is there and says so.

## Backend

`https://clashmate.theyash.xyz` answers `GET /v1/catalog` (with an ETag) and `GET /v1/players/{tag}`. `/health` and
`/ready` are for diagnosis; the app never calls them. Errors are `{ "error": { "code", "message", "requestId" } }` with the
codes in `src/player.ts`. Only the tag is ever sent. Pictures come from `https://assets.clashk.ing`,
and the league's icon and the clan's badge from Supercell's `https://api-assets.clashofclans.com`, as the official data names them. NSH allows no hosts
but the ones listed in `nsh.json`; only its updater also asks GitHub, about the repository named there.

## Architecture

```text
TSX screens (src/)  ->  exported Rust functions (upgrades.rs)  ->  rules and SQLite (ext/clashmate-core)
                    ->  nsh-alarms (modules/)                  ->  Android's AlarmManager
                    ->  nsh-save (modules/)                    ->  Android's dialog to save a file
                    ->  nsh-widget (modules/)                  ->  the home screen widget
```

- Rules, checks and SQL belong in Rust; TSX shows what Rust returns. Don't work out progress, limits or deadlines in TSX.
- The network is only in `src/catalog.ts`, `src/player.ts`, `src/widget.ts` (pictures for the widget, which itself never goes online) and,
  through NSH's updater, `src/update.ts`. Rust checks a whole answer before it saves any of it.
- After a change, `changed()` in `src/data.ts` makes the screens read again. There is no second store.
- Colours come from `theme.json` through `src/ui/theme.ts`; screens never name a colour, text size or corner themselves. Shared
  controls are in `src/ui/`, each on its counterpart in `nsh/base`, which screens never import. Icons are Lucide, from
  `nsh-icon-lucide`. The rules, the controls and all motion are in [DESIGN.md](DESIGN.md); keep it up to date.
- A signal that more than one file needs stays private in its file, with functions to read and set it. `<Each>` always has a `key`.
- A text says only what the screen doesn't show already, in plain words: no slogans, no all-caps labels, and one word for
  one thing ("import").
- Touch targets are at least 48dp, text contrast at least 4.5:1, and every control has a name for screen readers.

More: [docs/architecture.md](docs/architecture.md).

## Storage

The database is SQLite through `rusqlite`; `SCHEMA_VERSION` is in `db.rs`. For a change, raise it, add a step to `upgrade`
that keeps every row, and add a test that starts from the version before. Never drop or remake a player's data. What the player
cannot get back otherwise also belongs in the backup (`backup.rs`); a file from an earlier version must stay readable.
`allowBackup` stays `false`.

The files of the Kotlin app are moved once and deleted at the next start of the app, never before (`legacy.rs`). More: [docs/data.md](docs/data.md).

## Commands

```sh
nsh check                                           # types, Rust and TSX
nsh test                                            # all tests; add a path or --filter for some
nsh test --coverage                                 # and which lines of the screens they run
nsh package --target android --abi arm64-v8a        # ClashMate Dev, in .nsh/out
```

`nsh.json` has the ID of **ClashMate Dev**, `com.theyash.clashmate.dev`, on purpose: whatever `nsh run` or `nsh package`
builds installs beside the real app and never over it. Never put the real ID there, and never pass it with `--id`. Only
the release workflow and `tools/release.ps1` build the real app, as both sign. A `v*` tag starts the workflow: push one, or start it by
hand, only when Yash asks; only Yash runs the script. The version and build number are in `nsh.json`.

NSH is held to `>=0.12.0, <0.13`, and the workflows in `.github/workflows` name the exact version. Read its release notes
and run everything here again before raising it, and raise it in both places. `rust.lock` fixes the versions of all Rust
libraries for the workflows: after an upgrade or a change in dependencies, copy `.nsh/rust/Cargo.lock` over it.

## Working here

- Write a test with each fix or feature; it must run without network, a phone or real data ([docs/testing.md](docs/testing.md)).
- Look at a changed screen in light and dark, and compare it with the design (`elyx render`).
- Run `nsh check` and `nsh test` before each commit; CI runs them again and builds for Android on every pull request. After changing Java, run `modules/nsh-alarms/build-java.ps1` or, for the widget and
  its layouts, `modules/nsh-widget/build-aar.ps1`; after
  changing dependencies, `python tools/licenses.py`.
- The code is under GPL-3.0 (`LICENSE`). Take in only code and libraries whose license allows that, and name the source
  and license of copied code in its file.
- Commit locally in small steps. Releases follow [docs/releasing.md](docs/releasing.md).

## On this PC

- This is a Windows PC. The `nsh` commands work in PowerShell and Git Bash; the `.ps1` tools need PowerShell. For
  Android builds from Git Bash, set `JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"`.
- Use the `nsh` and `nsh-design-guides` skills for NSH work, and the `elyx` skill to read the design.
- A build after a change in Rust takes up to 20 minutes for each kind of processor, so run it in the background. After a
  change in TSX alone it takes seconds.
- Files can have Windows line endings. Don't run `cargo fmt`: the code is not formatted with it.

## Known gaps

- Released for 64-bit ARM phones only.
- No tests run on a device automatically, and there are no reference pictures of the screens.
- Tried on an emulator only: a tablet's screen, and TalkBack. Not tried: other launchers for the widget.
- Game data is not updated in the background, only when the app is open.
- The code that moves the Kotlin app's data (`legacy.rs`, `MoveScreen.tsx`, `OldAlarms.java`) has to stay as long as someone can still update from 0.6.

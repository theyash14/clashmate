# Releasing

The release workflow on GitHub (`.github/workflows/release.yml`) builds and signs the real app, `com.theyash.clashmate`, with
NSH's own `nsh package`, and drafts a GitHub release with it. `tools/release.ps1` does the same on this PC without GitHub.

Android installs an update only with the same key and a higher build number, and otherwise refuses it and changes nothing.
1.0.0 has build 100; each release after it adds one.

From 1.1.1 on, an installed app finds the next release by itself: it reads `latest.json` of the newest published release,
which has the version and the APK's size and SHA-256. So **publishing a release offers it to everybody**, and a release
without `latest.json`, such as one built with `tools/release.ps1`, stops that until the next one with it. A draft or a
pre-release is not offered. `latest.json` is not signed: Android's check of the app's key is what protects an update.

## A new version

1. Raise `version` and `build` in `nsh.json`, and the version badge in `README.md`, in a pull request, and merge it when CI passes.
   The same pull request adds `docs/releases/<version>.md`: what is new, in words a player understands. The app shows it before
   the update, and the draft has it with `installing.md` below. It takes sentences, titles in `**bold**` and `- ` items, nothing else.
   Then wait until CI has also passed on `main`: the release workflow doesn't repeat the tests, and stops if CI has not
   passed for exactly that commit. CI skips commits that only change guides. To release one, start CI by hand on `main` first.
2. When Yash asks for the release, tag that commit on `main`: `git tag v1.0.1`, then `git push origin v1.0.1`. The workflow
   also stops if the tag is not the version in `nsh.json`, or the ID or key is wrong. The signed app,
   `clashmate-arm64-v8a.apk`, is then in a draft on the releases page, for Yash to publish, with `latest.json` for the updater. The APK's name has no version: the
   release has it, and GitHub shows the file's SHA-256. Started by hand, the workflow makes no release and only keeps the
   signed app with the run for a week. The key and its password are secrets of the GitHub environment `release`.

   Or **Yash** builds and signs it on this PC, into `release/`, which Git ignores. There the names have the version and build:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\tools\release.ps1
   ```

   The key and the credential file with its password are in `..\signing`. The password is there for NSH only while the
   script runs, and is never shown. The script never replaces a version that is in `release/`. It takes seconds after a
   change in TSX, and up to 20 minutes after one in Rust.
3. Check the ID, the build number and the key of the file, with the tools of the Android SDK:

   ```powershell
   aapt2 dump badging <file>
   apksigner verify --print-certs <file>
   ```

   The certificate's SHA-256 must be `9e40628ea4b6d62e36caff45e22825ad3edc9306ba4e01db753137f08e11f39b`.
4. Once Yash has said yes to this install, and with only the phone connected:

   ```powershell
   adb install -r <file>
   ```

   **Never uninstall to get past an error: that deletes all data.**
5. Open the app and compare profiles, levels, timers and settings with what was there before.

A change in the database or in `legacy.rs` is first tried on an emulator, with a temporary key and made-up data.

## Reading a native crash

Releases made on GitHub, 1.0.1 included, have no symbols, so their crash logs show addresses instead of function names.
Versions built on this PC with `tools/release.ps1` have a `-symbols.so` beside the APK, the library with those names. Copy
the one of the crashed version to a folder as `libnsh.so`, and run `ndk-stack -sym <folder> -dump <crash log>` from the NDK.

## The spare Kotlin app

`release/clashmate-back-0.6.1.apk` is the signed Kotlin app 0.6.0 with build 900. `adb install -r` puts it over this app in
place while the phone has a lower build. It shows the data as it was at the switch, without anything imported since.
After that, this app needs a build above 900 to come back. The file can be deleted from January 2027 on.

## Keep safe

Without the key, no update can ever be installed over the app. Keep copies in a private place outside this PC, never in Git
or a chat:

- the folder `..\signing`
- the password itself, in a password manager: the credential file cannot be opened on another PC or by another account
- this project, with its `.git`, and the signed files in `release/`

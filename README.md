<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/header/surface.svg?title=ClashMate&amp;subtitle=Android%20companion%20app%20for%20Clash%20of%20Clans&amp;logo=false&amp;height=170&amp;mode=dark">
    <img alt="ClashMate, an Android companion app for Clash of Clans" src="https://shieldcn.dev/header/surface.svg?title=ClashMate&amp;subtitle=Android%20companion%20app%20for%20Clash%20of%20Clans&amp;logo=false&amp;height=170&amp;mode=light">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/theyash14/clashmate/releases"><img alt="The last release and all downloads" src="https://shieldcn.dev/group/github/release/theyash14/clashmate+github/dt/theyash14/clashmate.svg?variant=branded&amp;size=sm"></a>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Android-8_or_newer.svg?variant=outline&amp;size=sm&amp;logo=android&amp;mode=dark"><img alt="Android 8 or newer" src="https://shieldcn.dev/badge/Android-8_or_newer.svg?variant=outline&amp;size=sm&amp;logo=android&amp;mode=light"></picture>
  <br>
  <a href="https://nsh.dev"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Native_Shell-0.12.svg?variant=outline&amp;size=sm&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI%2BPHBhdGggZD0iTTQuMyA1NS43VjI5LjJhMjcuNyAyNy43IDAgMCAxIDU1LjQgMFY1NS43YTYuMyA2LjMgMCAwIDEtMTIuNiAwVjI5LjJhMTUuMSAxNS4xIDAgMCAwLTMwLjIgMFY1NS43YTYuMyA2LjMgMCAwIDEtMTIuNiAwWk0yNSA0MC42YTcgNyAwIDEgMCAxNCAwYTcgNyAwIDEgMC0xNCAwWiIvPjwvc3ZnPg%3D%3D&amp;mode=dark"><img alt="Native Shell 0.12" src="https://shieldcn.dev/badge/Native_Shell-0.12.svg?variant=outline&amp;size=sm&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI%2BPHBhdGggZD0iTTQuMyA1NS43VjI5LjJhMjcuNyAyNy43IDAgMCAxIDU1LjQgMFY1NS43YTYuMyA2LjMgMCAwIDEtMTIuNiAwVjI5LjJhMTUuMSAxNS4xIDAgMCAwLTMwLjIgMFY1NS43YTYuMyA2LjMgMCAwIDEtMTIuNiAwWk0yNSA0MC42YTcgNyAwIDEgMCAxNCAwYTcgNyAwIDEgMC0xNCAwWiIvPjwvc3ZnPg%3D%3D&amp;mode=light"></picture></a>
  <a href="https://github.com/theyash14/clashmate/actions/workflows/ci.yml"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/ci/theyash14/clashmate.svg?workflow=ci.yml&amp;branch=main&amp;variant=outline&amp;size=sm&amp;mode=dark"><img alt="Whether CI passes" src="https://shieldcn.dev/github/ci/theyash14/clashmate.svg?workflow=ci.yml&amp;branch=main&amp;variant=outline&amp;size=sm&amp;mode=light"></picture></a>
  <img alt="TypeScript" src="https://shieldcn.dev/badge/TypeScript.svg?variant=branded&amp;size=sm&amp;logo=typescript">
  <img alt="Rust" src="https://shieldcn.dev/badge/Rust.svg?variant=branded&amp;size=sm&amp;logo=rust">
</p>

Copy your player data in Clash of Clans, paste it into ClashMate, and see what is upgrading, what comes next and how far
your village is. It works offline and without an account.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/screens-dark.webp">
    <img alt="The Overview, Upgrades and Heroes pages, with a made-up player" src="docs/images/screens-light.webp">
  </picture>
</p>

## What it does

- **Timers:** reminds you when an upgrade ends or a builder is free
- **Widget:** free builders and the next timers on your home screen, and the shortest upgrades while a builder is free, with a button to paste new data
- **Upgrades:** the cost, time and requirements of every next level, in the Home Village and the Builder Base
- **Progress:** how much of your defenses, army and heroes is done at your Town Hall
- **History:** a line of the levels you gained since your first import, every import, and what was upgraded between them
- **Profiles:** several players on one phone
- **Backup:** everything in one file, to keep or to move to another phone

## Your data

What you import stays on your phone, unless you save a backup: that file is private too, and goes only where you choose. ClashMate's server gets only the player tag, to look up the official stats. Pictures
come from ClashKing, and league icons from Supercell. New versions of the app come from GitHub.

## Install

ClashMate needs a 64-bit ARM phone with Android 8 or newer. Download `clashmate-arm64-v8a.apk` from the
[releases](https://github.com/theyash14/clashmate/releases) and open it on the phone. From 1.1.1 on, the app
tells you when there is a new version and installs it once you agree.

## Development

The screens are written in TSX, the data and rules in Rust, both with [Native Shell](https://nsh.dev) (NSH). You need:

- NSH 0.12.x (`nsh -V`) and Rust with `rustup target add aarch64-linux-android`
- The Android SDK with an NDK, build tools, platform tools and `sdkmanager "platforms;android-35" "platforms;android-36"`
- A JDK; the one in Android Studio works
- Python 3.11 or newer, only for `tools/licenses.py`

```sh
nsh check                                           # types, Rust and TSX
nsh test                                            # all tests, no phone needed
nsh run --target android                            # development, with live updates
nsh package --target android --abi arm64-v8a        # ClashMate Dev, in .nsh/out
```

`nsh run` and `nsh package` make a separate app, **ClashMate Dev** (`com.theyash.clashmate.dev`), which installs beside
ClashMate with data of its own. The real app is built, signed and installed as [docs/releasing.md](docs/releasing.md) says.

<details>
<summary>A fresh copy does not build</summary>

NSH keeps the versions of the Rust libraries in `.nsh`, which is not in Git. A fresh copy may take a newer NSH for the icon
library than for the app, and then does not compile ("multiple different versions of crate `nsh_core`"). `rust.lock` has the
versions that work together; copy it before the first build:

```sh
mkdir -p .nsh/rust .nsh/rust-describe
cp rust.lock .nsh/rust/Cargo.lock
cp rust.lock .nsh/rust-describe/Cargo.lock
```

</details>

<details>
<summary>The build fails after an NSH upgrade</summary>

`.nsh/rust/Cargo.lock` can keep an older `nsh-core` beside the new one, so the icon library does not compile. Fix it in
`.nsh/rust`:

```sh
cargo update -p nsh-core@<old version> --precise <NSH version>
```

With NSH from mise on Windows, adding the Android runtime can stop with "cannot write into the distribution" (os error 183).
Run it once from the version's own folder instead of the link `latest`:

```sh
"$(mise where github:longbridge/nsh)/bin/nsh.exe" component add android
```

</details>

## Guides

| Guide | For |
|---|---|
| [AGENTS.md](AGENTS.md) | The rules: product, privacy, architecture. Read it first |
| [docs/architecture.md](docs/architecture.md) | Where things are, and how a screen gets its data |
| [docs/data.md](docs/data.md) | Imports, game data, official data and the database |
| [docs/reminders.md](docs/reminders.md) | Timers, notifications and Android's alarms |
| [docs/testing.md](docs/testing.md) | Writing and running tests |
| [docs/releasing.md](docs/releasing.md) | New versions, signing, installing, backups |

## License

Copyright © 2026 Yashwanth R ([theyash14](https://github.com/theyash14)). The code is free software under the
[GNU General Public License, version 3](LICENSE): you may use, study, change and share it, and whoever shares a changed
version has to share its source under the same license.

The license does not cover:

- the name ClashMate and its logo: give your own version another name and icon. The logo's lettering is drawn after the font
  [Wendy One](https://fonts.google.com/specimen/Wendy+One) by Alejandro Inler, which is under the SIL Open Font License
- the game's art, names and data, which belong to Supercell; they show in the screenshots here, and the app downloads its pictures,
  apart from the few in `assets/art`
- the [Geist](assets/fonts/GEIST-OFL.txt) font, under the SIL Open Font License, and other people's code, whose files name its license

---

ClashMate is a fan project. It is not affiliated with or endorsed by Supercell.

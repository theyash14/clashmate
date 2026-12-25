# Testing

```sh
nsh check                                       # types
nsh test                                        # everything, about 20 seconds
nsh test tests/Import.test.tsx                  # one file
nsh test --filter "name"                        # tests with this in their name
nsh test --coverage                             # and which lines of the screens they run
```

The rules alone run faster with `cargo test` in `ext/clashmate-nsh-native`.

## On GitHub

`.github/workflows/ci.yml` runs on every pull request and on `main`, unless only guides changed. One job runs `nsh check` and `nsh test`; the other
builds ClashMate Dev for Android, as the tests don't compile the code that only Android runs. A change in dependencies
builds everything again and takes much longer than other changes.

## Where a test goes

- **Rules, checks, SQL and database versions:** in Rust, beside the code.
- **What a screen shows and does:** in `tests/`, by what the player sees. Press by label and wait for the result.
- **Layout and accessibility:** `tests/Layout.test.tsx` checks widths, targets of at least 48dp, and names for everything.

`tests/testing.ts` has what screen tests share, and `tests/DrawIn.tsx` is a tiny app around the ring's animation. The tests of a file share one database in memory, so each begins with
`fresh()` or `empty()` and saves what it needs with `save()`; then any of them runs alone. Give network answers with
`online` or `offline`; a test must never reach a server.

## Data for tests

Use made-up players, or the redacted fixtures in `ext/clashmate-nsh-native/tests/fixtures`. `room/` there has the Kotlin
app's database versions 7 to 10, for the move. Never use a real export or a real tag, not even in a comment.

## On a device

What only Android shows (alarms, updates, smoothness) needs a device. Use an emulator, with its network switched off before
the app starts. The phone is Yash's: ask before every install, and look at the real app only when Yash has said so.

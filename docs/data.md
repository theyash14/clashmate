# Data

## Import

`src/ImportScreen.tsx` reads the clipboard only when the player taps Paste, there or on the widget ([widget.md](widget.md)). `import.rs` checks the text (at most 5 MB),
the screen shows what is in it, and `player.rs` saves everything in one transaction, or nothing. A review counts for half
an hour.

- **Refused:** no JSON object, a missing or wrong tag, a missing or impossible time, a known section of the wrong shape,
  or nothing of a player in it.
- **Saved with a notice:** single broken records, timers that can’t be worked out, an unlikely time.
- **Saved without one:** unknown fields and IDs, doubled records. A player can do nothing about them.

The Home Village's builders are counted from it (`listed_builders` in `overview.rs`): one for each Builder's Hut, and
B.O.B once B.O.B Control in the Builder Base has level 5, its last, or his own hut is there. Only when an export lists no
hut does the app ask.

An export is private. It is kept as it came, in the app's own storage. No message or log quotes it.

## Game data

`src/catalog.ts` asks for `/v1/catalog` when the app is opened or returned to, at most once a day, and right away with a
tap on Game data in Settings. It sends the stored ETag, so unchanged data is not sent again. `catalog.rs` checks the whole
answer and replaces the old data in one transaction; after a failure the old data stays. Names and pictures are never
copied into a player's rows but looked up by ID.

A level without a picture gets that of the level before it. ClashKing's server has none for Blacksmith level 11 and the
Blizzard Axe, so the app brings both (`assets/art`, `OWN_ART` in `src/data.ts`, `own_art` in `catalog.rs`). They were taken
from the game's files of version 19.32.20 with the extractor that ClashKing's own pictures come from. The app also brings
ClashKing's Electro Titan without its smoke, which is a grey box on a light page. In eleven more of its pictures, such as
Healer and Phoenix, the glow was drawn for a dark page; the app's copies have it in its full colour and as clear as it was
dark, so it looks the same there and light on a light page.

## Potions

The export's `boosts` says how many seconds a potion, a magic snack or the Clock Tower still runs (`potions.rs`). Its timers
are at the normal speed, so an upgrade is over earlier than they say. The app works that out once, at the import, and stores
only the true end; the potions are kept with the import, to show them and to draw how far an upgrade is.

| Field | What runs | Does faster | Times |
|---|---|---|---|
| `builder_boost` | Builder Potion | the Home Village's builders | 10 |
| `builder_consumable` | Builder Bite | the same | 2 |
| `lab_boost` | Research Potion | Laboratory | 24 |
| `lab_consumable` | Study Soup | Laboratory and Pet House | 4 |
| `pet_boost` | Pet Potion | Pet House | 24 |
| `clocktower_boost` | Clock Tower | the whole Builder Base | 10 |

- Two at once add up: a potion of 10 and a snack of 2 make 11. Helpers are never faster.
- The speeds come from ClashKing's game data, the meaning of the fields from other open trackers. That heroes and guardians
  count as the builders' work is an assumption.
- A timer started in the app counts the potion too: the player enters the time that the game shows.
- A potion taken after the import is not known before the next one.

`clocktower_cooldown` says how many seconds are left until the Clock Tower can be used again; that is kept with the import too.
Like the others, its meaning comes from other trackers.

## Parts of a building

Some timers are not for the next level of the building they stand at (`Part` in `import.rs`):

- At the Town Hall, while its `weapon` is below level 5: the weapon.
- Inside a record, at any depth, as the modules of a crafted defense: that part, without levels.
- At a building that has the last level of the game data: a supercharge, without levels.

They keep a builder busy and have a reminder, but the row of their building stays as it is. The rule for the weapon is from another open
tracker; none of the three was compared with a real export yet.

## Events

`events.rs` works out when the game's regular events are, without a network. The dates are those of the community's calendars, in
UTC; Supercell can move one.

| Event | When |
|---|---|
| Raid Weekend | Friday 7:00 to Monday 7:00 |
| Clan Games | the 22nd, 8:00, to the 28th, 8:00 |
| Clan War League sign-up | the 1st, 8:00, to the 3rd, 8:00 |
| Season end | the 1st, 8:00 |

## Gold Pass

Neither the export nor the official data says which boosts a player has, so the player sets them (`GoldPassSheet.tsx`), for
each profile: 0, 10, 15 or 20 % for builders and for research. They count until the season ends, on the first of the next
month at 8:00 UTC. `boosts.rs` has the rules:

- Builder Boost lowers what buildings, traps, walls, guardians and heroes cost and take, Research Boost the laboratories and
  the Pet House, in both villages. Equipment and helpers have no boost.
- A cost is rounded up. A time of half an hour or more is rounded down to ten minutes, one of a day or more to the hour.
  This is from the Clash of Clans Wiki, not from Supercell. The wiki doesn't mention traps, guardians or the Star Laboratory.
- An upgrade that begins with a boost keeps its time after the season. A running one counts as boosted when it can have
  begun before the end of the season with no more than its boosted time.
- Once a season has ended that had boosts, the Overview asks for those of the new one, until they are set or the player says
  "Not this season" (`season_seen_ms` of the profile).
- While none is set, `guess` compares the two newest imports: a long upgrade that began between them with 10, 15 or 20 % less
  time than without a boost points to one, and the Overview asks. Nothing is asked after a potion, when more than a day or a new season
  lies between them, or when helpers could be the reason. The app never sets a boost itself.
- What all levels of a tab or a part of the ring still cost stays at the full price, as that takes longer than a season.

## Official data

`src/player.ts` asks for `/v1/players/{tag}` at the start, for another profile or import, and on a return after five
minutes. `official.rs` checks the whole answer and saves a new snapshot only when something changed; snapshots are kept
for 90 days. After a failure what is saved stays, and the Overview offers Retry. The log has the kind of failure and the
backend's request ID, never the tag or the answer.

The Player stats show the league beside the troop it is named after (`league_troop` in `overview.rs`), and in the Builder
Base beside the Builder Hall. A league without such a picture, as Skeleton and Legend, shows its own icon from the official
data, if there is one.

An official level below the export's is not shown: some Builder Base troops start at level 9 to 17, and the official API
gives 1 for them. Super troops that only the official data has are left out, as they have no level of their own.

## History

History is worked out from the imports: what gained levels between two of them is an upgrade. An upgrade with a timer has
its time; one found only by comparing is on the day of the later import, and copies that finished alike are one entry
("Army Camp × 4").

The line above it counts the levels gained since the first import, for the village the other pages show (`history::progress`).
Everything that is upgraded counts, one for each level, a new building with its first levels too; only walls don't, as their
number would hide the rest. For each item only a gain counts, so the line never falls, also when buildings are merged into
another one. The levels are those of the imports; official data in between changes nothing.

## Database

`upgrades.sqlite`, in the app's own storage, has the game data (`catalog_*`), `profiles`, `imports` with the raw text,
`imported_entities`, `timers`, `official_snapshots`, `official_entities`, `settings` and `moves`. `db.rs` has the tables and
the step from each version to the next. A new step must keep every row and needs a test from the version before.

Outside it, the module of the widget keeps what the widget shows now, without the player's tag, and its pictures
([widget.md](widget.md)). It goes with the last profile.

Deleting a profile deletes everything of it in one transaction. The newest import of a profile cannot be deleted alone.

## Backup

Settings › Save backup writes one JSON file with what cannot be had again otherwise: each profile with its name, builders, boosts and
exports as the game made them, the timers started in the app, the reminders, and the settings for appearance and
notifications. What the exports say is worked out again from their text; the game data and the official data are
downloaded. `backup.rs` makes the text and reads it back before it is saved, and `nsh-save` lets Android ask where it goes.
When the last one was saved is a setting of this phone (`backed_up`) that no backup has.

Restoring checks the whole file first, each export with the rules of an import, and shows what each profile would get. For
that it restores everything and takes it back, so the review cannot differ from the result. Then it saves all of it in one
transaction, or nothing.

- An import that is here already (the same text or time) is skipped. Nothing here is changed or removed.
- Timers and reminders come along only when the backup's newest export of the profile is newer than what is here.
- The settings and the profile that is open come along only when the app has no profile yet.
- `format` is 1. Raise it only when an older app would read the file wrongly: that one then asks for an update. A new
  optional field needs a default, so that files from before it stay readable.

## The move from the Kotlin app

ClashMate up to 0.6.0 was a Kotlin app with a Room database. At the first start after the update, `legacy.rs` copies that
database (versions 7 to 10) with its settings and moves everything in one transaction, together with the mark that it was
done. A crash leaves nothing or all of it. `MoveScreen.tsx` shows meanwhile, and offers to try again after an error.

The old files stay until the next start of the app, which deletes them (`clean` in `legacy.rs`); a file that can't be deleted is
tried again at each start. What the player deletes before that is deleted there first (`forget`); if that fails, nothing is
deleted here either and the app says so.

Someone can still update from an old version, so keep this code and its tests.

//! What TSX calls: the catalogue, the import and the Upgrades rows. Answers are JSON text, typed
//! in `src/data.ts`. Work that takes long is `async` and leaves the UI's thread.

use nsh_core::prelude::*;
use rusqlite::params;
use serde::Serialize;

use crate::{
    backup,
    boosts::{self, Boosts, season_end},
    catalog, db, events, history,
    import::{self, Fatal},
    legacy::{self, Forget},
    official,
    player::{self, Pending, pending},
    reminders,
    village::Arrange,
};

fn to_json(value: &impl Serialize) -> String {
    serde_json::to_string(value).expect("plain data")
}

/// The JSON, or `{"error": "..."}`.
fn json(result: Result<String, String>) -> String {
    result.unwrap_or_else(|e| serde_json::json!({ "error": e }).to_string())
}

async fn off_thread<R: Send + 'static>(f: impl FnOnce() -> Result<R, String> + Send + 'static) -> Result<R, String> {
    blocking(f).await.map_err(db::text)?
}

/// The game data: names, levels, costs and artwork by data ID.
#[module]
pub struct Catalog;

#[module]
impl Catalog {
    /// `{version, etag, checkedAt, items}` of the stored game data, or `null`.
    pub fn status(dir: String) -> String {
        json(db::with(&dir, |o| catalog::status(&o.conn)).map(|status| {
            to_json(&status.map(|s| {
                serde_json::json!({
                    "version": s.version, "etag": s.etag, "checkedAt": s.checked_ms / 1000, "items": s.items
                })
            }))
        }))
    }

    /// Checks a download and replaces the stored game data with it, or rejects and keeps the
    /// old one; the number of items.
    pub async fn save(dir: String, body: String, etag: Option<String>) -> Result<u32, String> {
        off_thread(move || {
            let catalog = catalog::parse(&body)?;
            db::write(&dir, |c| catalog::replace(c, &catalog, etag.as_deref(), db::now_ms())).map(|n| n as u32)
        })
        .await
    }

    /// The server said nothing changed; rejects when there is no stored game data.
    pub async fn unchanged(dir: String) -> Result<(), String> {
        off_thread(move || match db::write(&dir, |c| catalog::mark_checked(c, db::now_ms()))? {
            true => Ok(()),
            false => Err("The server sent no game data".into()),
        })
        .await
    }
}

/// The player's own data, copied from the game. It stays on the device.
#[module]
pub struct PlayerData;

fn review(dir: &str, raw: String) -> Result<String, String> {
    let now = db::now_ms();
    let known = db::with(dir, |o| {
        o.conn.prepare("SELECT data_id FROM catalog_items")?.query_map([], |r| r.get(0))?.collect()
    })?;
    let import = import::parse(&raw, &known, now).map_err(Fatal::message)?;
    let read = Pending::new(raw, import, now);
    let review = db::with(dir, |o| player::review(&o.conn, &read))?;
    *pending() = Some(read);
    Ok(to_json(&review))
}

fn save(dir: &str, token: u32) -> Result<(), String> {
    let mut read = pending();
    let now = db::now_ms();
    let import = read.as_ref().filter(|p| p.is(token, now)).ok_or("This copy is no longer open. Paste it again.")?;
    db::write(dir, |c| player::save(c, import, now))
        .map_err(|_| "The import couldn’t be saved. Nothing was changed.")?;
    *read = None;
    Ok(())
}

#[module]
impl PlayerData {
    /// Reads an export and keeps it in memory until it is saved or discarded: a `Review` as
    /// JSON. Rejects with what is wrong with it.
    pub async fn review(dir: String, json: String) -> Result<String, String> {
        off_thread(move || review(&dir, json)).await
    }

    /// Saves the reviewed export, all of it or nothing.
    pub async fn save(dir: String, token: u32) -> Result<(), String> {
        off_thread(move || save(&dir, token)).await
    }

    /// Forgets the reviewed export.
    pub fn discard() {
        *pending() = None;
    }

    /// The imported village as JSON, or `null` before the first import.
    pub fn village(dir: String) -> String {
        json(db::with(&dir, |o| o.village()).map(|v| v.map_or("null".into(), |v| to_json(&v.info))))
    }
}

/// A file with every profile, to move to another phone or to keep.
#[module]
pub struct Backup;

#[module]
impl Backup {
    /// The text of the file. Private: only the place the player chooses may get it.
    pub async fn make(dir: String) -> Result<String, String> {
        off_thread(move || db::write(&dir, |c| backup::make(c, db::now_ms()))?).await
    }

    /// Reads a backup and keeps it in memory until it is restored or discarded:
    /// `{token, madeAt, profiles: [{tag, name, townHall, hallArt, newProfile, imports}]}`, with what restoring would add.
    /// Rejects with what is wrong with it.
    pub async fn review(dir: String, text: String) -> Result<String, String> {
        off_thread(move || {
            let now = db::now_ms();
            let read = backup::read(&text, now)?;
            let review = db::write(&dir, |c| backup::review(c, &read, now))?;
            *backup::pending() = Some(read);
            Ok(to_json(&review))
        })
        .await
    }

    /// Restores the reviewed backup, all of it or nothing.
    pub async fn restore(dir: String, token: u32) -> Result<(), String> {
        off_thread(move || {
            let mut read = backup::pending();
            let backup = read.as_ref().filter(|b| b.token == token).ok_or("This backup is no longer open. Choose it again.")?;
            db::write(&dir, |c| backup::restore(c, backup, db::now_ms()))
                .map_err(|_| "The backup couldn’t be restored. Nothing was changed.")?;
            *read = None;
            Ok(())
        })
        .await
    }

    /// Forgets the reviewed backup.
    pub fn discard() {
        *backup::pending() = None;
    }
}

/// The profiles on the device.
#[module]
pub struct Profiles;

#[module]
impl Profiles {
    /// `[{tag, name, townHall, hallArt, exportedAt, active}]`, the first added on top.
    pub fn list(dir: String) -> String {
        json(db::with(&dir, |o| player::profiles(&o.conn)).map(|p| to_json(&p)))
    }

    /// Shows this profile from now on; "" on success, else the error.
    pub fn select(dir: String, tag: String) -> String {
        one(db::with(&dir, |o| o.change(|c| player::select(c, &tag, db::now_ms()))))
    }

    /// Deletes a profile with its imports, timers and official data, first from what the Kotlin app
    /// left behind; "" on success, else the error.
    pub fn delete(dir: String, tag: String) -> String {
        if let Err(e) = legacy::forget(&dir, Forget::Profile(&tag)) {
            return e;
        }
        one(db::with(&dir, |o| o.change(|c| player::delete(c, &tag))))
    }

    /// Deletes every profile, and an export that was read but not saved, first from what the Kotlin
    /// app left behind; "" on success, else the error.
    pub fn delete_all(dir: String) -> String {
        *pending() = None;
        if let Err(e) = legacy::forget(&dir, Forget::Everything) {
            return e;
        }
        db::with(&dir, |o| o.change(player::delete_all)).err().unwrap_or_default()
    }
}

/// What happened to the profile that is shown.
#[module]
pub struct History;

#[module]
impl History {
    /// Its imports and finished upgrades, `Entry` as JSON, newest first.
    pub async fn list(dir: String) -> Result<String, String> {
        off_thread(move || db::read(&dir, history::list).map(|e| to_json(&e))).await
    }

    /// The levels of one village from the first import to the newest, `Progress` as JSON, or `null`.
    pub async fn progress(dir: String, builder: bool) -> Result<String, String> {
        off_thread(move || db::read(&dir, |c| history::progress(c, builder)).map(|p| to_json(&p))).await
    }

    /// What changed since the import before this one, `Comparison` as JSON, or `null` for the first.
    pub fn compare(dir: String, id: f64) -> String {
        json(db::with(&dir, |o| history::compare(&o.conn, id as i64)).map(|c| to_json(&c)))
    }

    /// Deletes an import, never the newest of its profile, first from what the Kotlin app left
    /// behind; "" on success, else the error.
    pub fn delete(dir: String, id: f64) -> String {
        let forgotten = db::with(&dir, |o| history::older(&o.conn, id as i64)).and_then(|copy| match copy {
            Some((tag, hash, payload_ms)) => {
                legacy::forget(&dir, Forget::Import { tag: &tag, hash: &hash, payload_ms })
            }
            None => Ok(()),
        });
        if let Err(e) = forgotten {
            return e;
        }
        match db::with(&dir, |o| o.change(|c| history::delete(c, id as i64))) {
            Ok(0) => "This copy cannot be deleted".into(),
            Ok(_) => String::new(),
            Err(e) => e,
        }
    }
}

/// "" when one profile was changed.
fn one(changed: Result<usize, String>) -> String {
    match changed {
        Ok(0) => "This profile is not on the device".into(),
        Ok(_) => String::new(),
        Err(e) => e,
    }
}

/// The one-time move of the Kotlin app's data.
#[module]
pub struct Move;

#[module]
impl Move {
    /// Whether there is data of the Kotlin app that was not moved yet; "" for no, "yes", or
    /// what went wrong.
    pub fn needed(dir: String) -> String {
        legacy::needed(&dir).map_or_else(|e| e, |yes| if yes { "yes".into() } else { String::new() })
    }

    /// Moves it, all or nothing; rejects with what went wrong. The old files stay until `clean`.
    pub async fn run(dir: String) -> Result<(), String> {
        off_thread(move || legacy::run(&dir, db::now_ms()).map(|_| ())).await
    }

    /// Deletes the old files once they were moved, for a start of the app after that one; "" on success, else the error.
    pub fn clean(dir: String) -> String {
        legacy::clean(&dir).err().unwrap_or_default()
    }

    /// `{profiles, imports, timers, snapshots}` that were moved, or `null`.
    pub fn moved(dir: String) -> String {
        json(db::with(&dir, |o| legacy::moved(&o.conn)).map(|m| to_json(&m)))
    }
}

/// The licenses of what the app ships, collected by `tools/licenses.py`.
#[module]
pub struct Licenses;

const LICENSES: &str = include_str!("../data/licenses.json");

#[module]
impl Licenses {
    /// `[{title, packages, text}]` of all of them, by license: `title` is its name.
    pub fn texts() -> String {
        LICENSES.into()
    }
}

pub fn set(conn: &rusqlite::Connection, key: &str, value: &str) -> rusqlite::Result<usize> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
}

/// What the player chose in the settings.
#[module]
pub struct Settings;

#[module]
impl Settings {
    /// "light", "dark" or "system".
    pub fn theme(dir: String) -> String {
        db::with(&dir, |o| {
            o.conn.query_row(
                "SELECT coalesce((SELECT value FROM settings WHERE key = 'theme' AND value IN ('light', 'dark')), 'system')",
                [],
                |r| r.get(0),
            )
        })
        .unwrap_or_else(|_| "system".into())
    }

    /// Keeps "light", "dark" or "system"; "" on success, else the error.
    pub fn set_theme(dir: String, theme: String) -> String {
        if !matches!(theme.as_str(), "light" | "dark" | "system") {
            return "No such appearance".into();
        }
        db::with(&dir, |o| set(&o.conn, "theme", &theme)).err().unwrap_or_default()
    }

    /// Where the app was left, as `src/place.ts` wrote it; "" when it was not.
    pub fn place(dir: String) -> String {
        db::with(&dir, |o| {
            o.conn.query_row("SELECT coalesce((SELECT value FROM settings WHERE key = 'place'), '')", [], |r| r.get(0))
        })
        .unwrap_or_default()
    }

    /// Keeps the page and filters, never player data; "" on success, else the error.
    pub fn set_place(dir: String, place: String) -> String {
        db::with(&dir, |o| set(&o.conn, "place", &place)).err().unwrap_or_default()
    }

    /// The app version whose update the player put off; "" without one.
    pub fn later(dir: String) -> String {
        db::with(&dir, |o| {
            o.conn.query_row("SELECT coalesce((SELECT value FROM settings WHERE key = 'later'), '')", [], |r| r.get(0))
        })
        .unwrap_or_default()
    }

    /// Keeps that version; "" on success, else the error.
    pub fn set_later(dir: String, version: String) -> String {
        db::with(&dir, |o| set(&o.conn, "later", &version)).err().unwrap_or_default()
    }

    /// When this phone last saved a backup, in Unix seconds; 0 when it never did. No backup has it.
    pub fn backed_up(dir: String) -> u32 {
        db::with(&dir, |o| {
            o.conn.query_row("SELECT coalesce((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'backed_up'), 0)", [], |r| r.get(0))
        })
        .unwrap_or(0)
    }

    /// Keeps that time; "" on success, else the error.
    pub fn set_backed_up(dir: String, at: u32) -> String {
        db::with(&dir, |o| set(&o.conn, "backed_up", &at.to_string())).err().unwrap_or_default()
    }
}

/// The official player data of the app's own backend.
#[module]
pub struct Official;

#[module]
impl Official {
    /// Checks and saves the backend's answer for `tag`, all of it or nothing: "new", "same", "gone"
    /// when the profile was deleted meanwhile, or "malformed". Rejects when it could not be saved.
    pub async fn save(dir: String, tag: String, body: String) -> Result<String, String> {
        off_thread(move || {
            let Some(player) = official::parse(&body, &tag) else { return Ok("malformed".into()) };
            let saved = db::write(&dir, |c| official::save(c, &tag, &player, db::now_ms()))?;
            Ok(match saved {
                official::Saved::New => "new",
                official::Saved::Same => "same",
                official::Saved::Gone => "gone",
            }
            .into())
        })
        .await
    }
}

/// What the Overview screen shows.
#[module]
pub struct Overview;

#[module]
impl Overview {
    /// The builders, timers, progress and official stats of a village as JSON, "null" before the first import.
    pub fn get(dir: String, builder_base: bool) -> String {
        json(db::with(&dir, |o| match o.village()? {
            Some(village) => village.overview(&o.conn, builder_base, db::now_ms()).map(|v| to_json(&v)),
            None => Ok("null".into()),
        }))
    }

    /// What the home screen widget shows of the player shown, for `Widget.update` of nsh-widget: the Home Village's
    /// builders, the timers of both villages and the shortest upgrades. "null" before the first import.
    pub fn widget(dir: String) -> String {
        json(db::with(&dir, |o| match o.village()? {
            Some(village) => village.widget(&o.conn, db::now_ms()).map(|v| to_json(&v)),
            None => Ok("null".into()),
        }))
    }

    /// How many Home Village builders the player shown has; "" on success, else the error.
    pub fn set_builders(dir: String, total: u32) -> String {
        db::with(&dir, |o| {
            o.conn.execute(
                "UPDATE profiles SET builders = ?1, builders_source = 'UserConfirmed'
                 WHERE tag = (SELECT tag FROM profiles ORDER BY selected_ms DESC, rowid DESC LIMIT 1)",
                [total],
            )
        })
        .err()
        .unwrap_or_default()
    }
}

/// The boosts of the Gold Pass, of the player shown.
#[module]
pub struct GoldPass;

#[module]
impl GoldPass {
    /// `{builder, research, until, ask, guess}`: percent, 0 without a boost, when the season ends, in Unix seconds, and whether
    /// the player had boosts in the last season and may set them again. `guess` has the boosts that the last two imports
    /// point to, while none is set.
    pub fn get(dir: String) -> String {
        let now = db::now_ms();
        json(db::with(&dir, |o| {
            let tag: Option<String> = o.village()?.map(|v| v.info.tag.clone());
            let (set, ask) = match &tag {
                Some(tag) => (Boosts::of(&o.conn, tag)?.unwrap_or_default().now(now), boosts::ask(&o.conn, tag, now)?),
                None => Default::default(),
            };
            let guess = match &tag {
                Some(tag) if set.builder + set.research == 0 => boosts::guess(&o.conn, tag, now)?,
                _ => None,
            };
            let until = season_end(now) / 1000;
            let shown = serde_json::json!({
                "builder": set.builder, "research": set.research, "until": until, "ask": ask,
                "guess": guess.map(|(builder, research)| serde_json::json!({ "builder": builder, "research": research })),
            });
            Ok(shown.to_string())
        }))
    }

    /// Sets both until the season ends; "" on success, else the error.
    pub fn set(dir: String, builder: u32, research: u32) -> String {
        let boosts = Boosts { builder: builder.into(), research: research.into(), until_ms: season_end(db::now_ms()) };
        if !boosts.valid() {
            return "No such boost".into();
        }
        one(db::with(&dir, |o| {
            let Some(tag) = o.village()?.map(|v| v.info.tag.clone()) else { return Ok(0) };
            o.change(|c| boosts.save(c, &tag))
        }))
    }

    /// Doesn't ask again before the next season; "" on success, else the error.
    pub fn skip(dir: String) -> String {
        one(db::with(&dir, |o| {
            let Some(tag) = o.village()?.map(|v| v.info.tag.clone()) else { return Ok(0) };
            o.change(|c| boosts::seen(c, &tag, db::now_ms()))
        }))
    }
}

/// Which timers get a notification.
#[module]
pub struct Reminders;

#[module]
impl Reminders {
    /// The notifications to schedule, for `Alarms.sync`: `[{id, at, title, body}]`.
    pub fn plan(dir: String) -> String {
        json(db::with(&dir, |o| reminders::plan(&o.conn, db::now_ms())).map(|plan| to_json(&plan)))
    }

    /// Turns the reminder of a timer on or off; "" on success, else the error.
    pub fn set(dir: String, timer: u32, on: bool) -> String {
        db::with(&dir, |o| {
            o.change(|c| c.execute("UPDATE timers SET reminder = ?2 WHERE id = ?1 AND ends_ms IS NOT NULL", params![timer, on]))
        })
        .err()
        .unwrap_or_default()
    }

    /// Where the timer of a reminder shows: `{tag, builder}`, or `null` once it is gone.
    pub fn place(dir: String, timer: u32) -> String {
        json(db::with(&dir, |o| reminders::place(&o.conn, timer)).map(|place| to_json(&place)))
    }

    /// `{timerFinished, builderFree, labFree, clockTower}`.
    pub fn switches(dir: String) -> String {
        json(db::with(&dir, |o| reminders::switches(&o.conn)).map(|s| to_json(&s)))
    }

    /// Turns one of them, such as "timer_finished", or the reminder of an event, `key` in events.rs, on or off; "" on success, else the error.
    pub fn set_switch(dir: String, key: String, on: bool) -> String {
        db::with(&dir, |o| set(&o.conn, &key, &on.to_string())).err().unwrap_or_default()
    }
}

/// The game's regular events.
#[module]
pub struct Events;

#[module]
impl Events {
    /// `[{id, startsAt, endsAt, remind}]`, each kind once, in Unix seconds: what runs, then what comes.
    pub fn list(dir: String) -> String {
        json(db::with(&dir, |o| events::list(&o.conn, db::now_ms())).map(|e| to_json(&e)))
    }
}

/// The rows of the Upgrades screen, of the newest import.
#[module]
pub struct Upgrades;

/// Saves a timer for a row of the imported village; `None` when the row cannot have one.
fn save_timer(o: &mut db::Open, id: &str, left: i64, now: i64) -> rusqlite::Result<Option<String>> {
    let Some(village) = o.village()? else { return Ok(None) };
    let Some(timer) = village.start(id, left, now) else { return Ok(None) };
    o.change(|c| {
        c.execute(
            "INSERT INTO timers (tag, data_id, kind, builder, from_level, target_level, ends_ms, created_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                village.info.tag,
                timer.data_id,
                timer.kind,
                timer.builder,
                timer.from,
                timer.target,
                timer.ends_ms,
                now
            ],
        )?;
        Ok(Some(format!("t{}", c.last_insert_rowid())))
    })
}

#[module]
impl Upgrades {
    /// `{rows, lab, pets, walls}` of `tab`; with a `search`, the matches of every tab. `builderBase`
    /// picks the village of an import, `sort` and `show` are those of `Arrange`.
    pub fn list(dir: String, builder_base: bool, tab: String, search: String, sort: String, show: String) -> String {
        json(db::with(&dir, |o| match o.village()? {
            Some(village) => {
                let by = Arrange::new(&sort, &show);
                Ok(to_json(&village.list(builder_base, &tab, &search, &by, db::now_ms())))
            }
            None => Ok(r#"{"rows":[],"lab":null,"pets":null,"walls":null}"#.into()),
        }))
    }

    /// `{heroes, equipment}` with rows like those of `list`, empty before the first import.
    pub fn heroes(dir: String, builder_base: bool, sort: String, show: String) -> String {
        json(db::with(&dir, |o| {
            Ok(match o.village()? {
                Some(village) => to_json(&village.heroes(builder_base, &Arrange::new(&sort, &show), db::now_ms())),
                None => r#"{"heroes":[],"equipment":[]}"#.into(),
            })
        }))
    }

    /// When the upgrade of the row `id` is over with `left` seconds to go in the game, in Unix seconds: earlier than they
    /// say while a potion runs. `null` when it can have no timer.
    pub fn finishes(dir: String, id: String, left: u32) -> String {
        json(db::with(&dir, |o| Ok(to_json(&o.village()?.and_then(|v| v.finishes(&id, left.into(), db::now_ms()))))))
    }

    /// The levels that follow in the row `id`, as a JSON array.
    pub fn path(dir: String, id: String) -> String {
        json(db::with(&dir, |o| {
            Ok(o.village()?.map_or("[]".into(), |village| to_json(&village.path(&id, db::now_ms()))))
        }))
    }

    /// What `start` takes, as rows like those of `list`.
    pub fn choices(dir: String, builder_base: bool) -> String {
        json(db::with(&dir, |o| {
            Ok(o.village()?.map_or("[]".into(), |v| to_json(&v.choices(builder_base, db::now_ms()))))
        }))
    }

    /// Starts a row's timer with the seconds left. What takes it back with `stop`, as a JSON
    /// string, or `null` when the row cannot have a timer.
    pub fn start(dir: String, id: String, seconds: u32) -> String {
        if seconds == 0 {
            return json(Err("The timer has no time left".into()));
        }
        let now = db::now_ms();
        json(db::with(&dir, |o| save_timer(o, &id, seconds.into(), now)).map(|undo| to_json(&undo)))
    }

    /// Removes the row's timer, unless it came with an import; "" on success, else the error.
    pub fn stop(dir: String, id: String) -> String {
        let Some(timer) = id.split_once('t').and_then(|(_, t)| t.parse::<i64>().ok()) else { return String::new() };
        db::with(&dir, |o| o.change(|c| c.execute("DELETE FROM timers WHERE id = ?1 AND import_id IS NULL", [timer])))
            .err()
            .unwrap_or_default()
    }
}

#[cfg(test)]
pub mod tests;

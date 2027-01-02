//! Moves the data of the Kotlin ClashMate app, once, into this app's database: what it needs to
//! be an update of that app.
//!
//! The Kotlin app keeps a Room database (`databases/clashmate.db`) and two Preferences DataStore
//! files. The move only reads them: the database is copied with its write-ahead log, which can hold
//! rows the file does not have yet, and the copy is opened. Everything is written in one
//! transaction with the mark that it was done, so a crash leaves nothing or all of it.
//!
//! The old files stay until the app is started again after the move, and then go (`clean`). What the
//! player deletes before that is deleted there too (`forget`).

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;

use crate::db::{self, text};

/// The Room versions that were released (7, 8 and 10) and the one between them.
const VERSIONS: std::ops::RangeInclusive<i64> = 7..=10;
const DATABASE: &str = "clashmate.db";

/// How many rows were moved.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    pub profiles: i64,
    pub imports: i64,
    pub timers: i64,
    pub snapshots: i64,
}

/// The app's private directory with the Kotlin app's database, above `dir`: on Android NSH's files
/// are in `files/nsh/<app ID>` there.
fn root(dir: &str) -> Option<PathBuf> {
    if dir.is_empty() {
        return None;
    }
    Path::new(dir).ancestors().take(5).find(|d| d.join("databases").join(DATABASE).is_file()).map(Path::to_owned)
}

fn done(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM moves WHERE source = 'room')", [], |r| r.get(0))
}

/// Whether there is data of the Kotlin app that was not moved yet.
pub fn needed(dir: &str) -> Result<bool, String> {
    Ok(root(dir).is_some() && !db::with(dir, |o| done(&o.conn))?)
}

/// A copy of the Room database that is deleted with this value.
struct Copy(PathBuf);

impl Copy {
    fn of(root: &Path, dir: &str) -> Result<Copy, String> {
        let copy = Copy(Path::new(dir).join("moving"));
        // What a crash left behind.
        let _ = fs::remove_dir_all(&copy.0);
        fs::create_dir_all(&copy.0).map_err(text)?;
        for suffix in ["", "-wal", "-journal"] {
            let name = format!("{DATABASE}{suffix}");
            let from = root.join("databases").join(&name);
            if from.is_file() {
                fs::copy(from, copy.0.join(name)).map_err(text)?;
            }
        }
        Ok(copy)
    }

    fn path(&self) -> String {
        self.0.join(DATABASE).display().to_string()
    }
}

impl Drop for Copy {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Moves everything, or rejects and changes nothing. `None` when there is nothing to move.
pub fn run(dir: &str, now_ms: i64) -> Result<Option<Moved>, String> {
    let Some(root) = root(dir) else { return Ok(None) };
    if !needed(dir)? {
        return Ok(None);
    }
    let copy = Copy::of(&root, dir)?;
    let old = Connection::open(copy.path()).map_err(text)?;
    let version: i64 = old.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(text)?;
    if !VERSIONS.contains(&version) {
        return Err(format!("The saved data has version {version}, which this version of ClashMate cannot read."));
    }
    let check: String = old.query_row("PRAGMA quick_check(1)", [], |r| r.get(0)).map_err(text)?;
    if check != "ok" {
        return Err("The saved data is damaged and could not be read.".into());
    }
    let has_from_level: bool = old
        .query_row("SELECT count(*) FROM pragma_table_info('timers') WHERE name = 'fromLevel'", [], |r| r.get(0))
        .map_err(text)?;
    // Merges the log into the copy.
    old.close().map_err(|(_, e)| text(e))?;

    let datastore = root.join("files").join("datastore");
    let profile = preferences(&datastore.join("profile_preferences.preferences_pb"))?;
    let app = preferences(&datastore.join("app_preferences.preferences_pb"))?;
    let active = match profile.get("active_profile_tag") {
        Some(Value::Text(tag)) => Some(tag.as_str()),
        _ => None,
    };

    db::write(dir, |conn| {
        conn.execute("ATTACH ?1 AS old", [copy.path()])?;
        let moved = copy_rows(conn, has_from_level, active, &app, version, now_ms);
        // Fails only while the transaction above is open, which it never is here.
        conn.execute("DETACH old", [])?;
        moved
    })
}

fn copy_rows(
    conn: &mut Connection,
    has_from_level: bool,
    active: Option<&str>,
    app: &HashMap<String, Value>,
    version: i64,
    now_ms: i64,
) -> rusqlite::Result<Option<Moved>> {
    // It reads before it writes: another write in between, such as the game data, would fail it.
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if done(&tx)? {
        return Ok(None);
    }
    let one = |sql: &str| tx.query_row(sql, [], |r| r.get::<_, i64>(0));
    // The old IDs, moved past the ones that are here (there are some only when an earlier try
    // failed and the player went on without the old data).
    let import = one("SELECT coalesce(max(id), 0) FROM imports")?;
    let entity = one("SELECT coalesce(max(id), 0) FROM imported_entities")?;
    let timer = one("SELECT coalesce(max(id), 0) FROM timers")?;
    let snapshot = one("SELECT coalesce(max(id), 0) FROM official_snapshots")?;
    let fresh = one("SELECT count(*) FROM profiles")? == 0;

    let profiles = tx.execute(
        "INSERT INTO profiles (tag, name, created_ms, updated_ms, selected_ms, builders, builders_source)
         SELECT tag, displayName, createdAtEpochMillis, updatedAtEpochMillis,
                coalesce(lastOpenedAtEpochMillis, updatedAtEpochMillis), homeBuilderCapacity, homeBuilderCapacitySource
         FROM old.profiles WHERE true
         ON CONFLICT (tag) DO UPDATE SET created_ms = min(created_ms, excluded.created_ms),
            builders = coalesce(builders, excluded.builders),
            builders_source = coalesce(builders_source, excluded.builders_source)",
        [],
    )?;
    if let (true, Some(active)) = (fresh, active) {
        tx.execute(
            "UPDATE profiles SET selected_ms = (SELECT max(selected_ms) + 1 FROM profiles) WHERE tag = ?1",
            [active],
        )?;
    }
    let imports = tx.execute(
        "INSERT INTO imports (id, tag, payload_ms, imported_ms, raw_json, hash, parser_version, schema_version, warnings,
            town_hall, builder_hall, experience, trophies)
         SELECT ?1 + importId, profileTag, payloadTimestampEpochMillis, importedAtEpochMillis, rawJson, payloadHash,
                parserVersion, schemaVersion, warningCount, townHallLevel, builderHallLevel, experienceLevel, trophies
         FROM old.imports o
         WHERE NOT EXISTS (SELECT 1 FROM main.imports i WHERE i.id <= ?1 AND i.tag = o.profileTag
                           AND (i.hash = o.payloadHash OR i.payload_ms = o.payloadTimestampEpochMillis))",
        [import],
    )?;
    tx.execute(
        "INSERT INTO imported_entities (id, import_id, data_id, type, builder, level, count, source_path, ordinal, name,
            attributes)
         SELECT ?2 + importedEntityId, ?1 + importId, dataId, type, instr(lower(village), 'builder') > 0, level, count,
                sourcePath, ordinal, sourceFallbackName, attributesJson
         FROM old.imported_entities WHERE ?1 + importId IN (SELECT id FROM main.imports)",
        [import, entity],
    )?;
    let from_level = if has_from_level { "t.fromLevel" } else { "NULL" };
    let timers = tx.execute(
        &format!(
            "INSERT INTO timers (id, tag, import_id, entity_id, data_id, kind, label, builder, from_level, target_level,
                builder_slot, payload_ms, seconds, ends_ms, rule_version, status, reminder, created_ms, updated_ms)
             SELECT ?3 + t.timerId, t.profileTag, ?1 + t.importId, ?2 + t.importedEntityId, t.dataId, t.kind, t.label,
                    instr(lower(t.village), 'builder') > 0, coalesce({from_level}, e.level), t.targetLevel, t.builderSlot,
                    t.payloadTimestampEpochMillis, t.remainingSeconds, t.completionTimestampEpochMillis,
                    t.calculationRuleVersion, t.confidenceStatus, t.notificationEnabled, t.createdAtEpochMillis,
                    t.updatedAtEpochMillis
             FROM old.timers t LEFT JOIN old.imported_entities e USING (importedEntityId)
             WHERE t.importId IS NULL OR ?1 + t.importId IN (SELECT id FROM main.imports)"
        ),
        [import, entity, timer],
    )?;
    let snapshots = tx.execute(
        "INSERT INTO official_snapshots
         SELECT ?1 + snapshotId, profileTag, fetchedAtEpochMillis, responseHash, name, experienceLevel, townHallLevel,
                townHallWeaponLevel, builderHallLevel, trophies, bestTrophies, builderBaseTrophies,
                bestBuilderBaseTrophies, warStars, attackWins, defenseWins, warOptedIn, clanCapitalContributions, clanTag,
                clanName, clanLevel, clanBadgeUrl, leagueId, leagueName, leagueIconUrl, builderBaseLeagueId,
                builderBaseLeagueName, builderBaseLeagueIconUrl
         FROM old.official_player_snapshots",
        [snapshot],
    )?;
    tx.execute(
        "INSERT INTO official_entities
         SELECT ?1 + snapshotId, catalogId, dataId, type, instr(lower(village), 'builder') > 0, name, level, maxLevel, active
         FROM old.official_owned_entities",
        [snapshot],
    )?;
    // What the player never changed is not stored there: the defaults stay those of the app.
    for (key, name) in
        [("theme_preference", "theme"), ("timer_finished_enabled", "timer_finished"), ("builder_free_enabled", "builder_free")]
    {
        let value = match app.get(key) {
            Some(Value::Text(text)) => text.to_lowercase(),
            Some(Value::Bool(on)) => on.to_string(),
            None => continue,
        };
        tx.execute("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT DO NOTHING", params![name, value])?;
    }
    let moved =
        Moved { profiles: profiles as i64, imports: imports as i64, timers: timers as i64, snapshots: snapshots as i64 };
    tx.execute(
        "INSERT INTO moves (source, version, moved_ms, profiles, imports, timers, snapshots)
         VALUES ('room', ?1, ?2, ?3, ?4, ?5, ?6)",
        params![version, now_ms, moved.profiles, moved.imports, moved.timers, moved.snapshots],
    )?;
    tx.commit()?;
    Ok(Some(moved))
}

/// What the player deletes.
pub enum Forget<'a> {
    Profile(&'a str),
    /// One export of a profile, which the move joins by its text or its time.
    Import { tag: &'a str, hash: &'a str, payload_ms: i64 },
    Everything,
}

/// Deletes it from the Kotlin app's files, moved or not. Rejects when it is still there; whoever
/// deletes it here too does that afterwards, so that nothing deleted is left behind unseen.
pub fn forget(dir: &str, what: Forget) -> Result<(), String> {
    let Some(root) = root(dir) else { return Ok(()) };
    // What a crash during the move can have left.
    remove(Path::new(dir).join("moving").as_path(), |p| fs::remove_dir_all(p))?;
    let pointer = root.join("files/datastore/profile_preferences.preferences_pb");
    if let Forget::Everything = what {
        remove(&pointer, |p| fs::remove_file(p))?;
        // The database last: without it a second try would find nothing to do.
        for suffix in ["-wal", "-shm", "-journal", ""] {
            remove(&root.join("databases").join(format!("{DATABASE}{suffix}")), |p| fs::remove_file(p))?;
        }
        return Ok(());
    }
    let unreadable = |_| "The data of the earlier ClashMate version could not be changed.".to_owned();
    forget_rows(&root.join("databases").join(DATABASE), &what).map_err(unreadable)?;
    // The file has only this one entry, and the Kotlin app removes it too when its profile goes.
    if let Forget::Profile(tag) = what
        && matches!(preferences(&pointer)?.get("active_profile_tag"), Some(Value::Text(active)) if active == tag)
    {
        remove(&pointer, |p| fs::remove_file(p))?;
    }
    Ok(())
}

/// Deletes the old files when everything in them was moved. Until then it changes nothing.
pub fn clean(dir: &str) -> Result<(), String> {
    let Some(root) = root(dir) else { return Ok(()) };
    if !db::with(dir, |o| done(&o.conn))? {
        return Ok(());
    }
    // The appearance and the switches, before the database, for the same reason.
    remove(&root.join("files/datastore/app_preferences.preferences_pb"), |p| fs::remove_file(p))?;
    forget(dir, Forget::Everything)
}

fn remove(path: &Path, how: impl FnOnce(&Path) -> std::io::Result<()>) -> Result<(), String> {
    match how(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(text(e)),
        _ => Ok(()),
    }
}

fn forget_rows(path: &Path, what: &Forget) -> rusqlite::Result<()> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if !VERSIONS.contains(&version) {
        return Err(rusqlite::Error::InvalidQuery);
    }
    // Its rows in the other tables go along, and what is deleted is overwritten.
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;")?;
    match what {
        Forget::Profile(tag) => conn.execute("DELETE FROM profiles WHERE tag = ?1", [tag])?,
        Forget::Import { tag, hash, payload_ms } => conn.execute(
            "DELETE FROM imports WHERE profileTag = ?1 AND (payloadHash = ?2 OR payloadTimestampEpochMillis = ?3)",
            params![tag, hash, payload_ms],
        )?,
        Forget::Everything => 0,
    };
    // The log still has the old pages until it is written back and emptied.
    match conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get::<_, bool>(0))? {
        true => Err(rusqlite::Error::InvalidQuery),
        false => Ok(()),
    }
}

/// What was moved, `None` when nothing was.
pub fn moved(conn: &Connection) -> rusqlite::Result<Option<Moved>> {
    conn.query_row("SELECT profiles, imports, timers, snapshots FROM moves WHERE source = 'room'", [], |r| {
        Ok(Moved { profiles: r.get(0)?, imports: r.get(1)?, timers: r.get(2)?, snapshots: r.get(3)? })
    })
    .optional()
}

#[derive(Debug, PartialEq)]
enum Value {
    Bool(bool),
    Text(String),
}

/// The texts and switches of a Preferences DataStore file; empty when there is none.
fn preferences(path: &Path) -> Result<HashMap<String, Value>, String> {
    match fs::read(path) {
        Ok(bytes) => decode(&bytes).ok_or_else(|| "The saved settings could not be read.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(text(e)),
    }
}

/// The file is one protobuf message: `map<string, Value> preferences = 1`, where `Value` is one
/// of `bool = 1` and `string = 5` (or a kind the app does not use).
fn decode(bytes: &[u8]) -> Option<HashMap<String, Value>> {
    let mut map = HashMap::new();
    for (field, entry) in fields(bytes)? {
        let (1, Field::Bytes(entry)) = (field, entry) else { continue };
        let (mut key, mut value) = (None, None);
        for part in fields(entry)? {
            match part {
                (1, Field::Bytes(b)) => key = Some(String::from_utf8(b.to_vec()).ok()?),
                (2, Field::Bytes(b)) => {
                    for part in fields(b)? {
                        match part {
                            (1, Field::Number(n)) => value = Some(Value::Bool(n != 0)),
                            (5, Field::Bytes(b)) => value = Some(Value::Text(String::from_utf8(b.to_vec()).ok()?)),
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
        if let (Some(key), Some(value)) = (key, value) {
            map.insert(key, value);
        }
    }
    Some(map)
}

enum Field<'a> {
    Number(u64),
    Bytes(&'a [u8]),
    Other,
}

fn fields(mut bytes: &[u8]) -> Option<Vec<(u64, Field<'_>)>> {
    fn varint(bytes: &mut &[u8]) -> Option<u64> {
        let mut n = 0;
        for shift in (0..64).step_by(7) {
            let (&byte, rest) = bytes.split_first()?;
            *bytes = rest;
            n |= u64::from(byte & 0x7f) << shift;
            if byte < 0x80 {
                return Some(n);
            }
        }
        None
    }
    let mut out = Vec::new();
    while !bytes.is_empty() {
        let tag = varint(&mut bytes)?;
        let value = match tag & 7 {
            0 => Field::Number(varint(&mut bytes)?),
            wire @ (1 | 5) => {
                bytes = bytes.get(if wire == 1 { 8 } else { 4 }..)?;
                Field::Other
            }
            2 => {
                let len = usize::try_from(varint(&mut bytes)?).ok()?;
                let (value, rest) = bytes.split_at_checked(len)?;
                bytes = rest;
                Field::Bytes(value)
            }
            _ => return None,
        };
        out.push((tag >> 3, value));
    }
    Some(out)
}

#[cfg(test)]
mod tests;

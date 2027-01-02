//! The app's SQLite file, with the catalogue and the player's imports.
//!
//! The directory comes from TSX (`process.dataDir`): Rust's `data_dir()` needs
//! the reactive runtime, which a plain module call does not have in 0.8.1.

use std::{
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
};

use rusqlite::Connection;

use crate::{catalog, village::Village};

const SCHEMA_VERSION: i64 = 7;

pub fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn db_path(dir: &str, file: &str) -> Result<PathBuf, String> {
    if dir.is_empty() {
        return Err("no data dir on this platform".into());
    }
    let dir = PathBuf::from(dir);
    std::fs::create_dir_all(&dir).map_err(text)?;
    Ok(dir.join(file))
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

#[cfg(test)]
pub fn now() -> i64 {
    now_ms() / 1000
}

/// The open database. The village is worked out once and kept until something is written.
pub struct Open {
    dir: String,
    pub conn: Connection,
    village: Option<Option<Arc<Village>>>,
}

static OPEN: Mutex<Option<Open>> = Mutex::new(None);

impl Open {
    /// The village of the newest import, `None` before the first one.
    pub fn village(&mut self) -> rusqlite::Result<Option<Arc<Village>>> {
        if self.village.is_none() {
            self.village = Some(Village::load(&self.conn)?.map(Arc::new));
        }
        Ok(self.village.clone().flatten())
    }

    /// Runs a small write, after which the village is worked out again.
    pub fn change<R>(&mut self, f: impl FnOnce(&Connection) -> rusqlite::Result<R>) -> rusqlite::Result<R> {
        self.village = None;
        f(&self.conn)
    }
}

/// The player's imports. Rows of one import never change: a new export adds an import.
const PLAYER_SCHEMA: &str = "
    CREATE TABLE profiles (
        tag TEXT PRIMARY KEY, name TEXT NOT NULL, created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL,
        selected_ms INTEGER NOT NULL
    );
    CREATE TABLE imports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
        payload_ms INTEGER NOT NULL, imported_ms INTEGER NOT NULL, raw_json TEXT NOT NULL, hash TEXT NOT NULL,
        parser_version INTEGER NOT NULL, warnings INTEGER NOT NULL, town_hall INTEGER, builder_hall INTEGER,
        experience INTEGER, trophies INTEGER
    );
    CREATE INDEX imports_tag ON imports (tag, payload_ms);
    CREATE TABLE imported_entities (
        id INTEGER PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES imports ON DELETE CASCADE,
        data_id INTEGER NOT NULL, type TEXT NOT NULL, builder INTEGER NOT NULL, level INTEGER, count INTEGER NOT NULL,
        source_path TEXT NOT NULL, name TEXT, attributes TEXT
    );
    CREATE INDEX imported_entities_import ON imported_entities (import_id);
    CREATE TABLE timers (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
        import_id INTEGER REFERENCES imports ON DELETE CASCADE,
        entity_id INTEGER REFERENCES imported_entities ON DELETE CASCADE,
        data_id INTEGER NOT NULL, kind TEXT NOT NULL, builder INTEGER NOT NULL, from_level INTEGER, target_level INTEGER,
        payload_ms INTEGER, seconds INTEGER, ends_ms INTEGER
    );
    CREATE INDEX timers_tag ON timers (tag);
    CREATE INDEX timers_import ON timers (import_id);
    CREATE INDEX timers_entity ON timers (entity_id);";

/// What the Kotlin app also keeps: builder counts, reminders, timers and records without a data
/// ID, the official player data, the settings, and the mark that they were moved. SQLite cannot
/// drop a `NOT NULL`, so two tables are made again.
const MOVE_SCHEMA: &str = "
    ALTER TABLE profiles ADD COLUMN builders INTEGER;
    ALTER TABLE profiles ADD COLUMN builders_source TEXT;
    ALTER TABLE imports ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1;

    CREATE TABLE new_entities (
        id INTEGER PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES imports ON DELETE CASCADE,
        data_id INTEGER, type TEXT NOT NULL, builder INTEGER NOT NULL, level INTEGER, count INTEGER NOT NULL,
        source_path TEXT NOT NULL, ordinal INTEGER, name TEXT, attributes TEXT
    );
    INSERT INTO new_entities (id, import_id, data_id, type, builder, level, count, source_path, name, attributes)
        SELECT id, import_id, data_id, type, builder, level, count, source_path, name, attributes FROM imported_entities;
    DROP TABLE imported_entities;
    ALTER TABLE new_entities RENAME TO imported_entities;
    CREATE INDEX imported_entities_import ON imported_entities (import_id);

    CREATE TABLE new_timers (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
        import_id INTEGER REFERENCES imports ON DELETE CASCADE,
        entity_id INTEGER REFERENCES imported_entities ON DELETE CASCADE,
        data_id INTEGER, kind TEXT NOT NULL, label TEXT, builder INTEGER NOT NULL, from_level INTEGER,
        target_level INTEGER, builder_slot INTEGER, payload_ms INTEGER, seconds INTEGER, ends_ms INTEGER,
        rule_version INTEGER, status TEXT, reminder INTEGER NOT NULL DEFAULT 0, created_ms INTEGER, updated_ms INTEGER
    );
    INSERT INTO new_timers (id, tag, import_id, entity_id, data_id, kind, builder, from_level, target_level, payload_ms,
            seconds, ends_ms)
        SELECT id, tag, import_id, entity_id, data_id, kind, builder, from_level, target_level, payload_ms, seconds,
            ends_ms FROM timers;
    DROP TABLE timers;
    ALTER TABLE new_timers RENAME TO timers;
    CREATE INDEX timers_tag ON timers (tag);
    CREATE INDEX timers_import ON timers (import_id);
    CREATE INDEX timers_entity ON timers (entity_id);

    CREATE TABLE official_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
        fetched_ms INTEGER NOT NULL, hash TEXT NOT NULL, name TEXT NOT NULL, experience INTEGER NOT NULL,
        town_hall INTEGER NOT NULL, town_hall_weapon INTEGER, builder_hall INTEGER NOT NULL, trophies INTEGER NOT NULL,
        best_trophies INTEGER NOT NULL, builder_trophies INTEGER NOT NULL, best_builder_trophies INTEGER,
        war_stars INTEGER NOT NULL, attack_wins INTEGER NOT NULL, defense_wins INTEGER NOT NULL, war_opted_in INTEGER,
        capital_contributions INTEGER NOT NULL, clan_tag TEXT, clan_name TEXT, clan_level INTEGER, clan_badge TEXT,
        league_id INTEGER, league_name TEXT, league_icon TEXT, builder_league_id INTEGER, builder_league_name TEXT,
        builder_league_icon TEXT
    );
    CREATE INDEX official_snapshots_tag ON official_snapshots (tag, fetched_ms);
    CREATE TABLE official_entities (
        snapshot_id INTEGER NOT NULL REFERENCES official_snapshots ON DELETE CASCADE, catalog_id TEXT NOT NULL,
        data_id INTEGER, type TEXT NOT NULL, builder INTEGER NOT NULL, name TEXT NOT NULL, level INTEGER NOT NULL,
        max_level INTEGER, active INTEGER, PRIMARY KEY (snapshot_id, catalog_id)
    ) WITHOUT ROWID;
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE moves (
        source TEXT PRIMARY KEY, version INTEGER NOT NULL, moved_ms INTEGER NOT NULL, profiles INTEGER NOT NULL,
        imports INTEGER NOT NULL, timers INTEGER NOT NULL, snapshots INTEGER NOT NULL
    ) WITHOUT ROWID;";

/// Brings the database to `SCHEMA_VERSION`, keeping what it holds.
fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version >= SCHEMA_VERSION {
        return Ok(());
    }
    // While tables are made again: dropping one would delete the rows that refer to it. It
    // cannot change inside a transaction.
    conn.pragma_update(None, "foreign_keys", false)?;
    let result = upgrade(conn, version);
    conn.pragma_update(None, "foreign_keys", true)?;
    result
}

fn upgrade(conn: &mut Connection, version: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    if version < 2 {
        tx.execute_batch(catalog::SCHEMA)?;
        tx.execute_batch(PLAYER_SCHEMA)?;
    }
    if version < 3 {
        tx.execute_batch(MOVE_SCHEMA)?;
    }
    if version < 4 {
        // The rows of a sample village, which the first versions showed before an import.
        tx.execute_batch("DROP TABLE IF EXISTS upgrades; DROP TABLE IF EXISTS levels;")?;
    }
    if version < 5 {
        // The boosts of the Gold Pass, which the player sets; see boosts.rs.
        tx.execute_batch(
            "ALTER TABLE profiles ADD COLUMN builder_boost INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE profiles ADD COLUMN research_boost INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE profiles ADD COLUMN boosts_until_ms INTEGER;",
        )?;
    }
    if version < 6 {
        // The potions that ran at an export, as JSON (see potions.rs), and the season whose start the player has seen.
        tx.execute_batch(
            "ALTER TABLE imports ADD COLUMN potions TEXT;
             ALTER TABLE profiles ADD COLUMN season_seen_ms INTEGER;",
        )?;
    }
    if version < 7 {
        // When the Clock Tower can be used again, by the export.
        tx.execute_batch("ALTER TABLE imports ADD COLUMN clock_ready_ms INTEGER;")?;
    }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()
}

fn connect(dir: &str) -> Result<Connection, String> {
    // `nsh test` runs have no data directory: they get a database in memory.
    if dir.is_empty() {
        return Connection::open_in_memory().map_err(text);
    }
    let conn = Connection::open(db_path(dir, "upgrades.sqlite")?).map_err(text)?;
    // What is deleted is overwritten: an export is private. Readers go on while the catalogue or an import is written.
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
         PRAGMA secure_delete = ON;").map_err(text)?;
    Ok(conn)
}

fn open(dir: &str) -> Result<MutexGuard<'static, Option<Open>>, String> {
    let mut open = OPEN.lock().unwrap_or_else(|e| e.into_inner());
    if open.as_ref().is_none_or(|o| o.dir != dir) {
        let mut conn = connect(dir)?;
        migrate(&mut conn).map_err(text)?;
        *open = Some(Open { dir: dir.to_owned(), conn, village: None });
    }
    Ok(open)
}

/// Runs `f` on the open database, kept open so that a search does not reopen it.
pub fn with<R>(dir: &str, f: impl FnOnce(&mut Open) -> rusqlite::Result<R>) -> Result<R, String> {
    f(open(dir)?.as_mut().expect("opened above")).map_err(text)
}

/// A long read on a connection of its own, so that the screen can go on meanwhile. Not on the UI's thread.
pub fn read<R>(dir: &str, f: impl FnOnce(&Connection) -> rusqlite::Result<R>) -> Result<R, String> {
    let mut shared = open(dir)?;
    if dir.is_empty() {
        return f(&shared.as_mut().expect("opened above").conn).map_err(text);
    }
    drop(shared);
    f(&connect(dir)?).map_err(text)
}

/// A long write on a connection of its own, so that the screen can read meanwhile. Not on the UI's thread.
pub fn write<R>(dir: &str, f: impl FnOnce(&mut Connection) -> rusqlite::Result<R>) -> Result<R, String> {
    let mut shared = open(dir)?;
    if dir.is_empty() {
        let shared = shared.as_mut().expect("opened above");
        shared.village = None;
        return f(&mut shared.conn).map_err(text);
    }
    drop(shared);
    let result = f(&mut connect(dir)?).map_err(text)?;
    // The next read, on the UI's thread, finds the village ready.
    with(dir, |o| {
        o.village = None;
        o.village()
    })?;
    Ok(result)
}

/// A database of version 2 with `rows`, for the test of its upgrade.
#[cfg(test)]
pub fn version_2(rows: &str) -> String {
    format!(
        "CREATE TABLE upgrades (id INTEGER); CREATE TABLE levels (level INTEGER); {} {PLAYER_SCHEMA} {rows}
         PRAGMA user_version = 2;",
        catalog::SCHEMA
    )
}

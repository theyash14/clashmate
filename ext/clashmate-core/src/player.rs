//! Saves an import: everything of it in one transaction, or nothing.

use std::sync::Mutex;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::history;
use crate::import::{Import, Timer, Warning};
use crate::village::{Queue, is_builder, queue};

const PARSER_VERSION: i64 = 1;
const PENDING_MS: i64 = 30 * 60 * 1000;

/// An export that was read and waits for the player to confirm it. It lives in memory only.
pub struct Pending {
    pub token: u32,
    pub raw: String,
    pub hash: String,
    pub import: Import,
    pub at_ms: i64,
}

pub static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

pub fn pending() -> std::sync::MutexGuard<'static, Option<Pending>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

impl Pending {
    pub fn new(raw: String, import: Import, at_ms: i64) -> Pending {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
        let hash = Sha256::digest(raw.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
        Pending { token: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed), raw, hash, import, at_ms }
    }

    pub fn is(&self, token: u32, now_ms: i64) -> bool {
        self.token == token && now_ms - self.at_ms <= PENDING_MS
    }
}

/// The levels an item gains, as many copies of it together.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gain {
    name: String,
    from: i64,
    to: i64,
    copies: i64,
    /// Its artwork at the new level.
    art: Option<String>,
    /// Its artwork at the old level, which turns into the new one.
    old_art: Option<String>,
    builder: bool,
    #[serde(skip)]
    wall: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewTimer {
    name: String,
    level: Option<i64>,
    ends_at: Option<i64>,
    /// "builder", "lab" or "pet".
    queue: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnknownItem {
    #[serde(rename = "type")]
    kind: &'static str,
    data_id: i64,
}

/// What the player sees before confirming.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    token: u32,
    tag: String,
    name: String,
    new_profile: bool,
    already_saved: bool,
    /// A newer export of this profile is saved: that one stays on screen.
    older: bool,
    exported_at: i64,
    town_hall: Option<i64>,
    builder_hall: Option<i64>,
    hall_art: Option<String>,
    /// What it raises over the newest import, the greatest first; empty for a new profile or an older export.
    gains: Vec<Gain>,
    /// How many upgrades that are; walls count as one, whatever their number.
    finished: i64,
    timers: Vec<ReviewTimer>,
    catalog_ready: bool,
    unknown: Vec<UnknownItem>,
    warnings: Vec<String>,
}

/// The saved import of the same export: the same text, or the same time.
pub fn saved(conn: &Connection, p: &Pending) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT id FROM imports WHERE tag = ?1 AND (hash = ?2 OR payload_ms = ?3) ORDER BY id DESC LIMIT 1",
        params![p.import.tag, p.hash, p.import.payload_ms],
        |r| r.get(0),
    )
    .optional()
}

fn profile_name(conn: &Connection, tag: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT name FROM profiles WHERE tag = ?1", [tag], |r| r.get(0)).optional()
}

/// What an export raises over a saved import. A hall comes first, then heroes, then what took longest. Items
/// that are not in the game data are left out: the review names them as unknown.
fn gains(conn: &Connection, since: i64, import: &Import) -> rusqlite::Result<Vec<Gain>> {
    let mut item = conn.prepare(
        "SELECT i.name, coalesce(l.asset_path, i.asset_path), i.village, i.catalog_id LIKE '%:wall',
                CASE WHEN i.data_id IN (?4, ?5) THEN 0 WHEN lower(i.type) = 'hero' THEN 1 ELSE 2 END,
                coalesce((SELECT sum(seconds) FROM catalog_levels WHERE data_id = ?1 AND level > ?2 AND level <= ?3), 0),
                coalesce(o.asset_path, i.asset_path)
         FROM catalog_items i LEFT JOIN catalog_levels l ON l.data_id = i.data_id AND l.level = ?3
              LEFT JOIN catalog_levels o ON o.data_id = i.data_id AND o.level = ?2
         WHERE i.data_id = ?1",
    )?;
    let halls = (crate::import::TOWN_HALL, crate::import::BUILDER_HALL);
    let mut gains: Vec<((i64, i64), Gain)> = Vec::new();
    for (id, from, to, copies) in history::gains(conn, since, &import.entities)? {
        let gain = item.query_row(params![id, from, to, halls.0, halls.1], |r| {
            let builder = is_builder(&r.get::<_, String>(2)?);
            let gain = Gain { name: r.get(0)?, from, to, copies, art: r.get(1)?, old_art: r.get(6)?, builder, wall: r.get(3)? };
            Ok(((r.get(4)?, -r.get::<_, i64>(5)?), gain))
        });
        gains.extend(gain.optional()?);
    }
    gains.sort_by(|(a, x), (b, y)| (a, &x.name, x.from).cmp(&(b, &y.name, y.from)));
    Ok(gains.into_iter().map(|(_, gain)| gain).collect())
}

pub fn review(conn: &Connection, p: &Pending) -> rusqlite::Result<Review> {
    let import = &p.import;
    let mut item = conn.prepare("SELECT name FROM catalog_items WHERE data_id = ?1")?;
    let mut name_of = |id: i64| item.query_row([id], |r| r.get::<_, String>(0)).optional();
    let mut unknown: Vec<UnknownItem> = Vec::new();
    for e in &import.entities {
        // No page shows obstacles, so one that is missing makes no difference.
        if e.kind != "obstacle" && !unknown.iter().any(|u| u.data_id == e.data_id) && name_of(e.data_id)?.is_none() {
            unknown.push(UnknownItem { kind: e.kind, data_id: e.data_id });
        }
    }
    let mut timers = Vec::new();
    for (e, t) in import.timers() {
        // Real exports carry no names, so without game data only the type is known.
        let fallback = || e.name.clone().unwrap_or_else(|| e.kind[..1].to_uppercase() + &e.kind[1..].replace('_', " "));
        timers.push(ReviewTimer {
            name: match e.part {
                Some(part) => part.name.to_owned(),
                None => name_of(e.data_id)?.unwrap_or_else(fallback),
            },
            level: e.part.map_or(e.level, |p| p.level),
            ends_at: t.ends_ms.map(|ms| ms / 1000),
            queue: match queue(e.kind, e.builder) {
                Some(Queue::PetHouse) => "pet",
                Some(_) => "lab",
                None => "builder",
            },
        });
    }
    timers.sort_by_key(|t| (t.ends_at.is_none(), t.ends_at));
    let known = profile_name(conn, &import.tag)?;
    let newest: Option<(i64, i64)> = conn
        .query_row(
            "SELECT id, payload_ms FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1",
            [&import.tag],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let gains = match newest.filter(|(_, ms)| *ms < import.payload_ms) {
        Some((id, _)) => gains(conn, id, import)?,
        None => Vec::new(),
    };
    Ok(Review {
        token: p.token,
        tag: import.tag.clone(),
        new_profile: known.is_none(),
        name: import.name.clone().or(known).unwrap_or_else(|| import.tag.clone()),
        already_saved: saved(conn, p)?.is_some(),
        older: newest.is_some_and(|(_, ms)| ms > import.payload_ms),
        exported_at: import.payload_ms / 1000,
        town_hall: import.town_hall,
        builder_hall: import.builder_hall,
        hall_art: conn
            .query_row(
                "SELECT asset_path FROM catalog_levels WHERE data_id = ?1 AND level = ?2",
                params![crate::import::TOWN_HALL, import.town_hall],
                |r| r.get(0),
            )
            .optional()?
            .flatten(),
        finished: gains.iter().map(|g| if g.wall { 1 } else { g.copies }).sum(),
        gains,
        timers,
        catalog_ready: conn.query_row("SELECT EXISTS (SELECT 1 FROM catalog_items)", [], |r| r.get(0))?,
        unknown,
        // Only what the player may miss: the other kinds change nothing that is shown.
        warnings: import
            .warnings
            .iter()
            .filter(|(w, _)| !matches!(w, Warning::UnknownId | Warning::UnknownSection | Warning::DuplicateRecord))
            .map(|(w, n)| w.message(*n))
            .collect(),
    })
}

/// Later than every other profile, also when the clock went back.
const SELECTED: &str = "(SELECT max(?1, coalesce(max(selected_ms), 0) + 1) FROM profiles)";

/// A profile on the device, as its card shows it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    tag: String,
    name: String,
    town_hall: Option<i64>,
    hall_art: Option<String>,
    /// When the game made its newest export, in Unix seconds.
    exported_at: Option<i64>,
    active: bool,
}

/// Every profile, the first added on top; the one selected last is active.
pub fn profiles(conn: &Connection) -> rusqlite::Result<Vec<Profile>> {
    conn.prepare(
        "SELECT p.tag, p.name, i.town_hall, l.asset_path, i.payload_ms / 1000,
                p.tag = (SELECT tag FROM profiles ORDER BY selected_ms DESC, rowid DESC LIMIT 1)
         FROM profiles p
         LEFT JOIN imports i ON i.id = (SELECT id FROM imports WHERE tag = p.tag ORDER BY payload_ms DESC, id DESC LIMIT 1)
         LEFT JOIN catalog_levels l ON l.data_id = ?1 AND l.level = i.town_hall
         ORDER BY p.created_ms, p.rowid",
    )?
    .query_map([crate::import::TOWN_HALL], |r| {
        Ok(Profile {
            tag: r.get(0)?,
            name: r.get(1)?,
            town_hall: r.get(2)?,
            hall_art: r.get(3)?,
            exported_at: r.get(4)?,
            active: r.get(5)?,
        })
    })?
    .collect()
}

pub fn select(conn: &Connection, tag: &str, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute(&format!("UPDATE profiles SET selected_ms = {SELECTED} WHERE tag = ?2"), params![now_ms, tag])
}

/// Deletes a profile with its imports, timers and official data: one statement, so all of it or
/// nothing. The profile selected before it is active then.
pub fn delete(conn: &Connection, tag: &str) -> rusqlite::Result<usize> {
    let deleted = conn.execute("DELETE FROM profiles WHERE tag = ?1", [tag])?;
    empty_log(conn);
    Ok(deleted)
}

/// Deletes every profile with all it has. The game data and the settings stay, and so does the mark
/// that the Kotlin app's data was moved: without it, it would come back.
pub fn delete_all(conn: &Connection) -> rusqlite::Result<usize> {
    let deleted = conn.execute("DELETE FROM profiles", [])?;
    empty_log(conn);
    Ok(deleted)
}

/// Until then the log of the database still has what was deleted. It is emptied later if something
/// reads now.
pub fn empty_log(conn: &Connection) {
    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
}

/// Saves the profile, the export as it was, its rows and its timers. An export that is saved
/// already only makes its profile the one that is shown.
pub fn save(conn: &mut Connection, p: &Pending, now_ms: i64) -> rusqlite::Result<()> {
    let import = &p.import;
    // It reads before it writes: another write in between, such as the game data, would fail it.
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if saved(&tx, p)?.is_some() {
        select(&tx, &import.tag, now_ms)?;
        return tx.commit();
    }
    // Real exports carry no name, so a profile keeps the one it has.
    let name = import.name.clone().or(profile_name(&tx, &import.tag)?).unwrap_or_else(|| import.tag.clone());
    tx.execute(
        &format!(
            "INSERT INTO profiles (tag, name, created_ms, updated_ms, selected_ms) VALUES (?2, ?3, ?1, ?1, {SELECTED})
             ON CONFLICT (tag) DO UPDATE SET name = excluded.name, updated_ms = excluded.updated_ms,
                selected_ms = excluded.selected_ms"
        ),
        params![now_ms, import.tag, name],
    )?;
    add(&tx, p, now_ms, now_ms)?;
    tx.commit()
}

/// The export as it was, its rows and its timers, for a profile that is there. `imported_ms`: when it was imported.
pub fn add(tx: &Connection, p: &Pending, imported_ms: i64, now_ms: i64) -> rusqlite::Result<()> {
    let import = &p.import;
    // The reminders of the export that was the newest: the same upgrade keeps its reminder.
    let reminders: Vec<(Option<i64>, bool, Option<i64>, i64, Option<String>)> = tx
        .prepare(
            "SELECT data_id, builder, from_level, ends_ms, label FROM timers
             WHERE reminder AND ends_ms > ?2 AND import_id =
                (SELECT id FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1)",
        )?
        .query_map(params![import.tag, now_ms], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<rusqlite::Result<_>>()?;
    tx.execute(
        "INSERT INTO imports (tag, payload_ms, imported_ms, raw_json, hash, parser_version, warnings, town_hall,
            builder_hall, experience, trophies, potions, clock_ready_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            import.tag,
            import.payload_ms,
            imported_ms,
            p.raw,
            p.hash,
            PARSER_VERSION,
            import.warning_count() as i64,
            import.town_hall,
            import.builder_hall,
            import.experience,
            import.trophies,
            (!import.potions.is_empty()).then(|| serde_json::to_string(&import.potions).expect("plain data")),
            import.clock_ready_ms
        ],
    )?;
    let id = tx.last_insert_rowid();
    {
        let mut entity = tx.prepare(
            "INSERT INTO imported_entities (import_id, data_id, type, builder, level, count, source_path, name, attributes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )?;
        let mut timer = tx.prepare(
            "INSERT INTO timers (tag, import_id, entity_id, data_id, kind, builder, from_level, payload_ms, seconds, ends_ms, label)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        )?;
        let mut timers = Vec::new();
        for e in &import.entities {
            entity.execute(params![
                id, e.data_id, e.kind, e.builder, e.level, e.count, e.source_path, e.name, e.attributes
            ])?;
            if let Some(Timer { seconds, ends_ms }) = e.timer {
                timer.execute(params![
                    import.tag,
                    id,
                    // A part is no upgrade of its building, whose row goes on as if nothing ran.
                    e.part.is_none().then(|| tx.last_insert_rowid()),
                    e.part.is_none().then_some(e.data_id),
                    e.kind,
                    e.builder,
                    e.part.map_or(e.level, |p| p.level),
                    import.payload_ms,
                    seconds,
                    ends_ms,
                    e.part.map(|p| p.name)
                ])?;
                timers.push((ends_ms, e));
            }
        }
        // One timer per upgrade: an imported one takes the place of one started in the app for the
        // same item and level, the closest in time when several copies match.
        let mut replaced = tx.prepare(
            "DELETE FROM timers WHERE id = (
                SELECT id FROM timers
                WHERE tag = ?1 AND import_id IS NULL AND data_id = ?2 AND builder = ?3 AND target_level = ?4
                ORDER BY abs(ends_ms - ?5), id LIMIT 1)
             RETURNING reminder",
        )?;
        // The copy whose end is the closest, when several are upgraded from the same level.
        let mut remind = tx.prepare(
            "UPDATE timers SET reminder = 1 WHERE id = (
                SELECT id FROM timers
                WHERE import_id = ?1 AND data_id IS ?2 AND label IS ?6 AND builder = ?3 AND from_level IS ?4 AND NOT reminder AND ends_ms > 0
                ORDER BY abs(ends_ms - ?5), id LIMIT 1)",
        )?;
        // An older export says nothing about what runs now.
        let newest: bool = tx.query_row(
            "SELECT NOT EXISTS (SELECT 1 FROM imports WHERE tag = ?1 AND payload_ms > ?2)",
            params![import.tag, import.payload_ms],
            |r| r.get(0),
        )?;
        if !newest {
            return Ok(());
        }
        timers.sort_by_key(|(ends, _)| (ends.is_none(), *ends));
        for (ends, e) in timers.into_iter().filter(|(_, e)| e.part.is_none()) {
            if let Some(level) = e.level {
                let reminder: Option<bool> = replaced
                    .query_row(params![import.tag, e.data_id, e.builder, level + 1, ends], |r| r.get(0))
                    .optional()?;
                if reminder == Some(true) {
                    remind.execute(params![id, e.data_id, e.builder, level, ends, None::<String>])?;
                }
            }
        }
        for (data_id, builder, level, ends, label) in reminders {
            remind.execute(params![id, data_id, builder, level, ends, label])?;
        }
    }
    Ok(())
}

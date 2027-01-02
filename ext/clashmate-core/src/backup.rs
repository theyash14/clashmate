//! A backup: one JSON file with what the player cannot get back otherwise. It has every profile with its exports as the
//! game made them, the timers started in the app, the reminders and the settings. The rest is worked out again from the
//! exports or downloaded. It is as private as the exports: nothing here logs it, and no error quotes it.

use std::{collections::HashSet, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use crate::{
    boosts::Boosts,
    import,
    player::{self, Pending},
    upgrades::set,
};

/// Raised when an older app could no longer read the file rightly.
const FORMAT: i64 = 1;
const APP: &str = "ClashMate";
/// What a backup starts with, whole or cut off.
const START: &str = r#"{"app":"ClashMate","#;
const SETTINGS: [&str; 9] = [
    "theme", "timer_finished", "builder_free", "lab_free", "clock_tower", "event_raid_weekend", "event_clan_games",
    "event_war_league", "event_season",
];

const FOREIGN: &str = "This file isn’t a ClashMate backup.";
const NEWER: &str = "This backup is from a newer version of ClashMate. Update the app, then restore it.";
const DAMAGED: &str = "This backup is damaged or incomplete, so it can’t be restored.";

#[derive(Deserialize)]
struct Head {
    app: String,
    format: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct File {
    app: String,
    format: i64,
    made_ms: i64,
    settings: Vec<(String, String)>,
    profiles: Vec<Profile>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    tag: String,
    name: String,
    created_ms: i64,
    selected_ms: i64,
    builders: Option<u8>,
    builders_source: Option<String>,
    /// Since 1.9.0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    boosts: Option<Boosts>,
    imports: Vec<Export>,
    /// Those started in the app; the others come with their export.
    timers: Vec<Timer>,
    /// The timers of the newest export that have a reminder.
    reminders: Vec<Reminder>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Export {
    imported_ms: i64,
    /// As the game made it.
    text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Timer {
    data_id: Option<i64>,
    kind: String,
    label: Option<String>,
    builder: bool,
    from_level: Option<i64>,
    target_level: Option<i64>,
    builder_slot: Option<i64>,
    payload_ms: Option<i64>,
    seconds: Option<i64>,
    ends_ms: Option<i64>,
    rule_version: Option<i64>,
    status: Option<String>,
    reminder: bool,
    created_ms: Option<i64>,
    updated_ms: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reminder {
    data_id: i64,
    builder: bool,
    from_level: Option<i64>,
    ends_ms: i64,
}

/// The whole backup. It is read again before it is handed out, so that one which could not be restored is never saved.
pub fn make(conn: &mut Connection, now_ms: i64) -> rusqlite::Result<Result<String, String>> {
    // One moment for everything, also when an import is saved meanwhile.
    let tx = conn.transaction()?;
    let file = File {
        app: APP.into(),
        format: FORMAT,
        made_ms: now_ms,
        settings: tx
            .prepare("SELECT key, value FROM settings ORDER BY key")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .filter(|s| s.as_ref().map_or(true, |(key, _): &(String, String)| SETTINGS.contains(&key.as_str())))
            .collect::<rusqlite::Result<_>>()?,
        profiles: profiles(&tx)?,
    };
    let text = serde_json::to_string(&file).expect("plain data");
    Ok(read(&text, now_ms).map(|_| text))
}

fn profiles(conn: &Connection) -> rusqlite::Result<Vec<Profile>> {
    let mut profiles: Vec<Profile> = conn
        .prepare("SELECT tag, name, created_ms, selected_ms, builders, builders_source FROM profiles ORDER BY created_ms, rowid")?
        .query_map([], |r| {
            Ok(Profile {
                tag: r.get(0)?,
                name: r.get(1)?,
                created_ms: r.get(2)?,
                selected_ms: r.get(3)?,
                builders: r.get(4)?,
                builders_source: r.get(5)?,
                boosts: None,
                imports: Vec::new(),
                timers: Vec::new(),
                reminders: Vec::new(),
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut imports = conn.prepare("SELECT imported_ms, raw_json FROM imports WHERE tag = ?1 ORDER BY payload_ms, id")?;
    let mut timers = conn.prepare(
        "SELECT data_id, kind, label, builder, from_level, target_level, builder_slot, payload_ms, seconds, ends_ms,
                rule_version, status, reminder, created_ms, updated_ms
         FROM timers WHERE tag = ?1 AND import_id IS NULL ORDER BY id",
    )?;
    let mut reminders = conn.prepare(
        "SELECT data_id, builder, from_level, ends_ms FROM timers
         WHERE reminder AND data_id IS NOT NULL AND ends_ms IS NOT NULL AND import_id =
            (SELECT id FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1) ORDER BY id",
    )?;
    for p in &mut profiles {
        p.boosts = Boosts::of(conn, &p.tag)?;
        p.imports = imports
            .query_map([&p.tag], |r| Ok(Export { imported_ms: r.get(0)?, text: r.get(1)? }))?
            .collect::<rusqlite::Result<_>>()?;
        p.timers = timers
            .query_map([&p.tag], |r| {
                Ok(Timer {
                    data_id: r.get(0)?,
                    kind: r.get(1)?,
                    label: r.get(2)?,
                    builder: r.get(3)?,
                    from_level: r.get(4)?,
                    target_level: r.get(5)?,
                    builder_slot: r.get(6)?,
                    payload_ms: r.get(7)?,
                    seconds: r.get(8)?,
                    ends_ms: r.get(9)?,
                    rule_version: r.get(10)?,
                    status: r.get(11)?,
                    reminder: r.get(12)?,
                    created_ms: r.get(13)?,
                    updated_ms: r.get(14)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        p.reminders = reminders
            .query_map([&p.tag], |r| {
                Ok(Reminder { data_id: r.get(0)?, builder: r.get(1)?, from_level: r.get(2)?, ends_ms: r.get(3)? })
            })?
            .collect::<rusqlite::Result<_>>()?;
    }
    Ok(profiles)
}

/// A backup that was read and waits for the player to confirm it. It lives in memory only.
pub struct Backup {
    pub token: u32,
    file: File,
}

pub static PENDING: Mutex<Option<Backup>> = Mutex::new(None);

pub fn pending() -> std::sync::MutexGuard<'static, Option<Backup>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Checks a backup as a whole, with the rules of an import for each export in it.
pub fn read(text: &str, now_ms: i64) -> Result<Backup, String> {
    let head: Head = serde_json::from_str(text).map_err(|_| if text.starts_with(START) { DAMAGED } else { FOREIGN })?;
    if head.app != APP {
        return Err(FOREIGN.into());
    }
    if head.format > FORMAT {
        return Err(NEWER.into());
    }
    let file: File = serde_json::from_str(text).map_err(|_| DAMAGED)?;
    let mut tags = HashSet::new();
    let good = file.profiles.iter().all(|p| {
        import::normalize_tag(&p.tag).as_ref() == Some(&p.tag)
            && tags.insert(&p.tag)
            && p.boosts.is_none_or(|b| b.valid())
            && p.imports.iter().all(|i| import::parse(&i.text, &HashSet::new(), now_ms).is_ok_and(|read| read.tag == p.tag))
    });
    if !good {
        return Err(DAMAGED.into());
    }
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
    Ok(Backup { token: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed), file })
}

/// What restoring adds to a profile.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    tag: String,
    name: String,
    town_hall: Option<i64>,
    hall_art: Option<String>,
    new_profile: bool,
    imports: usize,
}

/// What the player sees before confirming.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    token: u32,
    made_at: i64,
    profiles: Vec<Added>,
}

/// Restores it and takes that back: the player sees exactly what would happen.
pub fn review(conn: &mut Connection, backup: &Backup, now_ms: i64) -> rusqlite::Result<Review> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let profiles = add(&tx, &backup.file, now_ms)?;
    tx.rollback()?;
    Ok(Review { token: backup.token, made_at: backup.file.made_ms / 1000, profiles })
}

/// All of it in one transaction, or nothing.
pub fn restore(conn: &mut Connection, backup: &Backup, now_ms: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    add(&tx, &backup.file, now_ms)?;
    tx.commit()
}

/// Adds what is missing and changes nothing that is here. The settings and the profile that is shown come from the
/// backup only on an empty app.
fn add(tx: &Connection, file: &File, now_ms: i64) -> rusqlite::Result<Vec<Added>> {
    let known: HashSet<i64> =
        tx.prepare("SELECT data_id FROM catalog_items")?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
    let empty: bool = tx.query_row("SELECT NOT EXISTS (SELECT 1 FROM profiles)", [], |r| r.get(0))?;
    if empty {
        for (key, value) in file.settings.iter().filter(|(key, _)| SETTINGS.contains(&key.as_str())) {
            set(tx, key, value)?;
        }
    }
    file.profiles.iter().map(|p| add_profile(tx, p, &known, empty, now_ms)).collect()
}

fn add_profile(tx: &Connection, p: &Profile, known: &HashSet<i64>, empty: bool, now_ms: i64) -> rusqlite::Result<Added> {
    let newest = "SELECT max(payload_ms) FROM imports WHERE tag = ?1";
    let here: Option<i64> = tx.query_row(newest, [&p.tag], |r| r.get(0))?;
    // Never above the profile that is shown.
    let selected = if empty { p.selected_ms } else { 0 };
    let new_profile = tx.execute(
        "INSERT INTO profiles (tag, name, created_ms, updated_ms, selected_ms) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT DO NOTHING",
        params![p.tag, p.name, p.created_ms, now_ms, selected],
    )? > 0;
    tx.execute(
        "UPDATE profiles SET builders = ?2, builders_source = ?3 WHERE tag = ?1 AND builders IS NULL",
        params![p.tag, p.builders, p.builders_source],
    )?;
    if let (Some(boosts), None) = (p.boosts, Boosts::of(tx, &p.tag)?) {
        boosts.save(tx, &p.tag)?;
    }
    let mut imports = 0;
    for export in &p.imports {
        // `read` checked it.
        let import = import::parse(&export.text, known, now_ms).map_err(|_| rusqlite::Error::InvalidQuery)?;
        let one = Pending::new(export.text.clone(), import, now_ms);
        if player::saved(tx, &one)?.is_none() {
            player::add(tx, &one, export.imported_ms, now_ms)?;
            imports += 1;
        }
    }
    let restored: Option<i64> = tx.query_row(newest, [&p.tag], |r| r.get(0))?;
    // Timers are as they were with the newest export: with that one or a newer one here already, those here count.
    if new_profile || restored > here {
        add_timers(tx, p)?;
    }
    let town_hall: Option<i64> = tx
        .query_row(
            "SELECT town_hall FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1",
            [&p.tag],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    Ok(Added {
        name: tx.query_row("SELECT name FROM profiles WHERE tag = ?1", [&p.tag], |r| r.get(0))?,
        tag: p.tag.clone(),
        hall_art: tx
            .query_row(
                "SELECT asset_path FROM catalog_levels WHERE data_id = ?1 AND level = ?2",
                params![import::TOWN_HALL, town_hall],
                |r| r.get(0),
            )
            .optional()?
            .flatten(),
        town_hall,
        new_profile,
        imports,
    })
}

fn add_timers(tx: &Connection, p: &Profile) -> rusqlite::Result<()> {
    let mut timer = tx.prepare(
        "INSERT INTO timers (tag, data_id, kind, label, builder, from_level, target_level, builder_slot, payload_ms,
            seconds, ends_ms, rule_version, status, reminder, created_ms, updated_ms)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16
         WHERE NOT EXISTS (SELECT 1 FROM timers WHERE tag = ?1 AND import_id IS NULL AND data_id IS ?2 AND builder = ?5
                           AND target_level IS ?7)",
    )?;
    for t in &p.timers {
        timer.execute(params![
            p.tag, t.data_id, t.kind, t.label, t.builder, t.from_level, t.target_level, t.builder_slot, t.payload_ms,
            t.seconds, t.ends_ms, t.rule_version, t.status, t.reminder, t.created_ms, t.updated_ms
        ])?;
    }
    // Before 1.10.0 a timer ended at its normal time, also while a potion ran.
    let mut remind = tx.prepare(
        "UPDATE timers SET reminder = 1 WHERE id = (
            SELECT id FROM timers
            WHERE data_id = ?2 AND builder = ?3 AND from_level IS ?4 AND (ends_ms = ?5 OR payload_ms + seconds * 1000 = ?5) AND NOT reminder AND import_id =
                (SELECT id FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1)
            ORDER BY id LIMIT 1)",
    )?;
    for r in &p.reminders {
        remind.execute(params![p.tag, r.data_id, r.builder, r.from_level, r.ends_ms])?;
    }
    Ok(())
}

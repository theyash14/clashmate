//! Which timers get a notification: the rules of ClashMate's `TimerAlertPolicy` and
//! `TimerSchedulingPolicy`. `nsh-alarms` schedules them.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

/// How long after its deadline a reminder can still be on its way: Android delivers them late.
const DUE_MS: i64 = 60 * 60 * 1000;

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Alert {
    /// The timer's.
    id: i64,
    /// Unix milliseconds.
    at: i64,
    title: &'static str,
    body: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Switches {
    pub timer_finished: bool,
    pub builder_free: bool,
    /// At the exact time, for which Android asks for an access of its own.
    pub on_time: bool,
}

/// The first two are on until the player turns them off, as in the Kotlin app; `on_time` is off until turned on.
pub fn switches(conn: &Connection) -> rusqlite::Result<Switches> {
    let on = |key: &str| {
        conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM settings WHERE key = ?1 AND value = 'false')", [key], |r| r.get(0))
    };
    let on_time = "SELECT EXISTS (SELECT 1 FROM settings WHERE key = 'on_time' AND value = 'true')";
    Ok(Switches {
        timer_finished: on("timer_finished")?,
        builder_free: on("builder_free")?,
        on_time: conn.query_row(on_time, [], |r| r.get(0))?,
    })
}

/// Whose timer it is, and in which village.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Place {
    tag: String,
    builder: bool,
}

/// Where a reminder's timer shows; `None` once the timer is gone.
pub fn place(conn: &Connection, timer: u32) -> rusqlite::Result<Option<Place>> {
    conn.query_row("SELECT tag, builder FROM timers WHERE id = ?1", [timer], |r| Ok(Place { tag: r.get(0)?, builder: r.get(1)? }))
        .optional()
}

/// Whether an upgrade of this kind takes a builder.
pub fn uses_builder(kind: &str) -> bool {
    matches!(kind.to_lowercase().as_str(), "building" | "trap" | "hero" | "helper" | "upgrade" | "wall")
}

/// The notifications of every profile's current timers (the newest export's and the ones started
/// here), one for each deadline at most. Those of the last hour are there too, so that one which
/// Android has not delivered yet is not taken for one that is no longer wanted. An upgrade that the
/// official data shows as done before its deadline, with a book or gems, gets none.
pub fn plan(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<Alert>> {
    let switches = switches(conn)?;
    let mut query = conn.prepare(
        "SELECT t.id, t.ends_ms, t.kind, t.reminder, coalesce(c.name, t.label, 'Upgrade')
         FROM timers t LEFT JOIN catalog_items c USING (data_id)
         WHERE t.ends_ms > ?1 AND coalesce(t.status, 'verified') = 'verified'
           AND (t.import_id IS NULL OR t.import_id = (
                SELECT i.id FROM imports i WHERE i.tag = t.tag ORDER BY i.payload_ms DESC, i.id DESC LIMIT 1))
           AND NOT (t.ends_ms > ?2 AND EXISTS (
                SELECT 1 FROM official_entities o
                WHERE o.catalog_id = c.catalog_id AND o.level >= coalesce(t.target_level, t.from_level + 1)
                  AND o.snapshot_id = (SELECT s.id FROM official_snapshots s WHERE s.tag = t.tag
                                       ORDER BY s.fetched_ms DESC, s.id DESC LIMIT 1)))
         ORDER BY t.ends_ms, t.id",
    )?;
    let rows = query.query_map(params![now_ms - DUE_MS, now_ms], |r| {
        let (kind, reminder, name): (String, bool, String) = (r.get(2)?, r.get(3)?, r.get(4)?);
        // A finished builder upgrade means a free builder, so the first says it all.
        let (title, body) = if reminder && switches.timer_finished {
            ("Upgrade complete", format!("{name} is ready."))
        } else if switches.builder_free && uses_builder(&kind) {
            ("A builder is free", format!("{name} is finished."))
        } else {
            return Ok(None);
        };
        Ok(Some(Alert { id: r.get(0)?, at: r.get(1)?, title, body }))
    })?;
    rows.filter_map(Result::transpose).collect()
}

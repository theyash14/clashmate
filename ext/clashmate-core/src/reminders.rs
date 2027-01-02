//! Which timers get a notification: the rules of ClashMate's `TimerAlertPolicy` and
//! `TimerSchedulingPolicy`. `nsh-alarms` schedules them.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::{
    events,
    village::{Queue, queue},
};

/// How long after its deadline a reminder can still be on its way: Android delivers them late.
pub const DUE_MS: i64 = 60 * 60 * 1000;

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Alert {
    /// The timer's, or one of `CLOCK_TOWERS` or events.rs.
    pub id: i64,
    /// Unix milliseconds.
    pub at: i64,
    pub title: &'static str,
    pub body: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Switches {
    pub timer_finished: bool,
    pub builder_free: bool,
    /// The Laboratory, the Star Laboratory or the Pet House.
    pub lab_free: bool,
    pub clock_tower: bool,
}

/// All are on until the player turns them off, as in the Kotlin app.
pub fn switches(conn: &Connection) -> rusqlite::Result<Switches> {
    let on = |key: &str| {
        conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM settings WHERE key = ?1 AND value = 'false')", [key], |r| r.get(0))
    };
    Ok(Switches { timer_finished: on("timer_finished")?, builder_free: on("builder_free")?, lab_free: on("lab_free")?, clock_tower: on("clock_tower")? })
}

/// Whose timer it is, and in which village.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Place {
    tag: String,
    builder: bool,
}

/// The IDs of the notifications for a Clock Tower that is ready, before that of its import.
const CLOCK_TOWERS: i64 = 900_000_000;

/// Where a reminder's timer or Clock Tower shows; `None` once it is gone.
pub fn place(conn: &Connection, timer: u32) -> rusqlite::Result<Option<Place>> {
    if i64::from(timer) > CLOCK_TOWERS {
        let import = i64::from(timer) - CLOCK_TOWERS;
        return conn
            .query_row("SELECT tag FROM imports WHERE id = ?1", [import], |r| Ok(Place { tag: r.get(0)?, builder: true }))
            .optional();
    }
    conn.query_row("SELECT tag, builder FROM timers WHERE id = ?1", [timer], |r| Ok(Place { tag: r.get(0)?, builder: r.get(1)? }))
        .optional()
}

/// Whether an upgrade of this kind takes a builder.
pub fn uses_builder(kind: &str) -> bool {
    matches!(kind.to_lowercase().as_str(), "building" | "trap" | "guardian" | "hero" | "helper" | "upgrade" | "wall")
}

/// The notifications of every profile's current timers (the newest export's and the ones started
/// here), one for each deadline at most. Those of the last hour are there too, so that one which
/// Android has not delivered yet is not taken for one that is no longer wanted. An upgrade that the
/// official data shows as done before its deadline, with a book or gems, gets none.
pub fn plan(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<Alert>> {
    let switches = switches(conn)?;
    let mut query = conn.prepare(
        "SELECT t.id, t.ends_ms, t.kind, t.reminder, t.builder, coalesce(c.name, t.label, 'Upgrade')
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
        let (kind, reminder, builder, name): (String, bool, bool, String) = (r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
        let queue = queue(&kind, builder).filter(|_| switches.lab_free);
        // A finished builder upgrade means a free builder, so the first says it all.
        let (title, body) = if reminder && switches.timer_finished {
            ("Upgrade complete", format!("{name} is ready."))
        } else if switches.builder_free && uses_builder(&kind) {
            ("A builder is free", format!("{name} is finished."))
        } else if let Some(queue) = queue {
            let title = match queue {
                Queue::Laboratory => "The Laboratory is free",
                Queue::StarLaboratory => "The Star Laboratory is free",
                Queue::PetHouse => "The Pet House is free",
            };
            (title, format!("{name} is finished."))
        } else {
            return Ok(None);
        };
        Ok(Some(Alert { id: r.get(0)?, at: r.get(1)?, title, body }))
    })?;
    let mut plan: Vec<Alert> = rows.filter_map(Result::transpose).collect::<rusqlite::Result<_>>()?;
    if switches.clock_tower {
        let mut query = conn.prepare(
            "SELECT i.id, i.clock_ready_ms FROM imports i
             WHERE i.clock_ready_ms > ?1 AND i.id = (
                SELECT n.id FROM imports n WHERE n.tag = i.tag ORDER BY n.payload_ms DESC, n.id DESC LIMIT 1)",
        )?;
        let towers = query.query_map([now_ms - DUE_MS], |r| {
            let body = "You can use it again in the Builder Base.".into();
            Ok(Alert { id: CLOCK_TOWERS + r.get::<_, i64>(0)?, at: r.get(1)?, title: "The Clock Tower is ready", body })
        })?;
        plan.extend(towers.collect::<rusqlite::Result<Vec<_>>>()?);
    }
    plan.extend(events::alerts(conn, now_ms)?);
    plan.sort_by_key(|a| (a.at, a.id));
    Ok(plan)
}

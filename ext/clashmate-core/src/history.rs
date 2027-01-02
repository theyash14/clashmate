//! What happened to a profile: its imports, and the upgrades that finished between them. The
//! rules are the Kotlin app's, except that an upgrade also takes its time from a timer of the
//! older import, and copies that finished alike without a time are one entry.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::import::{BUILDER_HALL, Entity, TOWN_HALL};
use crate::village::{is_builder, is_progress};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    key: String,
    /// "import", "builder", "lab", "hero", "pet" or "other".
    kind: &'static str,
    /// `None` for an import.
    name: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    copies: i64,
    /// Unix seconds; without `timed` only its day is known, that of the later import.
    at: i64,
    timed: bool,
    art: Option<String>,
    import: Option<i64>,
    town_hall: Option<i64>,
    /// There is an import before this one.
    comparable: bool,
    /// The newest import, which the other screens show.
    current: bool,
    #[serde(skip)]
    at_ms: i64,
}

#[derive(Clone)]
struct Import {
    id: i64,
    at_ms: i64,
    halls: [Option<i64>; 4],
}

/// Data ID, type, Builder Base and the export's own name.
#[derive(PartialEq, Eq, PartialOrd, Ord, Hash, Clone)]
struct Key {
    kind: String,
    data_id: Option<i64>,
    builder: bool,
    name: Option<String>,
}

/// How many copies there are of each level; `None` for what has no level.
type Copies = BTreeMap<Option<i64>, i64>;

fn imports(conn: &Connection, tag: &str) -> rusqlite::Result<Vec<Import>> {
    conn.prepare(
        "SELECT id, payload_ms, town_hall, builder_hall, experience, trophies FROM imports
         WHERE tag = ?1 ORDER BY payload_ms, id",
    )?
    .query_map([tag], |r| {
        Ok(Import { id: r.get(0)?, at_ms: r.get(1)?, halls: [r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?] })
    })?
    .collect()
}

fn owned(conn: &Connection, import: i64) -> rusqlite::Result<BTreeMap<Key, Copies>> {
    let mut query = conn.prepare_cached(
        "SELECT type, data_id, builder, CASE WHEN data_id IS NULL THEN name END, level, sum(count)
         FROM imported_entities WHERE import_id = ?1 GROUP BY 1, 2, 3, 4, 5",
    )?;
    let mut rows = query.query([import])?;
    let mut owned: BTreeMap<Key, Copies> = BTreeMap::new();
    while let Some(r) = rows.next()? {
        let key = Key { kind: r.get(0)?, data_id: r.get(1)?, builder: r.get(2)?, name: r.get(3)? };
        owned.entry(key).or_default().insert(r.get(4)?, r.get(5)?);
    }
    Ok(owned)
}

/// The copies that gained levels, from and to. Copies are paired lowest to lowest; new ones, the
/// lowest, are left out: building something is not an upgrade. With fewer than before, some were merged into another
/// building. The export doesn't say which, so those stay that explain the levels with the fewest upgrades.
fn raised(before: &Copies, after: &Copies) -> Vec<(i64, i64)> {
    let levels = |copies: &Copies| -> Vec<i64> {
        copies.iter().filter_map(|(l, n)| l.map(|l| (l, (*n).max(0) as usize))).flat_map(|(l, n)| vec![l; n]).collect()
    };
    let (before, after) = (levels(before), levels(after));
    if after.len() < before.len() {
        let mut left = before;
        let mut steps = Vec::new();
        // The highest first, each from the highest that it can have been.
        for to in after.into_iter().rev() {
            let Some(at) = left.iter().rposition(|from| *from <= to) else { break };
            steps.push((left.remove(at), to));
        }
        steps.retain(|(from, to)| from < to);
        steps.reverse();
        return steps;
    }
    let new = after.len() - before.len();
    before.iter().zip(&after[new..]).filter(|(from, to)| from < to).map(|(from, to)| (*from, *to)).collect()
}

/// The levels gained, one for each level of each copy.
fn gained(before: &Copies, after: &Copies) -> Vec<i64> {
    raised(before, after).into_iter().flat_map(|(from, to)| from + 1..=to).collect()
}

/// What an export raised over a saved import: the item, from, to, and how many copies.
pub fn gains(conn: &Connection, since: i64, export: &[Entity]) -> rusqlite::Result<Vec<(i64, i64, i64, i64)>> {
    let mut after: BTreeMap<Key, Copies> = BTreeMap::new();
    for e in export {
        let key = Key { kind: e.kind.into(), data_id: Some(e.data_id), builder: e.builder, name: None };
        *after.entry(key).or_default().entry(e.level).or_default() += e.count;
    }
    let before = owned(conn, since)?;
    let mut gains = Vec::new();
    for (key, after) in &after {
        let (Some(id), Some(before)) = (key.data_id, before.get(key)) else { continue };
        let mut same: BTreeMap<(i64, i64), i64> = BTreeMap::new();
        for step in raised(before, after) {
            *same.entry(step).or_default() += 1;
        }
        gains.extend(same.into_iter().map(|((from, to), copies)| (id, from, to, copies)));
    }
    Ok(gains)
}

fn kind(kind: &str) -> &'static str {
    match kind {
        "hero" => "hero",
        "troop" | "spell" | "siege" | "siege_machine" | "laboratory" => "lab",
        "pet" => "pet",
        "building" | "trap" | "guardian" | "helper" | "upgrade" | "wall" => "builder",
        _ => "other",
    }
}

struct Names<'a> {
    conn: &'a Connection,
    known: HashMap<i64, Option<String>>,
}

impl Names<'_> {
    fn of(&mut self, key: &Key) -> rusqlite::Result<String> {
        let Some(id) = key.data_id else { return Ok(key.name.clone().unwrap_or_else(|| key.kind.clone())) };
        if let Some(name) = self.known.get(&id) {
            return Ok(name.clone().unwrap_or_else(|| format!("#{id}")));
        }
        let name: Option<String> = self
            .conn
            .prepare_cached("SELECT name FROM catalog_items WHERE data_id = ?1")?
            .query_row([id], |r| r.get(0))
            .optional()?;
        self.known.insert(id, name.clone());
        Ok(name.unwrap_or_else(|| format!("#{id}")))
    }
}

/// The tag of the profile that is shown.
fn shown(conn: &Connection) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT tag FROM profiles ORDER BY selected_ms DESC, rowid DESC LIMIT 1", [], |r| r.get(0)).optional()
}

/// The levels of one village, import by import.
#[derive(Serialize)]
pub struct Progress {
    /// All levels in the newest import.
    levels: i64,
    /// One for each import, oldest first.
    points: Vec<Point>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    /// Unix seconds.
    at: i64,
    /// The levels gained since the first import. It never falls: a building that is merged into another one takes nothing away.
    gained: i64,
    /// The Town Hall, or the Builder Hall, and its picture.
    hall: Option<i64>,
    hall_art: Option<String>,
}

/// How the profile that is shown has grown in one village; `None` without a profile, game data or any level there.
pub fn progress(conn: &Connection, builder: bool) -> rusqlite::Result<Option<Progress>> {
    let Some(tag) = shown(conn)? else { return Ok(None) };
    let counted: HashSet<i64> = conn
        .prepare("SELECT data_id, lower(type), catalog_id, village FROM catalog_items")?
        .query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)))?
        .filter_map(|row| {
            row.map(|(id, kind, name, village)| (is_builder(&village) == builder && is_progress(&kind, &name)).then_some(id)).transpose()
        })
        .collect::<rusqlite::Result<_>>()?;
    let mut query = conn.prepare(
        "SELECT data_id, sum(max(level, 0) * max(count, 1)) FROM imported_entities
         WHERE import_id = ?1 AND data_id IS NOT NULL AND level IS NOT NULL GROUP BY 1",
    )?;
    let hall_id = if builder { BUILDER_HALL } else { TOWN_HALL };
    let mut art = conn.prepare("SELECT asset_path FROM catalog_levels WHERE data_id = ?1 AND level = ?2")?;
    let mut points: Vec<Point> = Vec::new();
    let mut before: Option<HashMap<i64, i64>> = None;
    for import in imports(conn, &tag)? {
        let mut levels: HashMap<i64, i64> =
            query.query_map([import.id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        levels.retain(|id, _| counted.contains(id));
        let gained = before.as_ref().map_or(0, |before| {
            levels.iter().map(|(id, now)| (now - before.get(id).copied().unwrap_or_default()).max(0)).sum()
        });
        let hall = import.halls[usize::from(builder)];
        points.push(Point {
            at: import.at_ms.div_euclid(1000),
            gained: points.last().map_or(0, |p| p.gained) + gained,
            hall,
            hall_art: art.query_row([Some(hall_id), hall], |r| r.get(0)).optional()?.flatten(),
        });
        before = Some(levels);
    }
    let levels = before.map_or(0, |levels| levels.values().sum());
    Ok((levels > 0).then_some(Progress { levels, points }))
}

/// The history of the profile that is shown, newest first; an import comes before what it found.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<Entry>> {
    let Some(tag) = shown(conn)? else { return Ok(Vec::new()) };
    let imports = imports(conn, &tag)?;
    let mut names = Names { conn, known: HashMap::new() };
    let mut art = conn.prepare(
        "SELECT coalesce(l.asset_path, c.asset_path) FROM catalog_items c
         LEFT JOIN catalog_levels l ON l.data_id = c.data_id AND l.level = ?2 WHERE c.data_id = ?1",
    )?;
    // Those of the older import, and those started in the app, that ended before the newer one.
    let mut timers = conn.prepare(
        "SELECT id, data_id, builder, coalesce(target_level, from_level + 1), ends_ms FROM timers
         WHERE tag = ?1 AND (import_id = ?2 OR import_id IS NULL) AND data_id IS NOT NULL AND ends_ms > ?3 AND ends_ms <= ?4
         ORDER BY ends_ms, id",
    )?;
    let mut entries: Vec<Entry> = Vec::new();
    let mut before: Option<(&Import, BTreeMap<Key, Copies>)> = None;
    for (at, import) in imports.iter().enumerate() {
        entries.push(Entry {
            key: format!("import-{}", import.id),
            kind: "import",
            name: None,
            from: None,
            to: None,
            copies: 1,
            at: import.at_ms.div_euclid(1000),
            timed: true,
            art: None,
            import: Some(import.id),
            town_hall: import.halls[0],
            comparable: at > 0,
            current: at + 1 == imports.len(),
            at_ms: import.at_ms,
        });
        let after = owned(conn, import.id)?;
        if let Some((older, before)) = before.take() {
            let mut ended: Vec<(i64, i64, bool, Option<i64>, i64)> = timers
                .query_map(params![tag, older.id, older.at_ms, import.at_ms], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                })?
                .collect::<rusqlite::Result<_>>()?;
            for (key, after) in &after {
                let Some(levels) = before.get(key).map(|before| gained(before, after)) else { continue };
                let mut untimed: BTreeMap<i64, i64> = BTreeMap::new();
                let mut found = Vec::new();
                for level in levels {
                    let timer = ended
                        .iter()
                        .position(|t| Some(t.1) == key.data_id && t.2 == key.builder && t.3 == Some(level));
                    match timer {
                        Some(i) => {
                            let timer = ended.remove(i);
                            found.push((format!("timer-{}", timer.0), level, 1, Some(timer.4)));
                        }
                        None => *untimed.entry(level).or_default() += 1,
                    }
                }
                found.extend(untimed.into_iter().map(|(level, copies)| (String::new(), level, copies, None)));
                for (id, level, copies, ends) in found {
                    let at_ms = ends.unwrap_or(import.at_ms);
                    entries.push(Entry {
                        key: format!(
                            "{}-{}-{}-{}-{}-{level}-{id}",
                            import.id,
                            key.kind,
                            key.data_id.unwrap_or_default(),
                            key.builder,
                            key.name.as_deref().unwrap_or_default()
                        ),
                        kind: kind(&key.kind),
                        name: Some(names.of(key)?),
                        from: Some(level - 1),
                        to: Some(level),
                        copies,
                        at: at_ms.div_euclid(1000),
                        timed: ends.is_some(),
                        art: match key.data_id {
                            Some(id) => art.query_row([id, level], |r| r.get(0)).optional()?.flatten(),
                            None => None,
                        },
                        import: None,
                        town_hall: None,
                        comparable: false,
                        current: false,
                        at_ms,
                    });
                }
            }
        }
        before = Some((import, after));
    }
    // Stable: within one moment the order above stays, by type.
    entries.sort_by_key(|e| (std::cmp::Reverse(e.at_ms), e.kind != "import"));
    Ok(entries)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Side {
    at: i64,
    town_hall: Option<i64>,
    builder_hall: Option<i64>,
    experience: Option<i64>,
    trophies: Option<i64>,
}

impl From<&Import> for Side {
    fn from(i: &Import) -> Side {
        let [town_hall, builder_hall, experience, trophies] = i.halls;
        Side { at: i.at_ms.div_euclid(1000), town_hall, builder_hall, experience, trophies }
    }
}

#[derive(Serialize)]
pub struct Change {
    name: String,
    /// `[level, copies]`, lowest first and without a level first; empty when it was not owned.
    before: Vec<(Option<i64>, i64)>,
    after: Vec<(Option<i64>, i64)>,
}

#[derive(Serialize)]
pub struct Comparison {
    before: Side,
    after: Side,
    changes: Vec<Change>,
}

/// What changed since the import before `import`; `None` for the first.
pub fn compare(conn: &Connection, import: i64) -> rusqlite::Result<Option<Comparison>> {
    let tag: Option<String> =
        conn.query_row("SELECT tag FROM imports WHERE id = ?1", [import], |r| r.get(0)).optional()?;
    let Some(tag) = tag else { return Ok(None) };
    let imports = imports(conn, &tag)?;
    let Some(at) = imports.iter().position(|i| i.id == import).filter(|at| *at > 0) else { return Ok(None) };
    let (older, newer) = (&imports[at - 1], &imports[at]);
    let (before, after) = (owned(conn, older.id)?, owned(conn, newer.id)?);
    let mut names = Names { conn, known: HashMap::new() };
    let copies = |of: Option<&Copies>| of.map(|c| c.iter().map(|(l, n)| (*l, *n)).collect()).unwrap_or_default();
    let mut changes = Vec::new();
    let keys: HashSet<&Key> = before.keys().chain(after.keys()).collect();
    for key in keys {
        let (before, after) = (before.get(key), after.get(key));
        if before != after {
            let change = Change { name: names.of(key)?, before: copies(before), after: copies(after) };
            changes.push(((key.kind.clone(), change.name.clone(), key.clone()), change));
        }
    }
    changes.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(Some(Comparison {
        before: older.into(),
        after: newer.into(),
        changes: changes.into_iter().map(|(_, change)| change).collect(),
    }))
}

const OLDER: &str = "FROM imports WHERE id = ?1 AND id <> (
    SELECT n.id FROM imports n WHERE n.tag = imports.tag ORDER BY n.payload_ms DESC, n.id DESC LIMIT 1)";

/// The tag, hash and time of an import that `delete` would delete.
pub fn older(conn: &Connection, import: i64) -> rusqlite::Result<Option<(String, String, i64)>> {
    let row = |r: &rusqlite::Row| Ok((r.get(0)?, r.get(1)?, r.get(2)?));
    conn.query_row(&format!("SELECT tag, hash, payload_ms {OLDER}"), [import], row).optional()
}

/// Deletes an import with its rows and timers, in one statement. The newest of a profile stays:
/// the other screens show it.
pub fn delete(conn: &Connection, import: i64) -> rusqlite::Result<usize> {
    let deleted = conn.execute(&format!("DELETE {OLDER}"), [import])?;
    crate::player::empty_log(conn);
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steps(before: &[(i64, i64)], after: &[(i64, i64)]) -> Vec<(i64, i64)> {
        let copies = |of: &[(i64, i64)]| of.iter().map(|&(level, count)| (Some(level), count)).collect();
        raised(&copies(before), &copies(after))
    }

    #[test]
    fn merged_copies_are_no_upgrades() {
        // Two of level 20 became another building: the other two stayed as they were.
        assert_eq!(steps(&[(20, 2), (21, 2)], &[(21, 2)]), []);
        assert_eq!(steps(&[(19, 1), (20, 2), (21, 2)], &[(20, 1), (21, 2)]), []);
        // One of the others was upgraded too.
        assert_eq!(steps(&[(20, 4)], &[(20, 1), (21, 1)]), [(20, 21)]);
        assert_eq!(steps(&[(14, 1), (21, 2)], &[(15, 1), (21, 1)]), [(14, 15)]);
        // As many as before, and a new one.
        assert_eq!(steps(&[(20, 2), (21, 1)], &[(20, 1), (21, 2)]), [(20, 21)]);
        assert_eq!(steps(&[(20, 2)], &[(1, 1), (20, 1), (21, 1)]), [(20, 21)]);
    }
}

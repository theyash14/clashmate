//! The game data of `GET /v1/catalog`: checked as a whole, then stored in one
//! transaction, so that a bad download leaves the old one in place.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;

#[derive(Deserialize)]
struct Response {
    version: String,
    items: Vec<Item>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    data_id: i64,
    catalog_id: String,
    #[serde(rename = "type")]
    kind: String,
    name: String,
    village: String,
    asset_path: Option<String>,
    hero_data_id: Option<i64>,
    levels: Vec<Level>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Level {
    level: i64,
    cost: Option<i64>,
    resource: Option<String>,
    #[serde(default)]
    costs: Vec<Cost>,
    duration_seconds: Option<i64>,
    required_hall_level: Option<i64>,
    required_building_level: Option<Requirement>,
    asset_path: Option<String>,
}

#[derive(Deserialize)]
struct Cost {
    resource: String,
    amount: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Requirement {
    catalog_id: String,
    level: i64,
}

fn blank(text: &str) -> bool {
    text.trim().is_empty()
}

fn safe_path(path: &Option<String>) -> bool {
    path.as_deref()
        .is_none_or(|p| !blank(p) && !p.starts_with('/') && !p.contains("://") && p.split('/').all(|part| part != ".."))
}

fn unique<T: std::hash::Hash + Eq>(mut values: impl Iterator<Item = T>) -> bool {
    let mut seen = HashSet::new();
    values.all(|v| seen.insert(v))
}

fn valid_level(level: &Level) -> bool {
    level.level > 0
        && level.cost.is_none_or(|c| c > 0)
        && match (&level.cost, &level.resource) {
            (Some(_), resource) => resource.as_deref().is_some_and(|r| !blank(r)),
            (None, resource) => resource.is_none(),
        }
        && level.costs.iter().all(|c| !blank(&c.resource) && c.amount > 0)
        && unique(level.costs.iter().map(|c| &c.resource))
        && level.duration_seconds.is_none_or(|s| s > 0)
        && level.required_hall_level.is_none_or(|h| h >= 0)
        && level.required_building_level.as_ref().is_none_or(|r| !blank(&r.catalog_id) && r.level > 0)
        && safe_path(&level.asset_path)
}

fn valid(response: &Response) -> bool {
    !blank(&response.version)
        && !response.items.is_empty()
        && response.items.iter().all(|i| {
            i.data_id > 0
                && ![&i.catalog_id, &i.kind, &i.name, &i.village].into_iter().any(|t| blank(t))
                && safe_path(&i.asset_path)
                && i.levels.iter().all(valid_level)
                && unique(i.levels.iter().map(|l| l.level))
        })
        && unique(response.items.iter().map(|i| i.data_id))
        && unique(response.items.iter().map(|i| &i.catalog_id))
}

pub const SCHEMA: &str = "
    CREATE TABLE catalog_metadata (
        id INTEGER PRIMARY KEY CHECK (id = 1), version TEXT NOT NULL, etag TEXT,
        downloaded_ms INTEGER NOT NULL, checked_ms INTEGER NOT NULL
    );
    CREATE TABLE catalog_items (
        data_id INTEGER PRIMARY KEY, catalog_id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, name TEXT NOT NULL,
        village TEXT NOT NULL, asset_path TEXT, hero_data_id INTEGER
    );
    CREATE TABLE catalog_levels (
        data_id INTEGER NOT NULL REFERENCES catalog_items ON DELETE CASCADE, level INTEGER NOT NULL, cost INTEGER,
        resource TEXT, seconds INTEGER, hall INTEGER, need_catalog_id TEXT, need_level INTEGER, asset_path TEXT,
        PRIMARY KEY (data_id, level)
    ) WITHOUT ROWID;
    CREATE TABLE catalog_level_costs (
        data_id INTEGER NOT NULL, level INTEGER NOT NULL, resource TEXT NOT NULL, amount INTEGER NOT NULL,
        ordinal INTEGER NOT NULL, PRIMARY KEY (data_id, level, resource),
        FOREIGN KEY (data_id, level) REFERENCES catalog_levels ON DELETE CASCADE
    ) WITHOUT ROWID;";

/// A checked download.
pub struct Catalog(Response);

pub fn parse(body: &str) -> Result<Catalog, String> {
    let response = serde_json::from_str(body).map_err(|_| "The game data was malformed")?;
    if valid(&response) { Ok(Catalog(response)) } else { Err("The game data failed its checks".into()) }
}

/// The picture of a level that the picture server lacks and the app has itself: `OWN_ART` in `src/data.ts`.
fn own_art(data_id: i64, level: i64) -> Option<&'static str> {
    const BLACKSMITH: i64 = 1000070;
    (data_id == BLACKSMITH && level == 11).then_some("buildings/home-village/blacksmith/level_11.webp")
}

/// Replaces the stored catalogue in one transaction; the number of its items.
pub fn replace(conn: &mut Connection, catalog: &Catalog, etag: Option<&str>, now_ms: i64) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    tx.execute_batch("DELETE FROM catalog_level_costs; DELETE FROM catalog_levels; DELETE FROM catalog_items;")?;
    {
        let mut item = tx.prepare("INSERT INTO catalog_items VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")?;
        let mut level = tx.prepare("INSERT INTO catalog_levels VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")?;
        let mut cost = tx.prepare("INSERT INTO catalog_level_costs VALUES (?1, ?2, ?3, ?4, ?5)")?;
        for i in &catalog.0.items {
            item.execute(params![i.data_id, i.catalog_id, i.kind, i.name, i.village, i.asset_path, i.hero_data_id])?;
            let mut art = None;
            for l in &i.levels {
                // A level whose picture is missing looks like the one before it.
                art = own_art(i.data_id, l.level).or(l.asset_path.as_deref()).or(art);
                let need = l.required_building_level.as_ref();
                level.execute(params![
                    i.data_id,
                    l.level,
                    l.cost,
                    l.resource,
                    l.duration_seconds,
                    l.required_hall_level,
                    need.map(|n| &n.catalog_id),
                    need.map(|n| n.level),
                    art
                ])?;
                for (ordinal, c) in l.costs.iter().enumerate() {
                    cost.execute(params![i.data_id, l.level, c.resource, c.amount, ordinal as i64])?;
                }
            }
        }
    }
    tx.execute(
        "INSERT OR REPLACE INTO catalog_metadata VALUES (1, ?1, ?2, ?3, ?3)",
        params![catalog.0.version, etag, now_ms],
    )?;
    tx.commit()?;
    Ok(catalog.0.items.len())
}

pub struct Status {
    pub version: String,
    pub etag: Option<String>,
    pub checked_ms: i64,
    pub items: i64,
}

pub fn status(conn: &Connection) -> rusqlite::Result<Option<Status>> {
    conn.query_row(
        "SELECT version, etag, checked_ms, (SELECT count(*) FROM catalog_items) FROM catalog_metadata",
        [],
        |r| Ok(Status { version: r.get(0)?, etag: r.get(1)?, checked_ms: r.get(2)?, items: r.get(3)? }),
    )
    .optional()
}

/// A `304`: only the time of the check changes. `false` without a catalogue.
pub fn mark_checked(conn: &Connection, now_ms: i64) -> rusqlite::Result<bool> {
    Ok(conn.execute("UPDATE catalog_metadata SET checked_ms = ?1", [now_ms])? == 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(level: &str) -> String {
        format!(
            r#"{{"version":"v1","items":[{{"dataId":1,"catalogId":"home:building:x","type":"building","name":"X",
              "village":"home","assetPath":"a/b.webp","heroDataId":null,"levels":[{level}],"new":1}}]}}"#
        )
    }

    #[test]
    fn a_catalogue_is_checked_as_a_whole() {
        for good in ["", r#"{"level":1}"#, r#"{"level":1,"cost":5,"resource":"Gold","costs":[{"resource":"Gold","amount":5}]}"#] {
            assert!(parse(&body(good)).is_ok(), "{good}");
        }
        for bad in [
            r#"{"level":0}"#,
            r#"{"level":1,"cost":5}"#,
            r#"{"level":1,"resource":"Gold"}"#,
            r#"{"level":1,"cost":0,"resource":"Gold"}"#,
            r#"{"level":1,"durationSeconds":0}"#,
            r#"{"level":1},{"level":1}"#,
            r#"{"level":1,"assetPath":"../secret"}"#,
            r#"{"level":1,"assetPath":"https://elsewhere/x.webp"}"#,
            r#"{"level":1,"costs":[{"resource":"a","amount":1},{"resource":"a","amount":2}]}"#,
            r#"{"level":1,"requiredBuildingLevel":{"catalogId":"","level":1}}"#,
        ] {
            assert!(parse(&body(bad)).is_err(), "{bad}");
        }
        assert!(parse("{}").is_err());
        assert!(parse(r#"{"version":"v1","items":[]}"#).is_err());
    }
}

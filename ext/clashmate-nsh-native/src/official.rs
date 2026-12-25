//! The official player data of ClashMate's backend: the rules of the Kotlin app's
//! `PlayerRepositoryImpl`. It never holds what the player pasted, and is never logged.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::import::normalize_tag;

/// How long old snapshots stay; the newest one of a profile always does.
const KEPT_MS: i64 = 90 * 24 * 60 * 60 * 1000;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Clan {
    tag: String,
    name: String,
    level: Option<i64>,
    badge_url: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct League {
    id: Option<i64>,
    name: String,
    icon_url: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entity {
    catalog_id: String,
    data_id: Option<i64>,
    name: String,
    #[serde(rename = "type")]
    kind: String,
    village: String,
    level: i64,
    max_level: Option<i64>,
    active: Option<bool>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Response {
    tag: String,
    name: String,
    experience_level: i64,
    town_hall_level: i64,
    town_hall_weapon_level: Option<i64>,
    builder_hall_level: i64,
    trophies: i64,
    best_trophies: i64,
    builder_base_trophies: i64,
    best_builder_base_trophies: Option<i64>,
    war_stars: i64,
    attack_wins: i64,
    defense_wins: i64,
    war_opted_in: Option<bool>,
    clan_capital_contributions: i64,
    clan: Option<Clan>,
    league: Option<League>,
    builder_base_league: Option<League>,
    troops: Vec<Entity>,
    heroes: Vec<Entity>,
    spells: Vec<Entity>,
    pets: Vec<Entity>,
    equipment: Vec<Entity>,
}

/// A checked answer for one player.
pub struct Player {
    response: Response,
    hash: String,
}

/// Checks the whole answer: `None` when a part of it is wrong, or it is about someone else.
pub fn parse(body: &str, tag: &str) -> Option<Player> {
    let mut r: Response = serde_json::from_str(body).ok()?;
    let blank = |t: &str| t.trim().is_empty();
    let numbers = [
        r.experience_level, r.town_hall_level, r.builder_hall_level, r.trophies, r.best_trophies, r.builder_base_trophies,
        r.war_stars, r.attack_wins, r.defense_wins, r.clan_capital_contributions,
    ];
    let lists = [&mut r.troops, &mut r.heroes, &mut r.spells, &mut r.pets, &mut r.equipment];
    let entities = lists.into_iter().all(|list| {
        // The order of a list says nothing, so it must not look like a change.
        list.sort_by(|a, b| a.catalog_id.cmp(&b.catalog_id));
        list.iter().all(|e| ![&e.catalog_id, &e.name, &e.kind, &e.village].into_iter().any(|t| blank(t)) && e.level >= 0)
    });
    let valid = entities
        && normalize_tag(&r.tag)? == tag
        && !blank(&r.name)
        && r.town_hall_level > 0
        && numbers.iter().all(|&n| n >= 0)
        && r.clan.as_ref().is_none_or(|c| !blank(&c.name))
        && [&r.league, &r.builder_base_league].into_iter().flatten().all(|l| !blank(&l.name));
    let stable = serde_json::to_vec(&r).ok()?;
    valid.then(|| Player { response: r, hash: Sha256::digest(stable).iter().map(|b| format!("{b:02x}")).collect() })
}

#[derive(Debug, PartialEq, Eq)]
pub enum Saved {
    /// A new snapshot.
    New,
    /// The same as the newest one, which is now known to be current.
    Same,
    /// The profile was deleted in the meantime: nothing is kept.
    Gone,
}

/// Saves it in one transaction, with the player's name and without the snapshots that are too old.
pub fn save(conn: &mut Connection, tag: &str, player: &Player, now_ms: i64) -> rusqlite::Result<Saved> {
    let r = &player.response;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if tx.execute("UPDATE profiles SET name = ?2 WHERE tag = ?1", [tag, r.name.trim()])? == 0 {
        return Ok(Saved::Gone);
    }
    let newest: Option<(i64, String)> = tx
        .query_row(
            "SELECT id, hash FROM official_snapshots WHERE tag = ?1 ORDER BY fetched_ms DESC, id DESC LIMIT 1",
            [tag],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let saved = match newest {
        Some((id, hash)) if hash == player.hash => {
            tx.execute("UPDATE official_snapshots SET fetched_ms = ?2 WHERE id = ?1", [id, now_ms])?;
            Saved::Same
        }
        _ => {
            insert(&tx, tag, player, now_ms)?;
            Saved::New
        }
    };
    tx.execute(
        "DELETE FROM official_snapshots AS old WHERE fetched_ms < ?1 AND EXISTS (
            SELECT 1 FROM official_snapshots n
            WHERE n.tag = old.tag AND (n.fetched_ms, n.id) > (old.fetched_ms, old.id))",
        [now_ms - KEPT_MS],
    )?;
    tx.commit()?;
    Ok(saved)
}

fn insert(tx: &Connection, tag: &str, player: &Player, now_ms: i64) -> rusqlite::Result<()> {
    let r = &player.response;
    let (clan, league, builder) = (r.clan.as_ref(), r.league.as_ref(), r.builder_base_league.as_ref());
    tx.execute(
        "INSERT INTO official_snapshots
            (tag, fetched_ms, hash, name, experience, town_hall, town_hall_weapon, builder_hall, trophies, best_trophies,
             builder_trophies, best_builder_trophies, war_stars, attack_wins, defense_wins, war_opted_in,
             capital_contributions, clan_tag, clan_name, clan_level, clan_badge, league_id, league_name, league_icon,
             builder_league_id, builder_league_name, builder_league_icon)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23,
             ?24, ?25, ?26, ?27)",
        params![
            tag, now_ms, player.hash, r.name.trim(), r.experience_level, r.town_hall_level, r.town_hall_weapon_level,
            r.builder_hall_level, r.trophies, r.best_trophies, r.builder_base_trophies, r.best_builder_base_trophies,
            r.war_stars, r.attack_wins, r.defense_wins, r.war_opted_in, r.clan_capital_contributions,
            clan.map(|c| &c.tag), clan.map(|c| &c.name), clan.and_then(|c| c.level), clan.and_then(|c| c.badge_url.as_ref()),
            league.and_then(|l| l.id), league.map(|l| &l.name), league.and_then(|l| l.icon_url.as_ref()),
            builder.and_then(|l| l.id), builder.map(|l| &l.name), builder.and_then(|l| l.icon_url.as_ref()),
        ],
    )?;
    let id = tx.last_insert_rowid();
    let mut entity = tx.prepare(
        "INSERT INTO official_entities (snapshot_id, catalog_id, data_id, type, builder, name, level, max_level, active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    )?;
    let mut seen = HashSet::new();
    for e in [&r.troops, &r.heroes, &r.spells, &r.pets, &r.equipment].into_iter().flatten() {
        if seen.insert(&e.catalog_id) {
            let builder = e.village.to_lowercase().contains("builder");
            entity.execute(params![id, e.catalog_id, e.data_id, e.kind, builder, e.name, e.level, e.max_level, e.active])?;
        }
    }
    Ok(())
}

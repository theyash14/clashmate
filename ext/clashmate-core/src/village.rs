//! The newest import joined to the catalogue, and the Upgrades rows it gives:
//! the rules of ClashMate's `ProgressPolicy`, `UpgradeRules` and `UpgradesViewModel`.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::{
    boosts::Boosts,
    potions::{self, Faster, Potion, Saved},
    reminders::uses_builder,
};

mod overview;

use overview::TimerRow;

struct Level {
    level: i64,
    cost: Option<i64>,
    resource: Option<String>,
    seconds: Option<i64>,
    hall: Option<i64>,
    /// The building it needs, and at which level.
    need: Option<(String, i64)>,
    art: Option<String>,
}

/// One imported record in the catalogue, or the copies of a building at one level.
struct Item {
    id: i64,
    data_id: i64,
    catalog_id: String,
    name: String,
    kind: String,
    builder: bool,
    level: i64,
    count: i64,
    art: Option<String>,
    timed: bool,
    /// The hero that equips it, for equipment.
    hero: Option<String>,
    /// The export's level, when the official data has another one, which is `level` then.
    exported: Option<i64>,
}

struct Timer {
    id: i64,
    imported: bool,
    item: Option<i64>,
    /// `None` for one the player named, which `label` is then.
    data_id: Option<i64>,
    label: Option<String>,
    /// The builder it was given.
    slot: Option<i64>,
    kind: String,
    builder: bool,
    from: Option<i64>,
    target: Option<i64>,
    ends_ms: i64,
    reminder: bool,
    /// When it was started in the app; the export has the others.
    created_ms: Option<i64>,
}

impl Timer {
    fn target(&self) -> Option<i64> {
        self.target.or(self.from.map(|l| l + 1))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Unresolved {
    #[serde(rename = "type")]
    kind: String,
    data_id: i64,
    /// Of the Builder Base.
    builder: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub tag: String,
    name: String,
    /// When the game made the export, in Unix seconds.
    exported_at: i64,
    town_hall: Option<i64>,
    builder_hall: Option<i64>,
    hall_art: Option<String>,
    /// The icon of the Home Village league in the newest official data.
    league_icon: Option<String>,
    /// `false` until the game data was downloaded: the rows need it.
    catalog_ready: bool,
    /// Items that are not in the game data.
    unresolved: Vec<Unresolved>,
}

pub struct Village {
    pub info: Info,
    items: Vec<Item>,
    levels: HashMap<i64, Vec<Level>>,
    /// The ores a level of equipment costs, by data ID and level.
    ores: HashMap<(i64, i64), Vec<(String, i64)>>,
    timers: Vec<Timer>,
    /// The Town Hall and the Builder Hall of the official data.
    halls: [Option<i64>; 2],
    /// What the player set, also when the season is over.
    boosts: Boosts,
    /// Those of the newest export, also when they are over.
    potions: Vec<Potion>,
    /// When the Clock Tower can be used again, by the newest export.
    clock_ready_ms: Option<i64>,
    /// The artwork of a resource by its slug.
    resources: HashMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    /// Its timer is over, and the export still has the old level.
    Ready,
    Running,
    Available,
    /// Behind a busy Laboratory or Pet House.
    Queued,
    Locked,
    Helper,
    Max,
}

impl State {
    fn rank(self) -> u8 {
        match self {
            State::Ready | State::Running => 0,
            State::Available => 1,
            State::Queued | State::Locked => 2,
            State::Helper => 3,
            State::Max => 4,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ore {
    name: String,
    amount: i64,
    art: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Equipment {
    hero: Option<String>,
    costs: Vec<Ore>,
}

/// How the player wants a list: its order and the states it shows.
pub struct Arrange {
    sort: Sort,
    upgrading: bool,
    available: bool,
    maxed: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Sort {
    Upgrading,
    Time,
    Cost,
    Name,
}

impl Arrange {
    /// `sort` is "upgrading", "time", "cost" or "name"; `show` has the states with commas between.
    pub fn new(sort: &str, show: &str) -> Arrange {
        let shows = |state| show.split(',').any(|s| s == state);
        Arrange {
            sort: match sort {
                "time" => Sort::Time,
                "cost" => Sort::Cost,
                "name" => Sort::Name,
                _ => Sort::Upgrading,
            },
            upgrading: shows("upgrading"),
            available: shows("available"),
            maxed: shows("maxed"),
        }
    }

    fn shows(&self, row: &Row) -> bool {
        match row.state {
            State::Ready | State::Running => self.upgrading,
            State::Max => self.maxed,
            State::Available | State::Queued | State::Locked | State::Helper => self.available,
        }
    }

    /// Rows without a time or a cost come last in those orders.
    fn sort(&self, rows: &mut [Row], now_ms: i64) {
        let last = |n: Option<i64>| (n.is_none(), n);
        match self.sort {
            Sort::Upgrading => rows.sort_by(|a, b| (a.state.rank(), a.ends_at, &a.order).cmp(&(b.state.rank(), b.ends_at, &b.order))),
            Sort::Time => {
                let time = |r: &Row| last(r.ends_at.map(|at| at - now_ms / 1000).or(r.seconds));
                rows.sort_by(|a, b| (time(a), &a.order).cmp(&(time(b), &b.order)));
            }
            Sort::Cost => {
                // What runs is paid for.
                let cost = |r: &Row| last(r.cost.filter(|_| r.ends_at.is_none()));
                rows.sort_by(|a, b| (cost(a), &a.order).cmp(&(cost(b), &b.order)));
            }
            Sort::Name => rows.sort_by(|a, b| a.order.cmp(&b.order)),
        }
    }
}

/// One tab of the Upgrades screen, or the matches of a search.
#[derive(Serialize)]
pub struct Page {
    rows: Vec<Row>,
    /// The Army tab's Laboratory or Star Laboratory.
    lab: Option<Strip>,
    /// The Army tab's Pet House, when there are pets.
    pets: Option<Strip>,
    /// The Walls tab's walls, whatever the filter shows.
    walls: Option<Walls>,
    /// How far the tab is, whatever the filter shows; the Overview says the same of Defenses and Army.
    progress: Option<Progress>,
}

#[derive(Serialize)]
struct Progress {
    percent: i64,
    /// The levels that are left until the maximum of the hall.
    left: i64,
    /// The time they take together, in whole days.
    days: Option<i64>,
    /// Whose time that is.
    worker: Option<&'static str>,
    costs: Vec<CostLeft>,
}

/// What the levels up to the hall's maximum still cost of one resource, without those that run and are paid.
#[derive(Serialize)]
struct CostLeft {
    /// "Builder gold".
    name: String,
    amount: i64,
    art: Option<String>,
}

/// A queue that holds one upgrade: `null` while it is free.
#[derive(Serialize)]
struct Strip {
    timer: Option<TimerRow>,
}

#[derive(Serialize)]
struct Walls {
    maxed: i64,
    total: i64,
    costs: Vec<CostLeft>,
}

/// The Heroes screen of one village.
#[derive(Serialize)]
pub struct Heroes {
    heroes: Vec<Row>,
    equipment: Vec<Row>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub id: String,
    pub name: String,
    pub level: i64,
    /// The export's level, when `level` comes from the official data and is another one.
    pub exported_level: Option<i64>,
    pub next: Option<i64>,
    pub hall_max: Option<i64>,
    pub art: Option<String>,
    pub cost: Option<i64>,
    /// What it costs, such as "Builder gold".
    pub resource: Option<String>,
    pub resource_art: Option<String>,
    pub seconds: Option<i64>,
    pub state: State,
    /// What keeps it from being upgraded, or that it is done.
    pub reason: Option<String>,
    /// Why it has no timer to start.
    pub note: Option<&'static str>,
    pub can_start: bool,
    pub copies: i64,
    /// A builder does it, not the Laboratory or Pet House.
    pub uses_builder: bool,
    /// Whose time it takes, such as "Builder" or "Lab"; `None` when it takes nobody's.
    pub worker: Option<&'static str>,
    pub ends_at: Option<i64>,
    /// The potions that make it faster.
    pub faster: Vec<Faster>,
    pub saved: Option<Saved>,
    /// Its timer came with the import.
    pub imported: bool,
    /// Its timer's ID, for the reminder.
    pub timer: Option<i64>,
    pub reminder: bool,
    /// What only equipment has.
    pub equipment: Option<Equipment>,
    /// The heading it stands under.
    pub section: &'static str,
    /// The tab of the Upgrades screen it is on, or "heroes" or "equipment".
    tab: &'static str,
    #[serde(skip)]
    order: (String, i64),
    #[serde(skip)]
    item: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathLevel {
    level: i64,
    cost: Option<i64>,
    resource: Option<String>,
    resource_art: Option<String>,
    seconds: Option<i64>,
    lock: Option<String>,
}

/// The slug of a resource: the Builder Base has gold and elixir of its own.
fn resource_key(resource: &str, builder: bool) -> String {
    match slug(resource) {
        key if key == "gem" => "gems".into(),
        key if builder && (key == "gold" || key == "elixir") => format!("builder_{key}"),
        key => key,
    }
}

/// "Builder gold" of `builder_gold`.
fn resource_name(key: &str) -> String {
    let words = key.replace('_', " ");
    let mut letters = words.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

/// What a timer started in the app is saved with.
pub struct NewTimer {
    pub data_id: i64,
    pub kind: String,
    pub builder: bool,
    pub from: i64,
    pub target: i64,
    pub ends_ms: i64,
}

impl Row {
    fn can_time(&self) -> bool {
        matches!(self.state, State::Available | State::Queued) && self.seconds.is_some_and(|s| s > 0)
    }
}

const PATH_LEVELS: usize = 5;
const HEROES: &str = "heroes";
const EQUIPMENT: &str = "equipment";

const ARMY: [&str; 18] = [
    "army_camp", "barracks", "dark_barracks", "spell_factory", "dark_spell_factory", "workshop", "laboratory",
    "pet_house", "blacksmith", "hero_hall", "clan_castle", "builder_barracks", "star_laboratory", "reinforcement_camp",
    "battle_machine_altar", "battle_copter_altar", "healing_hut", "squad_barracks",
];
const RESOURCES: [&str; 18] = [
    "town_hall", "gold_mine", "elixir_collector", "dark_elixir_drill", "gold_storage", "elixir_storage",
    "dark_elixir_storage", "builder_s_hut", "helper_hut", "b_o_b_s_hut", "crafting_station", "sour_elixir_cauldron",
    "builder_hall", "gem_mine", "clock_tower", "o_t_t_o_s_outpost", "b_o_t_o_s_shack", "b_o_b_control",
];

fn slug(text: &str) -> String {
    let mut out = String::new();
    for c in text.trim().to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    out.trim_matches('_').to_owned()
}

/// When a timer ends in Unix seconds, never before it does.
fn ends_at(timer: &Timer) -> i64 {
    seconds(timer.ends_ms)
}

/// Unix milliseconds in whole seconds, never before them.
fn seconds(ms: i64) -> i64 {
    (ms + 999).div_euclid(1000)
}

pub fn is_builder(village: &str) -> bool {
    village.to_lowercase().contains("builder")
}

/// The tab of an item, or its part of the Heroes screen; `None` for what is not upgraded.
fn tab(item: &Item) -> Option<&'static str> {
    tab_of(&item.kind, &item.catalog_id)
}

/// Whether the levels of an item are progress in the history: all that is upgraded but walls, whose number would hide the rest.
pub fn is_progress(kind: &str, catalog_id: &str) -> bool {
    tab_of(kind, catalog_id).is_some_and(|tab| tab != "walls")
}

fn tab_of(kind: &str, catalog_id: &str) -> Option<&'static str> {
    Some(match kind {
        "building" => match slug(catalog_id.rsplit(':').next().unwrap_or_default()).as_str() {
            "wall" => "walls",
            s if ARMY.contains(&s) => "army",
            s if RESOURCES.contains(&s) => "resources",
            // Unlisted buildings, new ones too, are almost always defenses.
            _ => "defenses",
        },
        "helper" => "resources",
        "troop" | "spell" | "siege" | "siege_machine" | "pet" => "army",
        // They defend the village, one at a time.
        "guardian" => "defenses",
        "trap" => "traps",
        "hero" => HEROES,
        "equipment" => EQUIPMENT,
        _ => return None,
    })
}

/// The part of its tab an item stands in.
fn section(item: &Item, tab: &'static str, levels: &[Level]) -> &'static str {
    match (tab, item.kind.as_str()) {
        ("resources", "helper") => "helpers",
        ("defenses", "guardian") => "guardians",
        ("army", "pet") => "pets",
        ("army", "building") => "armyBuildings",
        ("army", "spell") => "spells",
        ("army", "siege" | "siege_machine") => "sieges",
        // The troops of the Dark Barracks are the ones that cost dark elixir.
        ("army", _) if levels.iter().any(|l| l.resource.as_deref().is_some_and(|r| slug(r) == "dark_elixir")) => "darkTroops",
        ("army", _) => "troops",
        _ => tab,
    }
}

/// The order of the parts of a tab.
const SECTIONS: [&str; 9] = ["guardians", "troops", "darkTroops", "spells", "sieges", "pets", "armyBuildings", "resources", "helpers"];

/// The queues that hold one upgrade at a time.
#[derive(PartialEq, Eq, Hash, Clone, Copy)]
pub enum Queue {
    Laboratory,
    StarLaboratory,
    PetHouse,
}

pub fn queue(kind: &str, builder: bool) -> Option<Queue> {
    match kind {
        "troop" | "spell" | "siege" | "siege_machine" | "laboratory" if builder => Some(Queue::StarLaboratory),
        "troop" | "spell" | "siege" | "siege_machine" | "laboratory" => Some(Queue::Laboratory),
        "pet" => Some(Queue::PetHouse),
        _ => None,
    }
}

/// Who is busy with an upgrade.
fn worker(kind: &str, builder: bool) -> Option<&'static str> {
    match queue(kind, builder) {
        Some(Queue::Laboratory) => Some("Lab"),
        Some(Queue::StarLaboratory) => Some("Star Lab"),
        Some(Queue::PetHouse) => Some("Pet House"),
        None => uses_builder(kind).then_some("Builder"),
    }
}

/// The newest official data of a profile.
struct Snapshot {
    id: i64,
    halls: [Option<i64>; 2],
}

impl Snapshot {
    /// `None` when the export is newer: until the next refresh its levels are the better ones.
    fn newest(conn: &Connection, tag: &str, exported_at: i64) -> rusqlite::Result<Option<Snapshot>> {
        let hall = |level: i64| (level > 0).then_some(level);
        conn.query_row(
            "SELECT id, town_hall, builder_hall FROM (
                SELECT * FROM official_snapshots WHERE tag = ?1 ORDER BY fetched_ms DESC, id DESC LIMIT 1)
             WHERE fetched_ms / 1000 >= ?2",
            params![tag, exported_at],
            |r| Ok(Snapshot { id: r.get(0)?, halls: [hall(r.get(1)?), hall(r.get(2)?)] }),
        )
        .optional()
    }

    /// Heroes, troops, spells, pets and equipment get their official level, and those that are
    /// newer than the export are added.
    fn apply(&self, conn: &Connection, items: &mut Vec<Item>, levels: &HashMap<i64, Vec<Level>>) -> rusqlite::Result<()> {
        let mut query = conn.prepare(
            "SELECT c.data_id, c.catalog_id, c.name, lower(c.type), c.village, c.asset_path, o.level,
                    (SELECT h.name FROM catalog_items h WHERE h.data_id = c.hero_data_id)
             FROM official_entities o JOIN catalog_items c USING (catalog_id)
             WHERE o.snapshot_id = ?1 AND lower(c.type) IN ('hero', 'troop', 'spell', 'pet', 'equipment')
             ORDER BY c.data_id",
        )?;
        let mut rows = query.query([self.id])?;
        while let Some(r) = rows.next()? {
            let (data_id, level): (i64, i64) = (r.get(0)?, r.get(6)?);
            let art = levels.get(&data_id).and_then(|l| l.iter().find(|l| l.level == level)).and_then(|l| l.art.clone());
            let art = art.or(r.get(5)?);
            let mut known = false;
            for item in items.iter_mut().filter(|i| i.data_id == data_id) {
                known = true;
                // Levels never go down: the API gives 1 for some Builder Base troops that start higher.
                if item.level < level {
                    item.exported = Some(item.level);
                    item.level = level;
                    item.art = art.clone();
                }
            }
            let (name, kind): (String, String) = (r.get(2)?, r.get(3)?);
            // A super troop is a boost of its troop: it has no upgrade of its own.
            if known || level == 0 || (kind == "troop" && name.starts_with("Super ")) {
                continue;
            }
            items.push(Item {
                // No record of the import has it.
                id: -data_id,
                data_id,
                catalog_id: r.get(1)?,
                name,
                kind,
                builder: is_builder(&r.get::<_, String>(4)?),
                level,
                count: 1,
                art,
                timed: false,
                hero: r.get(7)?,
                exported: None,
            });
        }
        Ok(())
    }
}

impl Village {
    pub fn load(conn: &Connection) -> rusqlite::Result<Option<Village>> {
        // The profile imported last, and its newest export.
        let newest = conn
            .query_row(
                "SELECT i.id, p.tag, p.name, i.payload_ms, i.town_hall, i.builder_hall,
                        EXISTS (SELECT 1 FROM catalog_items),
                        (SELECT asset_path FROM catalog_levels WHERE data_id = ?1 AND level = i.town_hall),
                        (SELECT league_icon FROM official_snapshots WHERE tag = p.tag ORDER BY fetched_ms DESC, id DESC LIMIT 1)
                 FROM imports i JOIN profiles p USING (tag)
                 WHERE tag = (SELECT tag FROM profiles ORDER BY selected_ms DESC, rowid DESC LIMIT 1)
                 ORDER BY i.payload_ms DESC, i.id DESC LIMIT 1",
                [crate::import::TOWN_HALL],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        Info {
                            tag: r.get(1)?,
                            name: r.get(2)?,
                            exported_at: r.get::<_, i64>(3)? / 1000,
                            town_hall: r.get(4)?,
                            builder_hall: r.get(5)?,
                            catalog_ready: r.get(6)?,
                            hall_art: r.get(7)?,
                            league_icon: r.get(8)?,
                            unresolved: Vec::new(),
                        },
                    ))
                },
            )
            .optional()?;
        let Some((import, mut info)) = newest else { return Ok(None) };
        let official = Snapshot::newest(conn, &info.tag, info.exported_at)?;
        let snapshot = official.as_ref().map(|s| s.id);

        let mut levels: HashMap<i64, Vec<Level>> = HashMap::new();
        let mut query = conn.prepare(
            "SELECT l.data_id, l.level, coalesce(c.amount, l.cost), coalesce(c.resource, l.resource), l.seconds, l.hall,
                    l.need_catalog_id, l.need_level, l.asset_path
             FROM catalog_levels l
             LEFT JOIN catalog_level_costs c ON c.data_id = l.data_id AND c.level = l.level AND c.ordinal = 0
             WHERE l.data_id IN (
                SELECT data_id FROM imported_entities WHERE import_id = ?1
                UNION SELECT i.data_id FROM official_entities o JOIN catalog_items i USING (catalog_id)
                WHERE o.snapshot_id = ?2)
             ORDER BY l.data_id, l.level",
        )?;
        let mut rows = query.query(params![import, snapshot])?;
        while let Some(r) = rows.next()? {
            levels.entry(r.get(0)?).or_default().push(Level {
                level: r.get(1)?,
                cost: r.get(2)?,
                resource: r.get(3)?,
                seconds: r.get(4)?,
                hall: r.get(5)?,
                need: r.get::<_, Option<String>>(6)?.zip(r.get(7)?),
                art: r.get(8)?,
            });
        }

        let mut ores: HashMap<(i64, i64), Vec<(String, i64)>> = HashMap::new();
        let mut query = conn.prepare(
            "SELECT data_id, level, resource, amount FROM catalog_level_costs
             WHERE data_id IN (SELECT data_id FROM catalog_items WHERE lower(type) = 'equipment')
             ORDER BY data_id, level, ordinal",
        )?;
        let mut rows = query.query([])?;
        while let Some(r) = rows.next()? {
            ores.entry((r.get(0)?, r.get(1)?)).or_default().push((r.get(2)?, r.get(3)?));
        }

        let mut query = conn.prepare(
            "SELECT e.id, e.data_id, e.type, e.level, e.count, c.catalog_id, c.name, c.type, c.village, c.asset_path,
                    EXISTS (SELECT 1 FROM timers t WHERE t.entity_id = e.id),
                    (SELECT h.name FROM catalog_items h WHERE h.data_id = c.hero_data_id), e.builder
             FROM imported_entities e LEFT JOIN catalog_items c USING (data_id)
             WHERE e.import_id = ?1 AND e.data_id IS NOT NULL ORDER BY e.id",
        )?;
        let mut items: Vec<Item> = Vec::new();
        let mut merged = HashMap::new();
        let mut unresolved = HashSet::new();
        let mut rows = query.query([import])?;
        while let Some(r) = rows.next()? {
            let data_id: i64 = r.get(1)?;
            let source: String = r.get(2)?;
            let Some(catalog_id) = r.get::<_, Option<String>>(5)? else {
                // No page shows obstacles, so one that is missing makes no difference.
                if source != "obstacle" && unresolved.insert((source.clone(), data_id)) {
                    info.unresolved.push(Unresolved { kind: source, data_id, builder: r.get(12)? });
                }
                continue;
            };
            // To the game data a siege machine is a troop; only the export tells them apart.
            let kind = if source == "siege_machine" { source.clone() } else { r.get::<_, String>(7)?.to_lowercase() };
            let building = source == "building" && kind == "building";
            let known = levels.get(&data_id);
            let Some(level) = r.get::<_, Option<i64>>(3)? else { continue };
            // A building without levels cannot be upgraded.
            if building && known.is_none() {
                continue;
            }
            let item = Item {
                id: r.get(0)?,
                data_id,
                catalog_id,
                name: r.get(6)?,
                kind,
                builder: is_builder(&r.get::<_, String>(8)?),
                level,
                count: r.get::<_, i64>(4)?.max(1),
                art: known
                    .and_then(|l| l.iter().find(|l| l.level == level))
                    .and_then(|l| l.art.clone())
                    .or(r.get(9)?),
                timed: r.get(10)?,
                hero: r.get(11)?,
                exported: None,
            };
            // Copies of a building at one level are one item, apart from those being upgraded.
            if building && !item.timed {
                if let Some(&at) = merged.get(&(data_id, level)) {
                    let same: &mut Item = &mut items[at];
                    same.count += item.count;
                    continue;
                }
                merged.insert((data_id, level), items.len());
            }
            items.push(item);
        }
        info.unresolved.sort_by(|a, b| (&a.kind, a.data_id).cmp(&(&b.kind, b.data_id)));

        if let Some(snapshot) = &official {
            snapshot.apply(conn, &mut items, &levels)?;
        }

        let mut timers: Vec<Timer> = conn
            .prepare(
                "SELECT id, import_id IS NOT NULL, entity_id, data_id, kind, builder, from_level, target_level, ends_ms,
                        reminder, label, builder_slot, created_ms
                 FROM timers
                 WHERE ends_ms IS NOT NULL AND (import_id = ?1 OR (import_id IS NULL AND tag = ?2))
                 ORDER BY ends_ms, id",
            )?
            .query_map(params![import, info.tag], |r| {
                Ok(Timer {
                    id: r.get(0)?,
                    imported: r.get(1)?,
                    item: r.get(2)?,
                    data_id: r.get(3)?,
                    kind: r.get(4)?,
                    builder: r.get(5)?,
                    from: r.get(6)?,
                    target: r.get(7)?,
                    ends_ms: r.get(8)?,
                    reminder: r.get(9)?,
                    label: r.get(10)?,
                    slot: r.get(11)?,
                    created_ms: r.get(12)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        // Finished early in the game, with a book or gems: the official level is there already.
        let now = crate::db::now_ms();
        let there = |t: &Timer| {
            let item = items.iter().find(|i| i.exported.is_some() && Some(i.data_id) == t.data_id);
            item.zip(t.target()).is_some_and(|(item, target)| item.level >= target)
        };
        // An export that is newer than the end of a timer started here has what became of it; the history still uses the timer.
        let exported_ms = info.exported_at * 1000;
        timers.retain(|t| (t.imported || t.ends_ms > exported_ms) && (t.ends_ms <= now || !there(t)));

        let resources = conn
            .prepare("SELECT catalog_id, asset_path FROM catalog_items WHERE type = 'resource' AND asset_path IS NOT NULL")?
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get(1)?)))?
            .filter_map(|row| row.map(|(id, art)| id.split(':').nth(2).map(|s| (slug(s), art))).transpose())
            .collect::<rusqlite::Result<_>>()?;

        let halls = official.map_or([None; 2], |s| s.halls);
        let boosts = Boosts::of(conn, &info.tag)?.unwrap_or_default();
        let (potions, clock_ready_ms): (Option<String>, _) =
            conn.query_row("SELECT potions, clock_ready_ms FROM imports WHERE id = ?1", [import], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let potions = potions.and_then(|json| serde_json::from_str(&json).ok()).unwrap_or_default();
        Ok(Some(Village { info, items, levels, ores, timers, halls, boosts, potions, clock_ready_ms, resources }))
    }

    /// How long the upgrade of a timer takes in all.
    fn whole(&self, timer: &Timer, item: &Item, seconds: i64) -> i64 {
        let (since, potions) = self.potions(timer);
        // When it would be over at the normal speed.
        let ends_ms = timer.ends_ms + potions::saved_ms(potions, since, timer.ends_ms);
        self.boosts.whole(seconds, &item.kind, item.builder, since, ends_ms)
    }

    /// Since when a timer counts, and the potions that made it faster from then on. One started before the newest export
    /// knew nothing of that one's potions.
    fn potions<'a>(&'a self, timer: &'a Timer) -> (i64, impl Iterator<Item = Potion> + Clone + 'a) {
        let exported = self.info.exported_at * 1000;
        let since = if timer.imported { exported } else { timer.created_ms.unwrap_or(timer.ends_ms) };
        let known: &[Potion] = if since >= exported { &self.potions } else { &[] };
        (since, potions::of(known, &timer.kind, timer.builder, since))
    }

    fn faster(&self, timer: &Timer) -> Vec<Faster> {
        potions::faster(self.potions(timer).1)
    }

    fn saved(&self, timer: &Timer, now_ms: i64) -> Option<Saved> {
        let (since, potions) = self.potions(timer);
        potions::saved(potions, since, timer.ends_ms, now_ms)
    }

    fn levels(&self, item: &Item) -> &[Level] {
        self.levels.get(&item.data_id).map_or(&[], Vec::as_slice)
    }

    /// The level of the village's hall, from the hall's own record.
    fn hall(&self, builder: bool) -> Option<i64> {
        let name = if builder { "Builder Hall" } else { "Town Hall" };
        self.items.iter().rev().find(|i| i.builder == builder && i.name == name).map(|i| i.level)
    }

    /// The highest level the hall allows, never below the current one; without a hall, the highest there is.
    fn hall_max(&self, item: &Item, hall: Option<i64>) -> Option<i64> {
        let levels = self.levels(item);
        let highest = levels.last()?.level;
        let Some(hall) = hall else { return Some(highest) };
        let reachable = levels.iter().filter(|l| l.hall.is_none_or(|h| h <= hall)).map(|l| l.level).max();
        Some(reachable.unwrap_or(item.level).max(item.level))
    }

    fn resource_art(&self, resource: &str, builder: bool) -> Option<String> {
        self.resources.get(&resource_key(resource, builder)).cloned()
    }

    /// A level the hall allows and a facility does not yet, or the first level of something behind the hall.
    fn lock(&self, item: &Item, level: &Level, hall: Option<i64>) -> Option<String> {
        if let (true, Some(needed), Some(hall)) = (item.level <= 0, level.hall, hall)
            && hall < needed
        {
            return Some(format!("Needs {} Hall {needed}", if item.builder { "Builder" } else { "Town" }));
        }
        let (id, needed) = level.need.as_ref()?;
        let facility = self.items.iter().filter(|i| i.kind == "building" && i.catalog_id == *id).max_by_key(|i| i.level);
        if facility.is_some_and(|f| f.level >= *needed) {
            return None;
        }
        let name = facility.map_or_else(
            || {
                let words = id.rsplit(':').next().unwrap_or_default().split('_');
                words.map(|w| w[..1].to_uppercase() + &w[1..]).collect::<Vec<_>>().join(" ")
            },
            |f| f.name.clone(),
        );
        Some(format!("Needs {name} level {needed}"))
    }

    /// The timers of each item: imported ones at their own record, others at one copy of the level they were started from.
    /// The running ones come first, then those that are over while the item still has the old level, the last to end first.
    fn placed(&self, now_ms: i64) -> HashMap<usize, Vec<&Timer>> {
        let mut taken: HashMap<usize, Vec<&Timer>> = HashMap::new();
        let live = || self.timers.iter().filter(|t| t.ends_ms > now_ms);
        let over = || self.timers.iter().rev().filter(|t| t.ends_ms <= now_ms);
        let running = live().filter(|t| t.imported).chain(live().filter(|t| !t.imported));
        for timer in running.chain(over().filter(|t| t.imported)).chain(over().filter(|t| !t.imported)) {
            let own = timer.item.and_then(|id| self.items.iter().position(|i| i.id == id));
            let at = own.or_else(|| {
                let room = |at: usize| self.items[at].count > taken.get(&at).map_or(0, Vec::len) as i64;
                self.items.iter().enumerate().position(|(at, i)| {
                    Some(i.data_id) == timer.data_id
                        && (timer.imported || (i.builder == timer.builder && Some(i.level) == timer.from))
                        && room(at)
                })
            });
            let Some(at) = at else { continue };
            let here = taken.entry(at).or_default();
            // One that is over is done with once the level is there, or when its copy is being upgraded again.
            let waits = timer.target().is_some_and(|to| to > self.items[at].level) && (here.len() as i64) < self.items[at].count;
            if timer.ends_ms > now_ms || waits {
                here.push(timer);
            }
        }
        taken
    }

    /// Whether what an item is upgraded to lies beyond its last level: a supercharge, whose own levels the game data lacks.
    fn supercharges(&self, item: &Item) -> bool {
        item.kind == "building" && self.levels(item).iter().map(|l| l.level).max().is_some_and(|last| item.level >= last)
    }

    /// The number of each item's first copy, and how many copies there are: highest level first.
    fn numbers(&self) -> Vec<(i64, i64)> {
        let mut order: Vec<usize> = (0..self.items.len()).collect();
        order.sort_by_key(|&at| (-self.items[at].level, self.items[at].id));
        let mut next: HashMap<(i64, bool), i64> = HashMap::new();
        let mut first = vec![1; self.items.len()];
        for at in order {
            let item = &self.items[at];
            let n = next.entry((item.data_id, item.builder)).or_insert(1);
            first[at] = *n;
            *n += item.count;
        }
        self.items.iter().zip(first).map(|(i, n)| (n, next[&(i.data_id, i.builder)] - 1)).collect()
    }

    /// Every row of one village, in no order.
    fn rows(&self, builder: bool, now_ms: i64) -> Vec<Row> {
        let hall = self.hall(builder);
        let placed = self.placed(now_ms);
        let numbers = self.numbers();
        let boosts = self.boosts.now(now_ms);
        let busy: HashSet<Queue> =
            self.timers.iter().filter(|t| t.ends_ms > now_ms).filter_map(|t| queue(&t.kind, t.builder)).collect();
        let mut out = Vec::new();
        for (at, item) in self.items.iter().enumerate().filter(|(_, i)| i.builder == builder) {
            let Some(tab) = tab(item) else { continue };
            let levels = self.levels(item);
            let hall_max = self.hall_max(item, hall);
            let next = levels.iter().find(|l| l.level > item.level);
            let timers = placed.get(&at).map_or(&[][..], Vec::as_slice);
            let (first, copies) = numbers[at];
            let named = |offset: Option<i64>| match offset {
                Some(offset) if copies > 1 => (format!("{} #{}", item.name, first + offset), first + offset),
                _ => (item.name.clone(), 0),
            };
            let row = |id: String, offset: Option<i64>, target: Option<&Level>| {
                let (name, number) = named(offset);
                Row {
                    id,
                    name,
                    level: item.level,
                    exported_level: item.exported,
                    next: target.map(|l| l.level),
                    hall_max,
                    art: item.art.clone(),
                    cost: target.and_then(|l| l.cost).map(|c| boosts.cost(c, &item.kind, builder)),
                    resource: target.and_then(|l| Some(resource_name(&resource_key(l.resource.as_deref()?, builder)))),
                    resource_art: target.and_then(|l| self.resource_art(l.resource.as_deref()?, builder)),
                    // Equipment is upgraded right away.
                    seconds: target.and_then(|l| l.seconds).filter(|_| tab != EQUIPMENT).map(|s| boosts.seconds(s, &item.kind, builder)),
                    state: State::Available,
                    reason: None,
                    note: None,
                    can_start: false,
                    copies: 1,
                    uses_builder: uses_builder(&item.kind),
                    worker: worker(&item.kind, builder),
                    ends_at: None,
                    faster: Vec::new(),
                    saved: None,
                    imported: false,
                    timer: None,
                    reminder: false,
                    equipment: (tab == EQUIPMENT).then(|| Equipment {
                        hero: item.hero.clone(),
                        costs: target.map_or_else(Vec::new, |l| self.ores(item, l)),
                    }),
                    section: section(item, tab, levels),
                    tab,
                    order: (item.name.to_lowercase(), number),
                    item: at,
                }
            };
            for (n, timer) in timers.iter().enumerate() {
                let target = timer.target().unwrap_or(item.level + 1);
                let level = levels.iter().find(|l| l.level == target);
                out.push(Row {
                    seconds: level.and_then(|l| l.seconds).map(|s| self.whole(timer, item, s)),
                    // A level the game data doesn't know is a supercharge.
                    next: level.map(|l| l.level).or((!self.supercharges(item)).then_some(target)),
                    state: if timer.ends_ms > now_ms { State::Running } else { State::Ready },
                    ends_at: Some(ends_at(timer)),
                    faster: self.faster(timer),
                    saved: self.saved(timer, now_ms),
                    imported: timer.imported,
                    timer: Some(timer.id),
                    reminder: timer.reminder,
                    ..row(format!("{}t{}", item.id, timer.id), Some(n as i64), level)
                });
            }
            let rest = item.count - timers.len() as i64;
            if rest <= 0 {
                continue;
            }
            let id = item.id.to_string();
            let offset = (rest == 1).then_some(timers.len() as i64);
            if item.kind == "helper" {
                out.push(Row { state: State::Helper, hall_max: None, ..row(id, None, None) });
                continue;
            }
            if hall_max.map_or(next.is_none(), |max| item.level >= max) {
                let reason = hall.map_or("Max level".into(), |h| {
                    format!("Max for {} Hall {h}", if builder { "Builder" } else { "Town" })
                });
                out.push(Row { state: State::Max, copies: rest, reason: Some(reason), ..row(id, offset, None) });
                continue;
            }
            let lock = next.and_then(|l| self.lock(item, l, hall));
            let state = match &lock {
                Some(_) => State::Locked,
                None if queue(&item.kind, builder).is_some_and(|q| busy.contains(&q)) => State::Queued,
                None => State::Available,
            };
            let note = match state {
                State::Queued => Some("Can start once the current upgrade finishes."),
                State::Available | State::Locked if tab == EQUIPMENT => {
                    Some("Equipment upgrades are instant, so there’s no timer.")
                }
                State::Available if tab == "walls" => Some("Wall upgrades are instant, so there’s no timer."),
                State::Available if rest > 1 => {
                    Some("To time one of these, start it in the game and import again.")
                }
                _ => None,
            };
            out.push(Row {
                state,
                reason: lock,
                note,
                can_start: state == State::Available && note.is_none() && next.is_some_and(|l| l.seconds.is_some()),
                copies: rest,
                ..row(id, offset, next)
            });
        }
        out
    }

    /// The rows of `tab` by their part of it, or the matches of every tab with a `search`; walls
    /// lowest level first in any order.
    pub fn list(&self, builder: bool, tab: &str, search: &str, by: &Arrange, now_ms: i64) -> Page {
        let search = search.trim().to_lowercase();
        let mut rows = self.rows(builder, now_ms);
        rows.retain(|r| match r.tab {
            // They have a screen of their own.
            HEROES | EQUIPMENT => false,
            _ if search.is_empty() => r.tab == tab,
            _ => r.name.to_lowercase().contains(&search),
        });
        let walls = (search.is_empty() && tab == "walls" && !rows.is_empty()).then(|| Walls {
            maxed: rows.iter().filter(|r| r.state == State::Max).map(|r| r.copies).sum(),
            total: rows.iter().map(|r| r.copies).sum(),
            costs: self.costs_left(rows.iter().map(|r| r.item).collect(), builder, now_ms),
        });
        let army = search.is_empty() && tab == "army";
        let pets = army && rows.iter().any(|r| r.section == "pets");
        rows.retain(|r| by.shows(r));
        by.sort(&mut rows, now_ms);
        if walls.is_some() {
            rows.sort_by_key(|r| r.level);
        }
        if search.is_empty() {
            rows.sort_by_key(|r| SECTIONS.iter().position(|s| *s == r.section));
        } else {
            rows.iter_mut().for_each(|r| r.section = "results");
        }
        let strip = |of| Strip { timer: self.busy(of, builder, now_ms) };
        Page {
            rows,
            lab: army.then(|| strip(if builder { Queue::StarLaboratory } else { Queue::Laboratory })),
            pets: pets.then(|| strip(Queue::PetHouse)),
            walls,
            progress: search.is_empty().then(|| self.progress(tab, builder, now_ms)).flatten(),
        }
    }

    /// The heroes and the Home Village's equipment.
    pub fn heroes(&self, builder: bool, by: &Arrange, now_ms: i64) -> Heroes {
        let part = |tab| {
            let rows = self.rows(builder, now_ms).into_iter().filter(|r| r.tab == tab);
            let mut rows: Vec<Row> = rows.filter(|r| by.shows(r)).collect();
            by.sort(&mut rows, now_ms);
            rows
        };
        Heroes { heroes: part(HEROES), equipment: if builder { Vec::new() } else { part(EQUIPMENT) } }
    }

    fn ores(&self, item: &Item, level: &Level) -> Vec<Ore> {
        let ore = |name: &str, amount: i64| {
            Ore { name: resource_name(&slug(name)), amount, art: self.resource_art(name, item.builder) }
        };
        match self.ores.get(&(item.data_id, level.level)) {
            Some(costs) => costs.iter().map(|(name, amount)| ore(name, *amount)).collect(),
            None => level.resource.as_deref().zip(level.cost).map(|(name, amount)| ore(name, amount)).into_iter().collect(),
        }
    }

    fn find(&self, id: &str, now_ms: i64) -> Option<Row> {
        [false, true].into_iter().flat_map(|b| self.rows(b, now_ms)).find(|r| r.id == id)
    }

    /// The next levels of a row, up to the hall's maximum.
    pub fn path(&self, id: &str, now_ms: i64) -> Vec<PathLevel> {
        let Some(row) = self.find(id, now_ms) else { return Vec::new() };
        let item = &self.items[row.item];
        let hall = self.hall(item.builder);
        let boosts = self.boosts.now(now_ms);
        if item.kind == "helper" {
            return Vec::new();
        }
        self.levels(item)
            .iter()
            .filter(|l| l.level > item.level && row.hall_max.is_none_or(|max| l.level <= max))
            .take(PATH_LEVELS)
            .map(|l| PathLevel {
                level: l.level,
                cost: l.cost.map(|c| boosts.cost(c, &item.kind, item.builder)),
                resource: l.resource.as_deref().map(|r| resource_name(&resource_key(r, item.builder))),
                resource_art: l.resource.as_deref().and_then(|r| self.resource_art(r, item.builder)),
                seconds: l.seconds.map(|s| boosts.seconds(s, &item.kind, item.builder)),
                lock: self.lock(item, l, hall),
            })
            .collect()
    }

    /// The upgrades a timer can be started for by hand, by name: also those behind a busy
    /// Laboratory and copies that share a row, as the game may be ahead of the last import.
    pub fn choices(&self, builder: bool, now_ms: i64) -> Vec<Row> {
        let mut rows: Vec<Row> = self.rows(builder, now_ms).into_iter().filter(Row::can_time).collect();
        rows.sort_by(|a, b| (&a.order, a.level).cmp(&(&b.order, b.level)));
        rows
    }

    /// When an upgrade is over that starts now with these seconds `left`, as the game shows them, in Unix seconds.
    pub fn finishes(&self, id: &str, left: i64, now_ms: i64) -> Option<i64> {
        self.start(id, left, now_ms).map(|t| seconds(t.ends_ms))
    }

    /// The timer to save when the row's upgrade runs with the seconds that are `left` of it, as the game shows them;
    /// `None` when it cannot.
    pub fn start(&self, id: &str, left: i64, now_ms: i64) -> Option<NewTimer> {
        let row = self.find(id, now_ms).filter(Row::can_time)?;
        let item = &self.items[row.item];
        Some(NewTimer {
            data_id: item.data_id,
            kind: item.kind.clone(),
            builder: item.builder,
            from: item.level,
            target: row.next?,
            ends_ms: potions::finish(&self.potions, &item.kind, item.builder, now_ms, left * 1000)?,
        })
    }
}

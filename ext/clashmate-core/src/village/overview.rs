//! The Overview screen of one village: the rules of ClashMate's `OverviewViewModel` and
//! `BuilderOccupancy`. Official stats come from the newest snapshot.

use std::collections::{BTreeSet, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::{CostLeft, Progress, Queue, Row, State, Timer, Village, ends_at, queue, resource_key, resource_name, seconds, tab, worker};
use crate::{
    potions::{self, Faster, Saved, Shown},
    reminders::uses_builder,
};

const DAY: i64 = 86_400;
/// How many upgrades the Overview names for a category, and the widget at most.
const NEXT: usize = 3;

/// Each Builder's Hut is a builder. One more is B.O.B, who comes to a hut of his own once B.O.B Control in the Builder
/// Base has its last level.
const BUILDERS_HUT: i64 = 1_000_015;
const CLOCK_TOWER: i64 = 1_000_039;
const BOBS_HUT: i64 = 1_000_064;
const BOB_CONTROL: i64 = 1_000_065;
const BOB_CONTROL_DONE: i64 = 5;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    hall: Option<i64>,
    builders: Builders,
    timers: Vec<TimerRow>,
    /// The potions that run.
    potions: Vec<Shown>,
    /// In the Builder Base, when the export says so.
    clock_tower: Option<ClockTower>,
    /// Of all categories together; `None` without any.
    percent: Option<i64>,
    categories: Vec<Category>,
    stats: Option<Stats>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClockTower {
    /// Unix seconds.
    ready_at: i64,
    art: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Builders {
    busy: i64,
    /// Of the import, or what the player said when that lists none; always `None` in the Builder Base, whose number is
    /// not known.
    total: Option<i64>,
    /// The import lists no builders, so the player can say how many there are.
    ask: bool,
    /// When the first of them is free, in Unix seconds.
    next_free: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerRow {
    id: i64,
    name: String,
    /// The name after what does the upgrade: "Lab · Electro Dragon".
    title: String,
    from: Option<i64>,
    to: Option<i64>,
    ends_at: i64,
    /// How long the whole upgrade takes, when the game data has its level.
    seconds: Option<i64>,
    /// The potions that make it faster.
    faster: Vec<Faster>,
    saved: Option<Saved>,
    hall_max: Option<i64>,
    art: Option<String>,
    /// It came with the import, which alone changes or removes it.
    imported: bool,
    reminder: bool,
}

/// What the home screen widget draws, also while the app is closed: so it says what holds when, not only now.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetPlan {
    builders: WidgetBuilders,
    /// Of both villages, in the order they end, so that the finished ones are always first.
    timers: Vec<WidgetTimer>,
    /// What a builder of the Home Village could start, the shortest first. For the rows no timer needs, while one is free.
    next: Vec<WidgetUpgrade>,
}

/// The Home Village's.
#[derive(Serialize)]
struct WidgetBuilders {
    total: Option<i64>,
    /// Soonest first; after the last one no builder is busy.
    busy: Vec<BusyUntil>,
}

#[derive(Serialize)]
struct BusyUntil {
    /// Unix seconds.
    until: i64,
    count: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WidgetTimer {
    id: i64,
    title: String,
    from: Option<i64>,
    to: Option<i64>,
    ends_at: i64,
    art: Option<String>,
}

#[derive(Serialize)]
struct WidgetUpgrade {
    title: String,
    from: i64,
    to: Option<i64>,
    seconds: Option<i64>,
    art: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Category {
    id: &'static str,
    /// Levels, against the most the hall allows.
    current: i64,
    maximum: i64,
    percent: i64,
    running: usize,
    /// The builder time of the levels left, in days; defenses only.
    days_left: Option<i64>,
    /// What the levels left still cost.
    costs: Vec<CostLeft>,
    /// The upgrades that take the shortest, each item once.
    next: Vec<Row>,
    /// Without any of them, what the others need first: "Needs Laboratory level 13".
    locks: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    /// Unix seconds.
    updated_at: i64,
    trophies: i64,
    league: Option<String>,
    /// The troop the league is named after, or the Builder Hall, as a path of the game's pictures.
    picture: Option<String>,
    /// The icon the official data gives the league, for one without such a troop.
    league_icon: Option<String>,
    best_trophies: Option<i64>,
    /// The Home Village's only.
    clan: Option<String>,
    /// The URL of the clan's badge.
    clan_badge: Option<String>,
    war_stars: Option<i64>,
    capital_gold: Option<i64>,
    war_opted_in: Option<bool>,
}

/// The levels of some items together.
#[derive(Default)]
struct Total {
    items: HashSet<usize>,
    current: i64,
    maximum: i64,
    /// What the levels up to the maximum take.
    seconds: i64,
}

/// Whole days, rounded up.
fn days(seconds: i64) -> Option<i64> {
    (seconds > 0).then(|| (seconds + DAY - 1) / DAY)
}

impl Village {
    pub fn overview(&self, conn: &Connection, builder: bool, now_ms: i64) -> rusqlite::Result<Overview> {
        // The official one is the newer of the two, unless a later export says otherwise.
        let official = self.halls[usize::from(builder)];
        let hall = official.or(self.hall(builder));
        let upgrades = self.upgrades(builder, now_ms);
        let ids = ["defenses", "army", "heroes"];
        let categories: Vec<_> = ids.into_iter().filter_map(|id| self.category(id, builder, hall, &upgrades, now_ms)).collect();
        let (current, maximum) = categories.iter().fold((0, 0), |(c, m), of| (c + of.current, m + of.maximum));
        Ok(Overview {
            hall: official.or(if builder { self.info.builder_hall } else { self.info.town_hall }).or(hall),
            builders: self.builders(conn, builder, now_ms)?,
            timers: self.timer_rows(builder, now_ms),
            potions: potions::shown(&self.potions, builder, now_ms),
            clock_tower: self.clock_ready_ms.filter(|_| builder).map(|ms| ClockTower {
                ready_at: seconds(ms),
                art: self.items.iter().find(|i| i.data_id == CLOCK_TOWER).and_then(|i| i.art.clone()),
            }),
            percent: (maximum > 0).then(|| current * 100 / maximum),
            categories,
            stats: self.stats(conn, builder)?,
        })
    }

    pub fn widget(&self, conn: &Connection, now_ms: i64) -> rusqlite::Result<WidgetPlan> {
        let total = self.total_builders(conn, false)?;
        let mut ends: Vec<i64> = self.building(false, now_ms).map(|t| t.ends_ms).collect();
        ends.sort_unstable();
        ends.dedup();
        // The number that is busy changes only when one of them ends.
        let starts = std::iter::once(now_ms).chain(ends.iter().copied());
        let busy = starts.zip(&ends).map(|(from, &end)| BusyUntil { until: seconds(end), count: self.busy_builders(false, total, from) });
        let builders = WidgetBuilders { total, busy: busy.collect() };
        let mut timers: Vec<_> = [false, true].into_iter().flat_map(|builder| self.timer_rows(builder, now_ms)).collect();
        timers.sort_by_key(|t| (t.ends_at, t.id));
        let timers = timers.into_iter().map(|t| WidgetTimer {
            id: t.id,
            title: t.title,
            from: t.from,
            to: t.to,
            ends_at: t.ends_at,
            art: t.art,
        });
        let timers: Vec<_> = timers.collect();
        let upgrades = self.upgrades(false, now_ms);
        let next = self.shortest(upgrades.iter().filter(|r| r.uses_builder)).map(|r| WidgetUpgrade {
            title: self.items[r.item].name.clone(),
            from: r.level,
            to: r.next,
            seconds: r.seconds,
            art: r.art.clone(),
        });
        Ok(WidgetPlan { builders, next: next.collect(), timers })
    }

    /// The upgrades that could start now or after the one before them, the shortest first.
    fn upgrades(&self, builder: bool, now_ms: i64) -> Vec<Row> {
        let mut rows: Vec<_> = self.rows(builder, now_ms).into_iter().filter(Row::can_time).collect();
        rows.sort_by(|a, b| (a.seconds, &a.order).cmp(&(b.seconds, &b.order)));
        rows
    }

    /// The first few of them, each item once.
    fn shortest<'a>(&self, upgrades: impl Iterator<Item = &'a Row>) -> impl Iterator<Item = &'a Row> {
        let mut named = HashSet::new();
        upgrades.filter(move |r| named.insert(self.items[r.item].data_id)).take(NEXT)
    }

    /// What keeps these items from their next level, what holds up the most first.
    fn locks(&self, items: &HashSet<usize>, builder: bool, now_ms: i64) -> Vec<String> {
        let mut found: Vec<(String, usize)> = Vec::new();
        for row in self.rows(builder, now_ms).into_iter().filter(|r| r.state == State::Locked && items.contains(&r.item)) {
            let Some(reason) = row.reason else { continue };
            match found.iter_mut().find(|(known, _)| *known == reason) {
                Some((_, count)) => *count += 1,
                None => found.push((reason, 1)),
            }
        }
        found.sort_by_key(|(_, count)| std::cmp::Reverse(*count));
        found.into_iter().map(|(reason, _)| reason).take(NEXT).collect()
    }

    /// The upgrades a village's builders are at.
    fn building(&self, builder: bool, now_ms: i64) -> impl Iterator<Item = &Timer> {
        self.timers.iter().filter(move |t| t.builder == builder && t.ends_ms > now_ms && uses_builder(&t.kind))
    }

    /// A timer pinned to a builder takes that one, the others the lowest that are left.
    fn busy_builders(&self, builder: bool, total: Option<i64>, now_ms: i64) -> i64 {
        let running = || self.building(builder, now_ms);
        match total {
            Some(total) => {
                let pinned: HashSet<i64> = running().filter_map(|t| t.slot).filter(|s| (1..=total).contains(s)).collect();
                (pinned.len() + running().filter(|t| t.slot.is_none()).count()).min(total as usize) as i64
            }
            None => running().count() as i64,
        }
    }

    /// Those of the import, or else what the player said; never known in the Builder Base.
    fn total_builders(&self, conn: &Connection, builder: bool) -> rusqlite::Result<Option<i64>> {
        if builder {
            return Ok(None);
        }
        match self.listed_builders(conn)? {
            Some(listed) => Ok(Some(listed)),
            None => conn.query_row("SELECT builders FROM profiles WHERE tag = ?1", [&self.info.tag], |r| r.get(0)),
        }
    }

    fn builders(&self, conn: &Connection, builder: bool, now_ms: i64) -> rusqlite::Result<Builders> {
        let total = self.total_builders(conn, builder)?;
        Ok(Builders {
            busy: self.busy_builders(builder, total, now_ms),
            total,
            ask: !builder && self.listed_builders(conn)?.is_none(),
            next_free: self.building(builder, now_ms).map(ends_at).min(),
        })
    }

    /// The Home Village's builders in the newest import; `None` when it lists no hut.
    fn listed_builders(&self, conn: &Connection) -> rusqlite::Result<Option<i64>> {
        let (huts, bob): (i64, bool) = conn.query_row(
            "SELECT coalesce(sum(CASE WHEN data_id = ?2 THEN max(count, 1) END), 0),
                    coalesce(max(data_id = ?3 OR (data_id = ?4 AND level >= ?5)), 0)
             FROM imported_entities
             WHERE import_id = (SELECT id FROM imports WHERE tag = ?1 ORDER BY payload_ms DESC, id DESC LIMIT 1)",
            params![self.info.tag, BUILDERS_HUT, BOBS_HUT, BOB_CONTROL, BOB_CONTROL_DONE],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok((huts > 0).then_some(huts + i64::from(bob)))
    }

    /// The finished timers, then the running ones, soonest first.
    fn timer_rows(&self, builder: bool, now_ms: i64) -> Vec<TimerRow> {
        let mut timers: Vec<_> = self.timers.iter().filter(|t| t.builder == builder).collect();
        timers.sort_by_key(|t| (t.ends_ms > now_ms, t.ends_ms, t.id));
        self.shown_timers(timers, builder, now_ms)
    }

    /// The upgrade that keeps a queue busy, the first to finish.
    pub(super) fn busy(&self, of: Queue, builder: bool, now_ms: i64) -> Option<TimerRow> {
        let live = self.timers.iter().filter(|t| t.ends_ms > now_ms && queue(&t.kind, t.builder) == Some(of));
        let first = live.filter(|t| t.builder == builder).min_by_key(|t| t.ends_ms)?;
        self.shown_timers(vec![first], builder, now_ms).pop()
    }

    fn shown_timers(&self, timers: Vec<&super::Timer>, builder: bool, now_ms: i64) -> Vec<TimerRow> {
        let placed = self.placed(now_ms);
        let numbers = self.numbers();
        timers
            .into_iter()
            .map(|t| {
                // The copy it is for; one that is done with only knows its own record, or its kind of item.
                let copy = placed
                    .iter()
                    .find_map(|(&at, list)| list.iter().position(|r| r.id == t.id).map(|n| (at, n as i64)))
                    .or_else(|| Some((self.items.iter().position(|i| Some(i.id) == t.item)?, 0)))
                    .or_else(|| Some((self.items.iter().position(|i| Some(i.data_id) == t.data_id)?, 0)));
                let item = copy.map(|(at, _)| &self.items[at]);
                let name = item.map(|i| i.name.clone()).or_else(|| t.label.clone()).unwrap_or_else(|| "Upgrade".into());
                let name = match copy.map(|(at, n)| (numbers[at], n)) {
                    Some(((first, copies), n)) if copies > 1 => format!("{name} #{}", first + n),
                    _ => name,
                };
                let supercharge = t.imported && item.is_some_and(|i| self.supercharges(i));
                let name = if supercharge { format!("{name} supercharge") } else { name };
                let from = t.from.or(item.map(|i| i.level)).filter(|_| !supercharge);
                let to = t.target.or(from.map(|l| l + 1));
                TimerRow {
                    id: t.id,
                    title: match queue(&t.kind, t.builder) {
                        Some(Queue::Laboratory) => format!("Lab · {name}"),
                        Some(Queue::StarLaboratory) => format!("Star Lab · {name}"),
                        _ => name.clone(),
                    },
                    name,
                    from,
                    to,
                    ends_at: ends_at(t),
                    seconds: item.and_then(|i| Some(self.whole(t, i, self.levels(i).iter().find(|l| Some(l.level) == to)?.seconds?))),
                    faster: self.faster(t),
                    saved: self.saved(t, now_ms),
                    hall_max: item.and_then(|i| self.hall_max(i, self.hall(builder))),
                    imported: t.imported,
                    reminder: t.reminder,
                    art: item.and_then(|i| i.art.clone()),
                }
            })
            .collect()
    }

    fn category(&self, id: &'static str, builder: bool, hall: Option<i64>, upgrades: &[Row], now_ms: i64) -> Option<Category> {
        let of = self.total(id, builder, hall)?;
        let next: Vec<Row> = self.shortest(upgrades.iter().filter(|r| of.items.contains(&r.item))).cloned().collect();
        let locks = if next.is_empty() { self.locks(&of.items, builder, now_ms) } else { Vec::new() };
        Some(Category {
            id,
            current: of.current,
            maximum: of.maximum,
            percent: of.current * 100 / of.maximum,
            running: self.placed(now_ms).iter().filter(|(at, _)| of.items.contains(at)).flat_map(|(_, timers)| timers).filter(|t| t.ends_ms > now_ms).count(),
            days_left: (id == "defenses").then(|| days(of.seconds)).flatten(),
            next,
            locks,
            costs: self.costs_left(of.items.into_iter().collect(), builder, now_ms),
        })
    }

    /// How far a tab of the Upgrades screen is; walls have a count of their own.
    pub(super) fn progress(&self, tab: &str, builder: bool, now_ms: i64) -> Option<Progress> {
        let of = self.total(tab, builder, self.halls[usize::from(builder)].or(self.hall(builder)))?;
        let days = days(of.seconds);
        let kind = if tab == "army" { "troop" } else { "building" };
        Some(Progress {
            percent: of.current * 100 / of.maximum,
            left: of.maximum - of.current,
            days,
            worker: days.and_then(|_| worker(kind, builder)),
            costs: self.costs_left(of.items.into_iter().collect(), builder, now_ms),
        })
    }

    /// What the levels of these items still cost, the most used resource first.
    pub(super) fn costs_left(&self, items: BTreeSet<usize>, builder: bool, now_ms: i64) -> Vec<CostLeft> {
        const ORDER: [&str; 5] = ["gold", "elixir", "dark_elixir", "builder_gold", "builder_elixir"];
        let hall = self.halls[usize::from(builder)].or(self.hall(builder));
        let placed = self.placed(now_ms);
        let mut sums = [0; ORDER.len()];
        for at in items {
            let item = &self.items[at];
            let Some(cap) = self.hall_max(item, hall) else { continue };
            // An upgrade is paid when it starts, also one that finished after the export.
            let paid: Vec<i64> = placed.get(&at).into_iter().flatten().map(|t| t.target().unwrap_or(item.level + 1)).collect();
            for level in self.levels(item).iter().filter(|l| l.level > item.level && l.level <= cap) {
                let (Some(cost), Some(resource)) = (level.cost, &level.resource) else { continue };
                let copies = item.count - paid.iter().filter(|&&to| to == level.level).count() as i64;
                if let Some(n) = ORDER.iter().position(|key| *key == resource_key(resource, builder)) {
                    sums[n] += cost * copies.max(0);
                }
            }
        }
        let costs = ORDER.iter().zip(sums).filter(|(_, amount)| *amount > 0);
        costs.map(|(key, amount)| CostLeft { name: resource_name(key), amount, art: self.resources.get(*key).cloned() }).collect()
    }

    /// The levels of a category; the army is what the Laboratory upgrades.
    fn total(&self, id: &str, builder: bool, hall: Option<i64>) -> Option<Total> {
        let mut of = Total::default();
        for (at, item) in self.items.iter().enumerate().filter(|(_, i)| i.builder == builder) {
            let member = match item.kind.as_str() {
                "building" => matches!(id, "defenses" | "resources") && tab(item) == Some(id),
                "troop" | "siege" | "siege_machine" | "spell" => id == "army",
                "guardian" => id == "defenses",
                "trap" => id == "traps",
                "hero" => id == "heroes",
                _ => false,
            };
            let Some(cap) = self.hall_max(item, hall).filter(|&cap| member && cap > 0) else { continue };
            of.items.insert(at);
            of.current += item.level.clamp(0, cap) * item.count;
            of.maximum += cap * item.count;
            let left = self.levels(item).iter().filter(|l| l.level > item.level && l.level <= cap);
            of.seconds += left.filter_map(|l| l.seconds).sum::<i64>() * item.count;
        }
        (of.maximum > 0).then_some(of)
    }

    fn stats(&self, conn: &Connection, builder: bool) -> rusqlite::Result<Option<Stats>> {
        conn.query_row(
            "SELECT fetched_ms / 1000, CASE WHEN ?2 THEN builder_trophies ELSE trophies END,
                    CASE WHEN ?2 THEN builder_league_name ELSE league_name END,
                    CASE WHEN ?2 THEN best_builder_trophies ELSE best_trophies END,
                    clan_name, war_stars, capital_contributions, war_opted_in,
                    CASE WHEN ?2 THEN builder_league_icon ELSE league_icon END,
                    (SELECT asset_path FROM catalog_levels WHERE data_id = ?3 AND level = builder_hall),
                    clan_badge
             FROM official_snapshots WHERE tag = ?1 ORDER BY fetched_ms DESC, id DESC LIMIT 1",
            params![self.info.tag, builder, crate::import::BUILDER_HALL],
            |r| {
                let league: Option<String> = r.get(2)?;
                let clan: Option<String> = r.get(4)?;
                Ok(Stats {
                    updated_at: r.get(0)?,
                    trophies: r.get(1)?,
                    picture: if builder { r.get(9)? } else { league.as_deref().and_then(league_troop) },
                    league,
                    league_icon: r.get(8)?,
                    best_trophies: r.get(3)?,
                    war_stars: if builder { None } else { r.get(5)? },
                    capital_gold: if builder { None } else { r.get(6)? },
                    // Without a clan there is no clan war to opt into.
                    war_opted_in: if builder || clan.is_none() { None } else { r.get(7)? },
                    clan_badge: if builder { None } else { r.get(10)? },
                    clan: clan.filter(|_| !builder),
                })
            },
        )
        .optional()
    }
}

/// The picture of the troop a Home Village league is named after. The Skeleton and Legend Leagues have none.
fn league_troop(league: &str) -> Option<String> {
    let name = league.split_whitespace().next()?;
    let troop = match name.to_lowercase().replace('.', "").as_str() {
        "titan" => "electro_titan",
        "electro" => "electro_dragon",
        "barbarian" => "barbarian",
        "archer" => "archer",
        "wizard" => "wizard",
        "valkyrie" => "valkyrie",
        "witch" => "witch",
        "golem" => "golem",
        "pekka" => "pekka",
        "dragon" => "dragon",
        _ => return None,
    };
    Some(format!("troops/{troop}/portrait.webp"))
}

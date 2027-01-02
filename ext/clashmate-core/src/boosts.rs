//! The boosts of the Gold Pass, as the player says they have them: a part off the cost and the time of upgrades, until
//! the season ends. The export and the official data say nothing about them.

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::village::{Queue, queue};

const DAY: i64 = 86_400;
const HOUR: i64 = 3600;
/// What the Gold Pass gives, in percent.
const STEPS: [i64; 4] = [0, 10, 15, 20];

/// Of one profile. They stay after the season, for the upgrades that began in it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Boosts {
    /// Percent off what builders do.
    pub builder: i64,
    /// Percent off what the Laboratory and the Pet House do.
    pub research: i64,
    /// When the season ends, in Unix milliseconds.
    pub until_ms: i64,
}

impl Boosts {
    pub fn valid(&self) -> bool {
        STEPS.contains(&self.builder) && STEPS.contains(&self.research)
    }

    /// Those of a profile, `None` when it never had any.
    pub fn of(conn: &Connection, tag: &str) -> rusqlite::Result<Option<Boosts>> {
        let read = conn.query_row(
            "SELECT builder_boost, research_boost, boosts_until_ms FROM profiles WHERE tag = ?1 AND boosts_until_ms IS NOT NULL",
            [tag],
            |r| Ok(Boosts { builder: r.get(0)?, research: r.get(1)?, until_ms: r.get(2)? }),
        );
        read.optional()
    }

    pub fn save(&self, conn: &Connection, tag: &str) -> rusqlite::Result<usize> {
        conn.execute(
            "UPDATE profiles SET builder_boost = ?2, research_boost = ?3, boosts_until_ms = ?4 WHERE tag = ?1",
            params![tag, self.builder, self.research, self.until_ms],
        )
    }

    /// The same while the season lasts, else none.
    pub fn now(self, now_ms: i64) -> Boosts {
        if now_ms < self.until_ms { self } else { Boosts::default() }
    }

    /// Percent off an upgrade of this kind.
    fn off(&self, kind: &str, builder: bool) -> i64 {
        match queue(kind, builder) {
            Some(Queue::Laboratory | Queue::StarLaboratory | Queue::PetHouse) => self.research,
            None if matches!(kind, "building" | "trap" | "guardian" | "hero") => self.builder,
            // Equipment and helpers.
            None => 0,
        }
    }

    /// The game rounds a cost up.
    pub fn cost(&self, cost: i64, kind: &str, builder: bool) -> i64 {
        (cost * (100 - self.off(kind, builder)) + 99) / 100
    }

    /// The game rounds a time of half an hour or more down to ten minutes, and one of a day or more to an hour.
    pub fn seconds(&self, seconds: i64, kind: &str, builder: bool) -> i64 {
        let off = self.off(kind, builder);
        if off == 0 {
            return seconds;
        }
        let exact = seconds * (100 - off);
        match exact / 100 {
            s if s >= DAY => s - s % HOUR,
            s if s >= HOUR / 2 => s - s % 600,
            _ => (exact + 99) / 100,
        }
    }

    /// How long an upgrade takes that had `left` seconds at `since_ms` and is over at `ends_ms`. One that begins with a
    /// boost keeps it, also after the season.
    pub fn whole(&self, seconds: i64, kind: &str, builder: bool, since_ms: i64, ends_ms: i64) -> i64 {
        let boosted = self.seconds(seconds, kind, builder);
        let began = ends_ms - boosted * 1000;
        // A minute for a time that was typed in.
        if began < self.until_ms && began <= since_ms + 60_000 { boosted } else { seconds }
    }
}

/// Whether the player had boosts in a season that is over, and neither set new ones nor put that off for this season.
pub fn ask(conn: &Connection, tag: &str, now_ms: i64) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM profiles WHERE tag = ?1 AND boosts_until_ms <= ?2 AND builder_boost + research_boost > 0
                        AND coalesce(season_seen_ms, 0) < ?3)",
        params![tag, now_ms, season_end(now_ms)],
        |r| r.get(0),
    )
}

/// The player has none this season: nothing asks again before the next.
pub fn seen(conn: &Connection, tag: &str, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute("UPDATE profiles SET season_seen_ms = ?2 WHERE tag = ?1", params![tag, season_end(now_ms)])
}

/// The most that helpers take off an upgrade between two imports: more must come from a boost.
const HELPERS: i64 = 12 * HOUR;

/// The boosts for builders and for research that the two newest imports point to: what began between them has less time
/// left than it would without. `None` unless this season's imports are clear about it, or once the player has said no.
pub fn guess(conn: &Connection, tag: &str, now_ms: i64) -> rusqlite::Result<Option<(i64, i64)>> {
    let until = season_end(now_ms);
    let imports: Vec<(i64, i64, bool)> = conn
        .prepare(
            "SELECT i.id, i.payload_ms, i.potions IS NOT NULL FROM imports i JOIN profiles p USING (tag)
             WHERE tag = ?1 AND coalesce(p.season_seen_ms, 0) < ?2 ORDER BY i.payload_ms DESC, i.id DESC LIMIT 2",
        )?
        .query_map(params![tag, until], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let &[(new, at, drunk), (old, before, drunk_before)] = &imports[..] else { return Ok(None) };
    let window = (at - before) / 1000;
    // An upgrade of another season has that one's boost, and a potion takes off more than any. After a day one can have come and gone.
    if drunk || drunk_before || window > DAY || season_end(before) != until {
        return Ok(None);
    }
    let mut query = conn.prepare(
        "SELECT t.kind, t.seconds, l.seconds FROM timers t
         JOIN catalog_levels l ON l.data_id = t.data_id AND l.level = t.from_level + 1
         WHERE t.import_id = ?1 AND NOT t.builder AND t.seconds > 0 AND l.seconds > 0 AND NOT EXISTS (
            SELECT 1 FROM timers o WHERE o.import_id = ?2 AND o.data_id = t.data_id AND o.from_level = t.from_level)",
    )?;
    let begun = query.query_map([new, old], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))?;
    // For builders and for research: `None` while nothing says, else the boost, 0 when the signs disagree.
    let mut found: [Option<i64>; 2] = [None; 2];
    for upgrade in begun {
        let (kind, left, full) = upgrade?;
        let time = |step: i64| Boosts { builder: step, research: step, until_ms: until }.seconds(full, &kind, false);
        // Equipment and helpers have no boost.
        if time(20) == full {
            continue;
        }
        // It began after the older import, so it took no longer than this.
        let most = left + window + 60;
        let fits: Vec<i64> = STEPS.into_iter().filter(|&s| (left..=most).contains(&time(s))).collect();
        let sign = match fits[..] {
            [0] => 0,
            [step] if full - most >= HELPERS => step,
            _ => continue,
        };
        let part = &mut found[usize::from(queue(&kind, false).is_some())];
        *part = Some(if part.is_none_or(|known| known == sign) { sign } else { 0 });
    }
    let [builder, research] = found.map(Option::unwrap_or_default);
    Ok((builder + research > 0).then_some((builder, research)))
}

/// When the season that runs at `now_ms` ends: on the first of a month at 8:00 UTC.
pub fn season_end(now_ms: i64) -> i64 {
    let (year, month) = month_of((now_ms - 8 * HOUR * 1000).div_euclid(DAY * 1000));
    let (year, month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    (first_of(year, month) * DAY + 8 * HOUR) * 1000
}

/// Days from 1970 to the first of a month, after Howard Hinnant's `days_from_civil` (public domain).
pub fn first_of(year: i64, month: i64) -> i64 {
    // A year from March on, so that the day of a leap year is its last.
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let of_era = y.rem_euclid(400);
    let of_year = (153 * ((month + 9) % 12) + 2) / 5;
    era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468
}

/// The year and month of a day since 1970.
pub fn month_of(day: i64) -> (i64, i64) {
    // Near enough to be the right month or the one before.
    let months = day * 400 * 12 / 146_097 - 1;
    let of = |n: i64| (1970 + n.div_euclid(12), n.rem_euclid(12) + 1);
    let mut n = months;
    while { let (y, m) = of(n + 1); first_of(y, m) <= day } {
        n += 1;
    }
    of(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    const B20: Boosts = Boosts { builder: 20, research: 10, until_ms: i64::MAX };

    #[test]
    fn costs_and_times_are_rounded_as_in_the_game() {
        assert_eq!((B20.cost(8_000_000, "building", false), B20.cost(1001, "hero", true)), (6_400_000, 801));
        // The examples of the Clash of Clans Wiki.
        assert_eq!(B20.seconds(20 * 60, "building", false), 16 * 60);
        assert_eq!(B20.seconds(DAY, "troop", false), 21 * HOUR + 30 * 60);
        assert_eq!(B20.seconds(4 * DAY, "building", false), 76 * HOUR);
        // The Laboratory and the Pet House have the other boost; equipment and helpers have none.
        assert_eq!(["spell", "pet", "siege_machine", "equipment", "helper"].map(|k| B20.cost(100, k, false)), [90, 90, 90, 100, 100]);
        assert_eq!((Boosts::default().cost(1001, "building", false), Boosts::default().seconds(1801, "building", false)), (1001, 1801));
    }

    #[test]
    fn a_running_upgrade_keeps_the_time_it_began_with() {
        let day = DAY * 1000;
        let season = Boosts { until_ms: 100 * day, ..B20 };
        let whole = |since: i64, ends: i64| season.whole(10 * DAY, "building", false, since * day, ends * day) / DAY;
        // Eight days with the boost: begun in the season, also when it ends after it.
        assert_eq!((whole(96, 104), whole(99, 107)), (8, 8));
        // Begun after the season, or with more time left than the boost leaves.
        assert_eq!((whole(101, 111), whole(96, 105)), (10, 10));
    }

    #[test]
    fn the_season_ends_on_the_first_at_eight() {
        // 2026-12-30 03:00, 2027-01-01 07:59:59 and 08:00, 2028-02-29 12:00 UTC.
        let end = |s: i64| season_end(s * 1000) / 1000;
        let january = 1_798_790_400;
        assert_eq!((end(1_798_599_600), end(january - 1), end(january)), (january, january, january + 31 * DAY));
        assert_eq!(end(1_835_438_400), 1_835_510_400);
        for day in 0..40_000 {
            let now = (day * DAY + 9 * HOUR) * 1000;
            assert!((1..=31).contains(&((season_end(now) - now + HOUR * 1000) / (DAY * 1000))), "{day}");
        }
    }
}

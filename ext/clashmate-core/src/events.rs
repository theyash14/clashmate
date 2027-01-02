//! When the game's regular events are. Neither the export nor the official data says so: the dates are those the community's
//! calendars give, and the same for every player.

use rusqlite::Connection;
use serde::Serialize;

use crate::{
    boosts::{first_of, month_of, season_end},
    reminders::{Alert, DUE_MS},
};

const HOUR: i64 = 3600;
const DAY: i64 = 86_400;

/// The IDs of their notifications, out of the way of the timers'. The link of a notification has room for nine digits.
const IDS: i64 = 800_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    RaidWeekend,
    ClanGames,
    WarLeague,
    Season,
}

const KINDS: [Kind; 4] = [Kind::RaidWeekend, Kind::ClanGames, Kind::WarLeague, Kind::Season];

/// One that runs or comes next, in Unix seconds.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    id: Kind,
    starts_at: i64,
    ends_at: i64,
    remind: bool,
}

impl Kind {
    /// The setting of its reminder.
    pub fn key(self) -> &'static str {
        match self {
            Kind::RaidWeekend => "event_raid_weekend",
            Kind::ClanGames => "event_clan_games",
            Kind::WarLeague => "event_war_league",
            Kind::Season => "event_season",
        }
    }

    /// The first that is not over at `now`, both in Unix seconds.
    fn next(self, now: i64) -> (i64, i64) {
        match self {
            Kind::RaidWeekend => {
                // 1970 began on a Thursday; a raid begins on a Friday at 7:00 UTC and lasts three days.
                let first = DAY + 7 * HOUR;
                let start = first + (now - first).div_euclid(7 * DAY) * 7 * DAY;
                let start = if now < start + 3 * DAY { start } else { start + 7 * DAY };
                (start, start + 3 * DAY)
            }
            Kind::ClanGames => monthly(now, 22, 28),
            Kind::WarLeague => monthly(now, 1, 3),
            Kind::Season => {
                let end = season_end(now * 1000) / 1000;
                let (year, month) = month_of(end / DAY - 1);
                (first_of(year, month) * DAY + 8 * HOUR, end)
            }
        }
    }

    /// When its reminder comes: as it starts, or a day before the season ends.
    fn at(self, (start, end): (i64, i64)) -> i64 {
        if self == Kind::Season { end - DAY } else { start }
    }

    fn texts(self) -> (&'static str, &'static str) {
        match self {
            Kind::RaidWeekend => ("Raid Weekend has started", "It ends on Monday."),
            Kind::ClanGames => ("Clan Games have started", "They end on the 28th."),
            Kind::WarLeague => ("Clan War League sign-up is open", "Your clan has two days to join."),
            Kind::Season => ("The season ends tomorrow", "Collect your Gold Pass rewards."),
        }
    }
}

/// From one day of a month to another at 8:00 UTC.
fn monthly(now: i64, from: i64, to: i64) -> (i64, i64) {
    let (year, month) = month_of(now.div_euclid(DAY));
    let of = |year, month| {
        let day = |n: i64| (first_of(year, month) + n - 1) * DAY + 8 * HOUR;
        (day(from), day(to))
    };
    let this = of(year, month);
    if now < this.1 {
        this
    } else if month == 12 {
        of(year + 1, 1)
    } else {
        of(year, month + 1)
    }
}

fn reminds(conn: &Connection, kind: Kind) -> rusqlite::Result<bool> {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM settings WHERE key = ?1 AND value = 'true')", [kind.key()], |r| r.get(0))
}

/// What runs, then what comes, each by when that changes.
pub fn list(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<Event>> {
    let now = now_ms / 1000;
    let mut events = Vec::new();
    for kind in KINDS {
        let (starts_at, ends_at) = kind.next(now);
        events.push(Event { id: kind, starts_at, ends_at, remind: reminds(conn, kind)? });
    }
    events.sort_by_key(|e| (e.starts_at > now, if e.starts_at > now { e.starts_at } else { e.ends_at }));
    Ok(events)
}

/// The notifications of the events that have a reminder, two of each, as the app may not be opened in between.
pub fn alerts(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<Alert>> {
    let mut alerts = Vec::new();
    for (n, kind) in KINDS.into_iter().enumerate() {
        if !reminds(conn, kind)? {
            continue;
        }
        let first = kind.next(now_ms / 1000);
        for event in [first, kind.next(first.1)] {
            let at = kind.at(event);
            if at * 1000 > now_ms - DUE_MS {
                let (title, body) = kind.texts();
                alerts.push(Alert { id: IDS + n as i64 * 1_000_000 + at / DAY, at: at * 1000, title, body: body.into() });
            }
        }
    }
    Ok(alerts)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 2027-01-02 15:30 UTC, a Saturday.
    const NOW: i64 = 1_798_903_800;
    /// 2027-01-01 00:00 UTC, a Friday.
    const NEW_YEAR: i64 = 1_798_761_600;

    fn day(n: i64, hour: i64) -> i64 {
        NEW_YEAR + (n - 1) * DAY + hour * HOUR
    }

    #[test]
    fn events_run_or_come_next() {
        assert_eq!(Kind::RaidWeekend.next(NOW), (day(1, 7), day(4, 7)));
        assert_eq!(Kind::RaidWeekend.next(day(4, 7)), (day(8, 7), day(11, 7)));
        assert_eq!(Kind::ClanGames.next(NOW), (day(22, 8), day(28, 8)));
        assert_eq!(Kind::ClanGames.next(day(28, 8)), (day(31 + 22, 8), day(31 + 28, 8)));
        assert_eq!(Kind::WarLeague.next(NOW), (day(1, 8), day(3, 8)));
        assert_eq!(Kind::WarLeague.next(day(3, 8)), (day(32, 8), day(34, 8)));
        assert_eq!(Kind::Season.next(NOW), (day(1, 8), day(32, 8)));
        // The hours of the first before the season ends, and the turn of the year.
        assert_eq!(Kind::Season.next(day(1, 7)), (day(-30, 8), day(1, 8)));
        assert_eq!(Kind::ClanGames.next(day(-1, 0)), (day(22, 8), day(28, 8)));
    }

    #[test]
    fn only_events_with_a_reminder_notify() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)").unwrap();
        assert!(alerts(&conn, NOW * 1000).unwrap().is_empty());
        conn.execute_batch("INSERT INTO settings VALUES ('event_raid_weekend', 'true'), ('event_season', 'true'), ('event_clan_games', 'false')").unwrap();
        // The raid that runs began more than an hour ago.
        let at: Vec<_> = alerts(&conn, NOW * 1000).unwrap().into_iter().map(|a| (a.title, a.at / 1000)).collect();
        assert_eq!(at, [
            ("Raid Weekend has started", day(8, 7)),
            ("The season ends tomorrow", day(31, 8)),
            ("The season ends tomorrow", day(59, 8)),
        ]);
        let list: Vec<_> = list(&conn, NOW * 1000).unwrap().into_iter().map(|e| (e.id, e.remind)).collect();
        assert_eq!(list, [(Kind::WarLeague, false), (Kind::RaidWeekend, true), (Kind::Season, true), (Kind::ClanGames, false)]);
    }
}

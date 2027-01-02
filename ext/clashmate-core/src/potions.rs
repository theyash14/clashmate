//! The potions and magic snacks that ran when the game made an export, and the boost of the Clock Tower. The export gives
//! the seconds that are left of each. Its timers are at the normal speed, so an upgrade is done before they say.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    reminders::uses_builder,
    village::{Queue, queue},
};

/// They last an hour and add up; what says more than a week is no time left.
const LONGEST: i64 = 7 * 86_400;

/// When the Clock Tower can be used again: the export gives the seconds until then, or none while it can be.
pub fn clock_ready(boosts: Option<&Value>, payload_ms: i64) -> Option<i64> {
    let left = boosts?.get("clocktower_cooldown")?.as_i64().filter(|s| (1..=LONGEST).contains(s))?;
    Some(payload_ms + left * 1000)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    BuilderPotion,
    ResearchPotion,
    PetPotion,
    BuilderBite,
    StudySoup,
    ClockTower,
}

/// The names in the export are those that other open-source trackers read.
const KINDS: [(&str, Kind); 6] = [
    ("builder_boost", Kind::BuilderPotion),
    ("lab_boost", Kind::ResearchPotion),
    ("pet_boost", Kind::PetPotion),
    ("builder_consumable", Kind::BuilderBite),
    ("lab_consumable", Kind::StudySoup),
    ("clocktower_boost", Kind::ClockTower),
];

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::BuilderPotion => "Builder Potion",
            Kind::ResearchPotion => "Research Potion",
            Kind::PetPotion => "Pet Potion",
            Kind::BuilderBite => "Builder Bite",
            Kind::StudySoup => "Study Soup",
            Kind::ClockTower => "Clock Tower",
        }
    }

    /// How many times faster, as the game's own data says.
    fn speed(self) -> i64 {
        match self {
            Kind::BuilderPotion | Kind::ClockTower => 10,
            Kind::ResearchPotion | Kind::PetPotion => 24,
            Kind::BuilderBite => 2,
            Kind::StudySoup => 4,
        }
    }

    /// Whom it makes faster.
    fn who(self) -> &'static str {
        match self {
            Kind::BuilderPotion | Kind::BuilderBite => "Builders are",
            Kind::ResearchPotion => "The Laboratory is",
            Kind::PetPotion => "The Pet House is",
            Kind::StudySoup => "The Laboratory and the Pet House are",
            Kind::ClockTower => "The Builder Base is",
        }
    }

    /// The path of its picture.
    fn art(self) -> &'static str {
        match self {
            Kind::BuilderPotion => "magic_items/builder_potion.webp",
            Kind::ResearchPotion => "magic_items/research_potion.webp",
            Kind::PetPotion => "magic_items/pet_potion.webp",
            Kind::BuilderBite => "magic_snacks/builder_bite.webp",
            Kind::StudySoup => "magic_snacks/study_soup.webp",
            Kind::ClockTower => "buildings/builder-base/clock_tower/level_10.webp",
        }
    }

    /// Whether it makes an upgrade of this kind faster. The helpers work at their own speed.
    fn helps(self, kind: &str, builder: bool) -> bool {
        let of = queue(kind, builder);
        match self {
            Kind::ClockTower => builder,
            _ if builder => false,
            Kind::BuilderPotion | Kind::BuilderBite => uses_builder(kind) && kind != "helper",
            Kind::ResearchPotion => of == Some(Queue::Laboratory),
            Kind::PetPotion => of == Some(Queue::PetHouse),
            Kind::StudySoup => matches!(of, Some(Queue::Laboratory | Queue::PetHouse)),
        }
    }
}

/// One that runs until then.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Potion {
    pub kind: Kind,
    /// Unix milliseconds.
    pub until_ms: i64,
}

/// A part of an upgrade that goes faster: `extra` seconds of it are done in each second until then, besides the one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Faster {
    /// Unix seconds.
    until: i64,
    extra: i64,
}

/// What the potions that still run take off an upgrade.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Saved {
    /// "Builder Potion", or two with "and" between.
    by: String,
    seconds: i64,
}

/// What Timers says of one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    name: &'static str,
    /// "Builders are 10 times faster".
    what: String,
    art: &'static str,
    /// Unix seconds.
    ends_at: i64,
}

/// Those in the `boosts` of an export. What isn't a number of seconds is left out: an import never fails for it.
pub fn read(boosts: Option<&Value>, payload_ms: i64) -> Vec<Potion> {
    let left = |key: &str| {
        let value = boosts?.get(key)?;
        value.as_i64().or_else(|| value.as_str()?.parse().ok()).filter(|s| (1..=LONGEST).contains(s))
    };
    KINDS.iter().filter_map(|&(key, kind)| Some(Potion { kind, until_ms: payload_ms + left(key)? * 1000 })).collect()
}

/// Those that make an upgrade of this kind faster from `since_ms` on.
pub fn of<'a>(potions: &'a [Potion], kind: &'a str, builder: bool, since_ms: i64) -> impl Iterator<Item = Potion> + Clone + 'a {
    potions.iter().copied().filter(move |p| p.until_ms > since_ms && p.kind.helps(kind, builder))
}

/// When an upgrade is over that has `left_ms` at `since_ms` at the normal speed. A potion and a snack add up: 10 and 2 times
/// faster are 11 times together.
pub fn finish(potions: &[Potion], kind: &str, builder: bool, since_ms: i64, left_ms: i64) -> Option<i64> {
    let mut running: Vec<Potion> = of(potions, kind, builder, since_ms).collect();
    running.sort_by_key(|p| p.until_ms);
    let (mut at, mut left) = (since_ms, left_ms);
    for (n, potion) in running.iter().enumerate() {
        let speed = 1 + running[n..].iter().map(|p| p.kind.speed() - 1).sum::<i64>();
        let done = (potion.until_ms - at) * speed;
        if left <= done {
            return Some(at + (left + speed - 1) / speed);
        }
        (at, left) = (potion.until_ms, left - done);
    }
    at.checked_add(left)
}

/// What of an upgrade goes faster, for its bar.
pub fn faster(potions: impl Iterator<Item = Potion>) -> Vec<Faster> {
    potions.map(|p| Faster { until: p.until_ms / 1000, extra: p.kind.speed() - 1 }).collect()
}

/// The milliseconds that these take off an upgrade between two moments.
pub fn saved_ms(potions: impl Iterator<Item = Potion>, since_ms: i64, ends_ms: i64) -> i64 {
    potions.map(|p| (p.until_ms.min(ends_ms) - since_ms).max(0) * (p.kind.speed() - 1)).sum()
}

/// The same for the player, `None` once no potion runs: the game shows the same time then.
pub fn saved(potions: impl Iterator<Item = Potion> + Clone, since_ms: i64, ends_ms: i64, now_ms: i64) -> Option<Saved> {
    let running = potions.filter(|p| p.until_ms > now_ms);
    let names: Vec<_> = running.clone().map(|p| p.kind.name()).collect();
    (!names.is_empty()).then(|| Saved { by: names.join(" and "), seconds: saved_ms(running, since_ms, ends_ms) / 1000 })
}

/// Those of a village that still run, the first to end first.
pub fn shown(potions: &[Potion], builder: bool, now_ms: i64) -> Vec<Shown> {
    let here = |p: &&Potion| p.until_ms > now_ms && (p.kind == Kind::ClockTower) == builder;
    let mut shown: Vec<_> = potions.iter().filter(here).map(|p| Shown {
        name: p.kind.name(),
        what: format!("{} {} times faster", p.kind.who(), p.kind.speed()),
        art: p.kind.art(),
        ends_at: p.until_ms / 1000,
    }).collect();
    shown.sort_by_key(|p| p.ends_at);
    shown
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const HOUR: i64 = 3_600_000;

    fn potions(boosts: Value) -> Vec<Potion> {
        read(Some(&boosts), 0)
    }

    #[test]
    fn a_potion_ends_an_upgrade_earlier() {
        let one = potions(json!({ "builder_boost": 3600 }));
        let ends = |left: i64| finish(&one, "building", false, 0, left).unwrap();
        // Within the hour, just at its end, and ten hours of work in the hour before the rest.
        assert_eq!((ends(5 * HOUR), ends(10 * HOUR), ends(30 * HOUR)), (HOUR / 2, HOUR, 21 * HOUR));
        // Only from when it starts to count.
        assert_eq!(finish(&one, "building", false, HOUR / 2, 30 * HOUR), Some(HOUR / 2 + 30 * HOUR - HOUR / 2 * 9));
        assert_eq!(finish(&one, "building", false, HOUR, HOUR), Some(2 * HOUR));
        assert_eq!(finish(&one, "building", false, HOUR, i64::MAX), None);
    }

    #[test]
    fn a_potion_and_a_snack_add_up() {
        let both = potions(json!({ "lab_boost": 1800, "lab_consumable": 3600 }));
        // 27 times faster for half an hour, then 4 times for another.
        let ends = finish(&both, "troop", false, 0, 20 * HOUR).unwrap();
        assert_eq!(ends, HOUR + (20 * HOUR - HOUR / 2 * 27 - HOUR / 2 * 4));
        let running = || of(&both, "troop", false, 0);
        assert_eq!(saved_ms(running(), 0, ends) + ends, 20 * HOUR);
        assert_eq!(saved(running(), 0, ends, 0).unwrap(), Saved { by: "Research Potion and Study Soup".into(), seconds: (20 * HOUR - ends) / 1000 });
        assert_eq!(saved(running(), 0, ends, HOUR * 3 / 4).unwrap().by, "Study Soup");
        assert_eq!(saved(running(), 0, ends, HOUR), None);
    }

    #[test]
    fn each_helps_its_own_upgrades() {
        let all = potions(json!({ "builder_boost": 60, "lab_boost": 60, "pet_boost": 60, "builder_consumable": 60, "lab_consumable": 60, "clocktower_boost": 60 }));
        let helps = |kind: &'static str, builder| of(&all, kind, builder, 0).map(|p| p.kind).collect::<Vec<_>>();
        for kind in ["building", "trap", "hero", "guardian"] {
            assert_eq!(helps(kind, false), [Kind::BuilderPotion, Kind::BuilderBite], "{kind}");
        }
        assert_eq!(helps("spell", false), [Kind::ResearchPotion, Kind::StudySoup]);
        assert_eq!(helps("pet", false), [Kind::PetPotion, Kind::StudySoup]);
        assert!(helps("helper", false).is_empty());
        assert_eq!((helps("building", true), helps("troop", true)), (vec![Kind::ClockTower], vec![Kind::ClockTower]));
        assert_eq!((shown(&all, false, 0).len(), shown(&all, true, 0).len(), shown(&all, true, 60_000).len()), (5, 1, 0));
    }

    #[test]
    fn odd_values_are_left_out() {
        assert!(read(None, 0).is_empty() && potions(json!([])).is_empty() && potions(json!("x")).is_empty());
        assert!(potions(json!({ "builder_boost": 0, "lab_boost": -5, "pet_boost": null, "lab_consumable": {}, "clocktower_boost": 99_999_999, "new": 5 })).is_empty());
        assert_eq!(potions(json!({ "builder_boost": "60" })), [Potion { kind: Kind::BuilderPotion, until_ms: 60_000 }]);
    }
}

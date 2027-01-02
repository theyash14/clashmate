//! Reads the JSON a player copies from the game, with the rules of ClashMate's
//! `PlayerImportParser`. It is private: nothing here logs it, and no error or
//! warning quotes it.

use std::collections::{BTreeMap, HashSet};

use serde_json::{Map, Value};

use crate::potions::{self, Potion};

const MAX_BYTES: usize = 5 * 1024 * 1024;
/// A timestamp from here on is in milliseconds.
const MILLIS_THRESHOLD: i64 = 100_000_000_000;
const DAY_MS: i64 = 86_400_000;
/// 2012-08-02, the game's release.
const EARLIEST_MS: i64 = 1_343_865_600_000;
const MAX_FUTURE_MS: i64 = 3650 * DAY_MS;
const SUSPICIOUS_FUTURE_MS: i64 = DAY_MS;
const SUSPICIOUS_AGE_MS: i64 = 365 * 5 * DAY_MS;

pub const TOWN_HALL: i64 = 1_000_001;
pub const BUILDER_HALL: i64 = 1_000_034;
/// The last level of the Town Hall's weapon.
const WEAPON_DONE: i64 = 5;

/// Section, item type, and whether it is in the Builder Base.
const SECTIONS: [(&str, &str, bool); 15] = [
    ("helpers", "helper", false),
    ("buildings", "building", false),
    ("traps", "trap", false),
    ("units", "troop", false),
    ("spells", "spell", false),
    ("heroes", "hero", false),
    ("siege_machines", "siege_machine", false),
    ("pets", "pet", false),
    ("guardians", "guardian", false),
    ("equipment", "equipment", false),
    ("obstacles", "obstacle", false),
    ("buildings2", "building", true),
    ("traps2", "trap", true),
    ("units2", "troop", true),
    ("heroes2", "hero", true),
];
/// In real exports, and not used: they give no warning.
const IGNORED: [&str; 11] = [
    "decos", "decos2", "obstacles2", "house_parts", "skins", "skins2", "building_variants", "building_variants2",
    "sceneries", "sceneries2", "emotes",
];
const TOP_LEVEL: [&str; 8] =
    ["tag", "timestamp", "name", "townHallLevel", "builderHallLevel", "experienceLevel", "trophies", "boosts"];
const ENTRY_KEYS: [&str; 7] = ["data", "lvl", "cnt", "timer", "name", "gear_up", "weapon"];

/// Why an export cannot be imported.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fatal {
    TooLarge,
    /// `early`: the text ends before the JSON does.
    InvalidJson { early: bool, line: usize },
    NonObjectRoot,
    MissingTag,
    InvalidTag,
    MissingTimestamp,
    InvalidTimestamp,
    IncompatibleSection,
    NoPlayerState,
}

impl Fatal {
    /// What is wrong in a few words, and on the next line in a sentence. Neither quotes the export.
    pub fn message(self) -> String {
        let (status, reason) = match self {
            Fatal::TooLarge => ("Too large", "This is over the 5 MB limit."),
            Fatal::InvalidJson { early: true, line } => {
                return format!("Not readable · ends too early at line {line}\nThe text ends too early, so part of it is missing.");
            }
            Fatal::InvalidJson { early: false, line } => {
                return format!("Not readable · mistake at line {line}\nThis isn’t the player data as the game copies it.");
            }
            Fatal::NonObjectRoot => ("Not readable", "This isn’t the player data as the game copies it."),
            Fatal::MissingTag | Fatal::InvalidTag => ("No valid player tag", "The export is missing a valid player tag."),
            Fatal::MissingTimestamp | Fatal::InvalidTimestamp => {
                ("No valid timestamp", "The export is missing the time when it was copied.")
            }
            Fatal::IncompatibleSection => ("Unexpected section", "A part of the player data has a form this version can’t read."),
            Fatal::NoPlayerState => ("No player data found", "There are no buildings, troops or heroes in it."),
        };
        format!("{status}\n{reason}")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Warning {
    UnknownSection,
    SuspiciousTimestamp,
    MalformedRecord,
    DuplicateRecord,
    UnknownId,
    UnverifiedTimer,
}

impl Warning {
    pub fn message(self, count: usize) -> String {
        let n = |one: &str, many: &str| if count == 1 { format!("1 {one}") } else { format!("{count} {many}") };
        match self {
            Warning::UnknownSection => n("unknown section was left out", "unknown sections were left out"),
            Warning::SuspiciousTimestamp => "The export’s date looks wrong".into(),
            Warning::MalformedRecord => n("damaged record was skipped", "damaged records were skipped"),
            Warning::DuplicateRecord => n("record is repeated", "records are repeated"),
            Warning::UnknownId => n("record isn’t in the game data", "records aren’t in the game data"),
            Warning::UnverifiedTimer => n("timer couldn’t be worked out", "timers couldn’t be worked out"),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Entity {
    pub data_id: i64,
    pub kind: &'static str,
    pub builder: bool,
    pub level: Option<i64>,
    pub count: i64,
    pub source_path: String,
    pub name: Option<String>,
    pub attributes: Option<String>,
    pub timer: Option<Timer>,
    /// What the timer upgrades, when that is not the item itself.
    pub part: Option<Part>,
}

/// A part of a building with levels of its own, which the game data doesn't have.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part {
    pub name: &'static str,
    pub level: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Timer {
    /// At the normal speed.
    pub seconds: i64,
    /// The payload's timestamp plus the seconds, the rule ClashMate verified, or earlier while a potion runs.
    pub ends_ms: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct Import {
    pub tag: String,
    pub name: Option<String>,
    pub payload_ms: i64,
    pub entities: Vec<Entity>,
    /// What made upgrades faster when the game made the export.
    pub potions: Vec<Potion>,
    /// When the Clock Tower can be used again.
    pub clock_ready_ms: Option<i64>,
    pub warnings: BTreeMap<Warning, usize>,
    pub town_hall: Option<i64>,
    pub builder_hall: Option<i64>,
    pub experience: Option<i64>,
    pub trophies: Option<i64>,
}

impl Import {
    pub fn timers(&self) -> impl Iterator<Item = (&Entity, Timer)> {
        self.entities.iter().filter_map(|e| e.timer.map(|t| (e, t)))
    }

    pub fn warning_count(&self) -> usize {
        self.warnings.values().sum()
    }
}

/// `#` and 3 to 15 of the characters a tag may have, as the backend normalizes it.
pub fn normalize_tag(raw: &str) -> Option<String> {
    let tag = raw.trim().to_uppercase().replace('O', "0");
    let tag = tag.strip_prefix('#').unwrap_or(&tag);
    let valid = (3..=15).contains(&tag.len()) && tag.chars().all(|c| "0289PYLQGRJCUV".contains(c));
    valid.then(|| format!("#{tag}"))
}

/// A whole number, also in quotes; `Err` for anything else that is there.
fn whole(value: Option<&Value>) -> Result<Option<i64>, ()> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n.as_i64().map(Some).ok_or(()),
        Some(Value::String(s)) => s.parse().map(Some).map_err(|_| ()),
        Some(_) => Err(()),
    }
}

fn int(value: Option<&Value>) -> Result<Option<i64>, ()> {
    whole(value)?.map(|n| i32::try_from(n).map(i64::from).map_err(|_| ())).transpose()
}

fn text(value: Option<&Value>) -> Result<Option<String>, ()> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.trim().to_owned()).filter(|s| !s.is_empty())),
        Some(_) => Err(()),
    }
}

fn without(object: &Map<String, Value>, leave_out: &[&str]) -> Map<String, Value> {
    object.iter().filter(|(k, _)| !leave_out.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn entity(object: &Map<String, Value>, kind: &'static str, builder: bool, payload_ms: i64, potions: &[Potion]) -> Result<Entity, ()> {
    let data_id = whole(object.get("data"))?.filter(|id| *id > 0).ok_or(())?;
    let level = int(object.get("lvl"))?;
    let count = int(object.get("cnt"))?.unwrap_or(1);
    let own = whole(object.get("timer"))?.filter(|s| *s > 0);
    let part = match own {
        // The hall waits for its weapon's last level, so until then the time is the weapon's.
        Some(_) if data_id == TOWN_HALL => {
            let weapon = int(object.get("weapon"))?.filter(|w| (0..WEAPON_DONE).contains(w));
            weapon.map(|level| Part { name: "Town Hall weapon", level: Some(level) })
        }
        Some(_) => None,
        None => inner_timer(object).map(|_| Part { name: "Crafted defense", level: None }),
    };
    let seconds = own.or_else(|| inner_timer(object));
    let name = text(object.get("name"))?;
    if level.is_some_and(|l| l < 0) || count <= 0 {
        return Err(());
    }
    let attributes = without(object, &ENTRY_KEYS);
    Ok(Entity {
        data_id,
        kind,
        builder,
        level,
        count,
        source_path: String::new(),
        name,
        attributes: (!attributes.is_empty()).then(|| Value::Object(attributes).to_string()),
        part,
        timer: seconds.map(|seconds| Timer {
            seconds,
            ends_ms: seconds.checked_mul(1000).and_then(|ms| potions::finish(potions, kind, builder, payload_ms, ms)),
        }),
    })
}

/// The timer of a part inside a record, as the modules of a crafted defense are. Only one is upgraded at a time.
fn inner_timer(object: &Map<String, Value>) -> Option<i64> {
    object.values().filter_map(Value::as_array).flatten().filter_map(Value::as_object).find_map(|part| {
        whole(part.get("timer")).ok().flatten().filter(|s| *s > 0).or_else(|| inner_timer(part))
    })
}

/// `known` are the catalogue's data IDs, empty without a catalogue.
pub fn parse(raw: &str, known: &HashSet<i64>, now_ms: i64) -> Result<Import, Fatal> {
    if raw.len() > MAX_BYTES {
        return Err(Fatal::TooLarge);
    }
    let root: Value = serde_json::from_str(raw).map_err(|e| Fatal::InvalidJson { early: e.is_eof(), line: e.line() })?;
    let Value::Object(root) = root else { return Err(Fatal::NonObjectRoot) };
    let Some(Value::String(tag)) = root.get("tag") else { return Err(Fatal::MissingTag) };
    let tag = normalize_tag(tag).ok_or(Fatal::InvalidTag)?;
    let payload_ms = match root.get("timestamp") {
        None => return Err(Fatal::MissingTimestamp),
        value => whole(value).ok().flatten().ok_or(Fatal::InvalidTimestamp)?,
    };
    let payload_ms = if payload_ms >= MILLIS_THRESHOLD { payload_ms } else { payload_ms.saturating_mul(1000) };
    if payload_ms < EARLIEST_MS || payload_ms > now_ms + MAX_FUTURE_MS {
        return Err(Fatal::InvalidTimestamp);
    }

    let mut warnings = BTreeMap::new();
    let mut warn = |warning| *warnings.entry(warning).or_insert(0) += 1;
    for key in root.keys().map(String::as_str) {
        if !TOP_LEVEL.contains(&key) && !IGNORED.contains(&key) && !SECTIONS.iter().any(|(s, ..)| *s == key) {
            warn(Warning::UnknownSection);
        }
    }
    if payload_ms > now_ms + SUSPICIOUS_FUTURE_MS || payload_ms < now_ms - SUSPICIOUS_AGE_MS {
        warn(Warning::SuspiciousTimestamp);
    }
    if SECTIONS.iter().any(|(s, ..)| root.get(*s).is_some_and(|v| !v.is_array())) {
        return Err(Fatal::IncompatibleSection);
    }

    let potions = potions::read(root.get("boosts"), payload_ms);
    let mut entities = Vec::new();
    let mut seen = HashSet::new();
    for (section, kind, builder) in SECTIONS {
        let Some(Value::Array(records)) = root.get(section) else { continue };
        for (ordinal, record) in records.iter().enumerate() {
            let parsed = record.as_object().ok_or(()).and_then(|o| Ok((o, entity(o, kind, builder, payload_ms, &potions)?)));
            let Ok((object, mut parsed)) = parsed else {
                warn(Warning::MalformedRecord);
                continue;
            };
            // The game lists a copy being upgraded apart from the others, so only records
            // that differ in nothing but their count are duplicates.
            if !seen.insert((section, Value::Object(without(object, &["cnt"])).to_string())) {
                warn(Warning::DuplicateRecord);
            }
            if !known.is_empty() && !known.contains(&parsed.data_id) {
                warn(Warning::UnknownId);
            }
            if parsed.timer.is_some_and(|t| t.ends_ms.is_none()) {
                warn(Warning::UnverifiedTimer);
            }
            parsed.source_path = format!("$.{section}[{ordinal}]");
            entities.push(parsed);
        }
    }
    if entities.is_empty() {
        return Err(Fatal::NoPlayerState);
    }

    let field = |key: &str| int(root.get(key)).ok().flatten().filter(|n| *n >= 0);
    // Real exports leave the hall fields out: the hall is one of the buildings.
    let hall = |id: i64, builder: bool| {
        entities.iter().filter(|e| e.data_id == id && e.builder == builder).filter_map(|e| e.level).max()
    };
    Ok(Import {
        tag,
        name: text(root.get("name")).ok().flatten(),
        payload_ms,
        town_hall: field("townHallLevel").or_else(|| hall(TOWN_HALL, false)),
        builder_hall: field("builderHallLevel").or_else(|| hall(BUILDER_HALL, true)),
        experience: field("experienceLevel"),
        trophies: field("trophies"),
        entities,
        clock_ready_ms: potions::clock_ready(root.get("boosts"), payload_ms),
        potions,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // The redacted fixtures of the Kotlin app's tests.
    pub const VALID: &str = include_str!("../tests/fixtures/player_import_valid.json");
    const TIMERS_A: &str = include_str!("../tests/fixtures/timer_semantics_snapshot_a.json");
    const TIMERS_B: &str = include_str!("../tests/fixtures/timer_semantics_snapshot_b.json");
    const TAGS: &str = include_str!("../tests/fixtures/player_tag_parity.tsv");
    /// 2026-08-11T12:00:00Z
    const NOW: i64 = 1_786_449_600_000;

    fn known() -> HashSet<i64> {
        HashSet::from([
            93000000, 93000001, 1000001, 1000029, 1000000, 12000000, 4000000, 28000000, 1000034, 28000003,
        ])
    }

    fn ok(json: &str) -> Import {
        parse(json, &HashSet::new(), NOW).unwrap()
    }

    fn fails(json: &str) -> Fatal {
        parse(json, &HashSet::new(), NOW).unwrap_err()
    }

    fn count(import: &Import, warning: Warning) -> usize {
        import.warnings.get(&warning).copied().unwrap_or(0)
    }

    #[test]
    fn tags_match_the_shared_fixtures() {
        for row in TAGS.lines().filter(|l| !l.starts_with("# raw")) {
            let (raw, expected) = row.split_once('\t').unwrap();
            assert_eq!(normalize_tag(raw).as_deref().unwrap_or("INVALID"), expected, "{raw:?}");
        }
        assert!(normalize_tag("028").is_some());
        assert!(normalize_tag("0289PYLQGRJCUV0").is_some());
        assert!(normalize_tag("0289PYLQGRJCUV02").is_none());
    }

    #[test]
    fn reads_a_valid_export() {
        let import = parse(VALID, &known(), NOW).unwrap();
        assert_eq!(import.tag, "#28PYLQGRJ");
        assert_eq!(import.name.as_deref(), Some("Test Chief"));
        assert_eq!(import.payload_ms, 1_772_793_347_000);
        assert_eq!(import.entities.iter().map(|e| e.count).sum::<i64>(), 20);
        assert_eq!(import.timers().count(), 2);
        assert_eq!(
            (import.town_hall, import.builder_hall, import.experience, import.trophies),
            (Some(14), Some(10), Some(201), Some(5012))
        );
        assert_eq!(import.warning_count(), 0);
        let mut fewer = known();
        fewer.remove(&28000003);
        assert_eq!(count(&parse(VALID, &fewer, NOW).unwrap(), Warning::UnknownId), 1);
    }

    #[test]
    fn a_timer_ends_at_the_payload_time_plus_its_seconds() {
        // Two exports of one village, 81,524 s apart: every timer keeps its end.
        let ends = |json: &str| ok(json).timers().map(|(e, t)| (e.data_id, t.ends_ms.unwrap())).collect::<Vec<_>>();
        let (a, b) = (ends(TIMERS_A), ends(TIMERS_B));
        assert_eq!(a.len(), 5);
        assert_eq!(a, b);
        assert_eq!(a[0], (1000068, (1_786_388_196 + 100_414) * 1000));
        let far = ok(r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"buildings":[{"data":1,"lvl":1,"timer":9223372036854775807}]}"##);
        assert_eq!(count(&far, Warning::UnverifiedTimer), 1);
    }

    #[test]
    fn counts_default_to_one_and_bad_records_are_skipped() {
        let import = ok(
            r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,
              "buildings":[{"data":1000000,"lvl":5,"cnt":3},{"data":1000001,"lvl":6},{"data":1000002,"lvl":7,"cnt":0},
                {"data":1000003,"lvl":8,"cnt":-2},null,{"data":1,"lvl":1.5},{"data":true}],
              "buildings2":[{"data":1000034,"lvl":10}]}"##,
        );
        assert_eq!(import.entities.iter().map(|e| (e.count, e.builder)).collect::<Vec<_>>(), [
            (3, false),
            (1, false),
            (1, true)
        ]);
        assert_eq!(count(&import, Warning::MalformedRecord), 5);
        assert_eq!((import.town_hall, import.builder_hall), (Some(6), Some(10)));
    }

    #[test]
    fn hall_fields_come_before_the_hall_buildings() {
        let import = ok(
            r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"townHallLevel":15,"buildings":[{"data":1000001,"lvl":16}]}"##,
        );
        assert_eq!((import.town_hall, import.builder_hall, import.name), (Some(15), None, None));
    }

    #[test]
    fn unused_sections_are_silent_and_new_ones_are_not() {
        let import = ok(
            r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"buildings":[{"data":1000001,"lvl":16}],
              "decos":[{"data":18000000,"cnt":2}],"decos2":[],"obstacles2":[],"house_parts":[82000000],"skins":[],
              "skins2":[],"building_variants":[110000000],"building_variants2":[],"sceneries":[],"sceneries2":[],
              "emotes":[111000000],"boosts":{},"future_section":[]}"##,
        );
        assert_eq!(count(&import, Warning::UnknownSection), 1);
        assert_eq!(import.warning_count(), 1);
    }

    #[test]
    fn a_copy_listed_apart_is_no_duplicate() {
        let import = ok(
            r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"buildings":[{"data":1000009,"lvl":21,"gear_up":1},
              {"data":1000009,"lvl":21,"cnt":6},{"data":1000013,"lvl":14,"cnt":2},{"data":1000013,"lvl":14,"cnt":3}]}"##,
        );
        assert_eq!(count(&import, Warning::DuplicateRecord), 1);
    }

    #[test]
    fn what_cannot_be_imported() {
        assert_eq!(fails("not json"), Fatal::InvalidJson { early: false, line: 1 });
        let cut = "{\"tag\":\"#28PYLQGRJ\",\n\"name\":\"Secret";
        assert_eq!(fails(cut), Fatal::InvalidJson { early: true, line: 2 });
        assert!(!fails(cut).message().contains("Secret"));
        assert_eq!(fails("[]"), Fatal::NonObjectRoot);
        assert_eq!(fails(&" ".repeat(MAX_BYTES + 1)), Fatal::TooLarge);
        assert_eq!(fails(r#"{"timestamp":1772793347,"buildings":[{"data":1,"lvl":1}]}"#), Fatal::MissingTag);
        assert_eq!(fails(r##"{"tag":"#BAD","timestamp":1772793347,"buildings":[]}"##), Fatal::InvalidTag);
        assert_eq!(fails(r##"{"tag":"#28PYLQGRJ","buildings":[{"data":1}]}"##), Fatal::MissingTimestamp);
        for time in ["\"soon\"", "0", "99999999999999", "null"] {
            let json = format!(r##"{{"tag":"#28PYLQGRJ","timestamp":{time},"buildings":[{{"data":1}}]}}"##);
            assert_eq!(fails(&json), Fatal::InvalidTimestamp, "{time}");
        }
        assert_eq!(
            fails(r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"buildings":{}}"##),
            Fatal::IncompatibleSection
        );
        assert_eq!(fails(r##"{"tag":"#28PYLQGRJ","timestamp":1772793347,"buildings":[]}"##), Fatal::NoPlayerState);
    }
}

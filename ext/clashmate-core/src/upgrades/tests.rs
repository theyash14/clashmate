use std::{path::PathBuf, sync::MutexGuard};

use serde_json::{Value, json};

use super::*;

const CATALOG: &str = include_str!("../../tests/fixtures/catalog.json");

/// Every state a list can show.
const ALL: &str = "upgrading,available,maxed";

/// What is left to pay of one resource.
fn cost(name: &str, key: &str, amount: i64) -> Value {
    json!({ "name": name, "amount": amount, "art": format!("resources/{key}.webp") })
}

/// A database of its own for each test. One at a time: the app has one open database.
pub struct Dir(pub PathBuf, #[expect(dead_code)] Option<MutexGuard<'static, ()>>);

impl Dir {
    pub fn new(name: &str) -> Dir {
        static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let guard = ONE.lock().unwrap_or_else(|e| e.into_inner());
        Dir(Dir::new_unlocked(name).0.clone(), Some(guard))
    }

    /// A second one in a test that has one.
    pub fn new_unlocked(name: &str) -> Dir {
        let dir = std::env::temp_dir().join(format!("clashmate-core-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Dir(dir, None)
    }

    pub fn d(&self) -> String {
        self.0.display().to_string()
    }

    fn catalog(&self, body: &str, etag: &str) -> Result<usize, String> {
        let catalog = catalog::parse(body)?;
        db::write(&self.d(), |c| catalog::replace(c, &catalog, Some(etag), db::now_ms()))
    }

    fn import(&self, export: &Value) -> Value {
        let read: Value = serde_json::from_str(&review(&self.d(), export.to_string()).unwrap()).unwrap();
        save(&self.d(), read["token"].as_u64().unwrap() as u32).unwrap();
        read
    }

    fn rows(&self, builder: bool, tab: &str, search: &str) -> Vec<Value> {
        self.page(builder, tab, search, "upgrading", ALL)["rows"].as_array().unwrap().clone()
    }

    fn page(&self, builder: bool, tab: &str, search: &str, sort: &str, show: &str) -> Value {
        serde_json::from_str(&Upgrades::list(self.d(), builder, tab.into(), search.into(), sort.into(), show.into())).unwrap()
    }

    /// Starts a timer of two hours; what takes it back, or `null`.
    fn start(&self, id: &str) -> Value {
        serde_json::from_str(&Upgrades::start(self.d(), id.into(), 7200)).unwrap()
    }

    /// Percent off for builders and for research.
    fn boosts(&self) -> (i64, i64) {
        let of: Value = serde_json::from_str(&GoldPass::get(self.d())).unwrap();
        (of["builder"].as_i64().unwrap(), of["research"].as_i64().unwrap())
    }

    fn count(&self, table: &str) -> i64 {
        db::with(&self.d(), |o| o.conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))).unwrap()
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// An export made one hour ago.
fn export(sections: Value) -> Value {
    let mut export = json!({ "tag": "#P0Y8", "timestamp": db::now() - 3600 });
    export.as_object_mut().unwrap().extend(sections.as_object().unwrap().clone());
    export
}

fn brief(rows: &[Value]) -> Vec<String> {
    rows.iter()
        .map(|r| {
            format!(
                "{} {}>{}/{} x{} {} {}",
                r["name"].as_str().unwrap(),
                r["level"],
                r["next"],
                r["hallMax"],
                r["copies"],
                r["state"].as_str().unwrap(),
                r["reason"].as_str().unwrap_or("-")
            )
        })
        .collect()
}

#[test]
fn before_an_import_there_is_nothing_to_show() {
    let dir = Dir::new("empty");
    assert!(dir.rows(false, "defenses", "").is_empty() && dir.rows(false, "", "cannon").is_empty());
    assert_eq!((Upgrades::path(dir.d(), "s1".into()), PlayerData::village(dir.d())), ("[]".into(), "null".into()));
    assert_eq!((Upgrades::start(dir.d(), "s1".into(), 60), Upgrades::stop(dir.d(), "s1".into())), ("null".into(), String::new()));
}

#[test]
fn a_database_of_the_first_version_loses_its_sample() {
    let dir = Dir::new("migrate");
    std::fs::create_dir_all(&dir.0).unwrap();
    let file = rusqlite::Connection::open(dir.0.join("upgrades.sqlite")).unwrap();
    file.execute_batch(
        "CREATE TABLE upgrades (id INTEGER); INSERT INTO upgrades VALUES (1); CREATE TABLE levels (level INTEGER);
         PRAGMA user_version = 1;",
    ).unwrap();
    assert_eq!((dir.count("imports"), dir.count("sqlite_master WHERE name IN ('upgrades', 'levels')")), (0, 0));
}

#[test]
fn a_database_of_the_second_version_keeps_its_import_and_timers() {
    let dir = Dir::new("migrate-2");
    let file = dir.0.join("upgrades.sqlite");
    std::fs::create_dir_all(&dir.0).unwrap();
    rusqlite::Connection::open(&file).unwrap().execute_batch(&db::version_2(
        "INSERT INTO profiles VALUES ('#P0Y8', 'Me', 1, 1, 1);
         INSERT INTO imports VALUES (4, '#P0Y8', 1000, 1000, '{}', 'h', 1, 0, 15, NULL, NULL, NULL);
         INSERT INTO imported_entities VALUES (9, 4, 1000008, 'building', 0, 2, 1, 'buildings[0]', NULL, NULL);
         INSERT INTO timers VALUES (6, '#P0Y8', 4, 9, 1000008, 'building', 0, 2, NULL, 1000, 60, 61000),
                                   (7, '#P0Y8', NULL, NULL, 1000008, 'building', 0, 2, 3, NULL, NULL, 90000);",
    )).unwrap();
    let rows: Vec<(i64, Option<i64>, Option<i64>, bool)> = db::with(&dir.d(), |o| {
        o.conn
            .prepare("SELECT id, entity_id, ends_ms, reminder FROM timers ORDER BY id")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect()
    })
    .unwrap();
    assert_eq!(rows, [(6, Some(9), Some(61000), false), (7, None, Some(90000), false)]);
    assert_eq!((dir.count("imports"), dir.count("imported_entities"), dir.count("pragma_foreign_key_check")), (1, 1, 0));
    // Deleting a profile still takes everything of it along.
    db::with(&dir.d(), |o| o.conn.execute("DELETE FROM profiles", [])).unwrap();
    assert_eq!((dir.count("imported_entities"), dir.count("timers")), (0, 0));
}

#[test]
fn a_database_of_the_fourth_version_has_no_boosts_yet() {
    let dir = filled("migrate-4");
    db::with(&dir.d(), |o| o.conn.execute("UPDATE profiles SET builder_boost = 0, research_boost = 0, boosts_until_ms = NULL", [])).unwrap();
    let before = dir.content();
    let file = dir.0.join("upgrades.sqlite");
    // Back to how 1.8.0 left it.
    db::with(&dir.d(), |o| {
        o.conn.execute_batch(
            "ALTER TABLE profiles DROP COLUMN builder_boost; ALTER TABLE profiles DROP COLUMN research_boost;
             ALTER TABLE profiles DROP COLUMN boosts_until_ms; ALTER TABLE profiles DROP COLUMN season_seen_ms;
             ALTER TABLE imports DROP COLUMN potions; ALTER TABLE imports DROP COLUMN clock_ready_ms; PRAGMA user_version = 4;",
        )
    })
    .unwrap();
    let old = Dir::new_unlocked("migrate-4-old");
    std::fs::create_dir_all(&old.0).unwrap();
    rusqlite::Connection::open(&file).unwrap().execute("VACUUM INTO ?1", [old.0.join("upgrades.sqlite").display().to_string()]).unwrap();
    assert_eq!(old.content(), before);
    assert_eq!((old.count("pragma_user_version WHERE user_version = 7"), old.boosts()), (1, (0, 0)));
}

#[test]
fn a_database_of_the_fifth_version_keeps_its_timers_and_boosts() {
    let dir = filled("migrate-5");
    let before = dir.content();
    // Back to how 1.9 left it.
    db::with(&dir.d(), |o| {
        o.conn.execute_batch(
            "ALTER TABLE profiles DROP COLUMN season_seen_ms; ALTER TABLE imports DROP COLUMN potions; ALTER TABLE imports DROP COLUMN clock_ready_ms; PRAGMA user_version = 5;",
        )
    })
    .unwrap();
    let old = Dir::new_unlocked("migrate-5-old");
    std::fs::create_dir_all(&old.0).unwrap();
    let file = rusqlite::Connection::open(dir.0.join("upgrades.sqlite")).unwrap();
    file.execute("VACUUM INTO ?1", [old.0.join("upgrades.sqlite").display().to_string()]).unwrap();
    assert_eq!((old.content(), old.count("pragma_user_version WHERE user_version = 7"), old.boosts()), (before, 1, (20, 15)));
    assert_eq!(old.overview(false)["potions"], json!([]));
}

impl Dir {
    fn overview(&self, builder: bool) -> Value {
        serde_json::from_str(&Overview::get(self.d(), builder)).unwrap()
    }
}

#[test]
fn a_running_potion_ends_timers_earlier() {
    let dir = Dir::new("potions");
    dir.catalog(CATALOG, "e").unwrap();
    let at = db::now() - 1200;
    let village = |boosts: Value| json!({
        "tag": "#P0Y8", "timestamp": at, "boosts": boosts,
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 2 }, { "data": 1000008, "lvl": 3, "timer": 86_400 }],
        "heroes": [{ "data": 28000000, "lvl": 2, "timer": 30_000 }, { "data": 28000001, "lvl": 2 }],
        "units": [{ "data": 4000001, "lvl": 1, "timer": 40_000 }],
    });
    let read = dir.import(&village(json!({ "builder_boost": 3600, "clocktower_boost": 0 })));
    let ends = |v: &Value, name: &str| v["timers"].as_array().unwrap().iter().find(|t| t["name"] == name).unwrap()["endsAt"].as_i64().unwrap() - at;
    // Ten hours are done in the first one; the Laboratory has no part in it. The review says the same.
    for v in [&read, &dir.overview(false)] {
        assert_eq!((ends(v, "Cannon"), ends(v, "Barbarian King"), ends(v, "Archer")), (86_400 - 32_400, 3000, 40_000));
    }
    let shown = dir.overview(false);
    let potion = &shown["potions"][0];
    assert_eq!((&potion["name"], &potion["what"], &potion["endsAt"]), (&json!("Builder Potion"), &json!("Builders are 10 times faster"), &json!(at + 3600)));
    assert_eq!((shown["potions"].as_array().unwrap().len(), &dir.overview(true)["potions"]), (1, &json!([])));
    let cannon = dir.rows(false, "defenses", "cannon").remove(0);
    assert_eq!((&cannon["saved"], &cannon["faster"]), (&json!({ "by": "Builder Potion", "seconds": 32_400 }), &json!([{ "until": at + 3600, "extra": 9 }])));
    let archer = dir.rows(false, "army", "archer").remove(0);
    assert_eq!((&archer["saved"], &archer["faster"]), (&Value::Null, &json!([])));
    // The reminder comes at the same moment.
    assert!(reminders_at(&dir).contains(&((at + 3000) * 1000)));

    // A timer started here has the time the game shows, and the 40 minutes that are left of the potion.
    let tower = |list: Vec<Value>| list.into_iter().find(|r| r["name"] == "Archer Queen").unwrap();
    let choices: Vec<Value> = serde_json::from_str(&Upgrades::choices(dir.d(), false)).unwrap();
    let id = tower(choices)["id"].as_str().unwrap().to_owned();
    // The same that the sheet says before.
    let said: i64 = Upgrades::finishes(dir.d(), id.clone(), 7200).parse().unwrap();
    assert_eq!(Upgrades::finishes(dir.d(), "none".into(), 7200), "null");
    assert!(!dir.start(&id).is_null());
    let queen = ends(&dir.overview(false), "Archer Queen");
    assert!((1200 + 720..1200 + 725).contains(&queen) && (said - at - queen).abs() <= 2, "{queen}");

    // A backup works it out again from the export, also one of a version that knew no potions.
    db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE timers SET reminder = 1 WHERE data_id = 1000008", []))).unwrap();
    let text = dir.backup();
    for text in [text.clone(), text.replace(&format!("{}", (at + 86_400 - 32_400) * 1000), &format!("{}", (at + 86_400) * 1000))] {
        let phone = Dir::new_unlocked("potions-phone");
        phone.catalog(CATALOG, "e").unwrap();
        phone.restore(&text);
        assert_eq!(phone.content(), dir.content());
    }
}

fn reminders_at(dir: &Dir) -> Vec<i64> {
    let plan: Vec<Value> = serde_json::from_str(&Reminders::plan(dir.d())).unwrap();
    plan.iter().map(|a| a["at"].as_i64().unwrap()).collect()
}

#[test]
fn a_new_season_asks_for_the_boosts_once() {
    let dir = Dir::new("season");
    dir.catalog(CATALOG, "e").unwrap();
    dir.import(&export(json!({ "buildings": [{ "data": 1000001, "lvl": 14 }] })));
    let asks = || serde_json::from_str::<Value>(&GoldPass::get(dir.d())).unwrap()["ask"] == true;
    let over = || db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE profiles SET boosts_until_ms = ?1", [db::now_ms() - 1]))).unwrap();
    // Nobody without boosts is asked, nor anyone in the season they were set for.
    assert!(!asks());
    assert_eq!((GoldPass::set(dir.d(), 20, 0), asks()), (String::new(), false));
    over();
    assert!(asks());
    assert_eq!((GoldPass::set(dir.d(), 10, 0), asks()), (String::new(), false));
    over();
    assert_eq!((asks(), GoldPass::skip(dir.d()), asks()), (true, String::new(), false));
    // The season after that.
    db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE profiles SET season_seen_ms = ?1", [db::now_ms() - 1]))).unwrap();
    assert!(asks());
}

#[test]
fn a_boost_lowers_the_next_upgrades_until_the_season_ends() {
    let dir = Dir::new("boosts");
    assert!(!GoldPass::set(dir.d(), 20, 0).is_empty() && dir.boosts() == (0, 0));
    dir.catalog(CATALOG, "e").unwrap();
    dir.import(&json!({
        "tag": "#P0Y8", "timestamp": db::now() - 60,
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 2 }],
        "heroes": [{ "data": 28000000, "lvl": 2, "timer": 2000 }, { "data": 28000001, "lvl": 2 }],
        "units": [{ "data": 4000001, "lvl": 1 }],
    }));
    let row = |search: &str| {
        let rows: Vec<Value> = serde_json::from_str(&Upgrades::choices(dir.d(), false)).unwrap();
        let row = rows.into_iter().find(|r| r["name"] == search).unwrap_or_else(|| panic!("{search}"));
        (row["id"].as_str().unwrap().to_owned(), row["cost"].as_i64().unwrap(), row["seconds"].as_i64().unwrap())
    };
    let part = |full: i64, off: i64| full * (100 - off) / 100;
    let timer = |name: &str| {
        let overview: Value = serde_json::from_str(&Overview::get(dir.d(), false)).unwrap();
        overview["timers"].as_array().unwrap().iter().find(|t| t["name"] == name).unwrap()["seconds"].as_i64().unwrap()
    };
    let (id, cost, seconds) = row("Archer Queen");
    let archer = row("Archer");
    let left = |d: &Dir| d.page(false, "army", "", "upgrading", ALL)["costs"].clone();
    let total = left(&dir);
    assert_eq!(timer("Barbarian King"), 3600);

    assert_eq!(GoldPass::set(dir.d(), 20, 10), "");
    assert_eq!(dir.boosts(), (20, 10));
    assert_eq!((row("Archer Queen").1, row("Archer Queen").2), (part(cost, 20), Boosts { builder: 20, ..Boosts::default() }.seconds(seconds, "hero", false)));
    assert_eq!(row("Archer").1, part(archer.1, 10));
    let path: Vec<Value> = serde_json::from_str(&Upgrades::path(dir.d(), id.clone())).unwrap();
    assert_eq!(path[0]["cost"], part(cost, 20));
    // What all levels still cost takes longer than a season, so it stays whole.
    assert_eq!(left(&dir), total);
    assert!(GoldPass::set(dir.d(), 25, 0).contains("boost") && dir.boosts() == (20, 10));

    // A running one shows how far it is of its boosted time (48 minutes are rounded down to 40), also when the boost is over.
    let short = row("Archer Queen").2;
    assert_ne!(Upgrades::start(dir.d(), id, short as u32), "null");
    assert_eq!((timer("Barbarian King"), timer("Archer Queen")), (2400, short));
    // The season has to end after the upgrade began, and both can be in the same millisecond.
    std::thread::sleep(std::time::Duration::from_millis(5));
    db::write(&dir.d(), |c| c.execute("UPDATE profiles SET boosts_until_ms = ?1", [db::now_ms() - 1])).unwrap();
    db::with(&dir.d(), |o| o.change(|_| Ok(()))).unwrap();
    assert_eq!((dir.boosts(), row("Archer").1), ((0, 0), archer.1));
    assert_eq!((timer("Barbarian King"), timer("Archer Queen")), (2400, short));

    // Another player has their own.
    assert_eq!(GoldPass::set(dir.d(), 20, 10), "");
    dir.import(&json!({ "tag": "#QQQ", "timestamp": db::now() - 60, "heroes": [{ "data": 28000001, "lvl": 2 }] }));
    assert_eq!(dir.boosts(), (0, 0));
}

#[test]
fn a_bad_catalogue_leaves_the_old_one() {
    let dir = Dir::new("catalog");
    assert_eq!(Catalog::status(dir.d()), "null");
    assert!(!db::write(&dir.d(), |c| catalog::mark_checked(c, 1)).unwrap());
    assert_eq!(dir.catalog(CATALOG, "\"one\""), Ok(19));
    let status = || serde_json::from_str::<Value>(&Catalog::status(dir.d())).unwrap();
    // The ETag keeps its quotes.
    assert_eq!((status()["items"].clone(), status()["etag"].clone()), (json!(19), json!("\"one\"")));
    assert!(dir.catalog("{\"version\":\"x\",\"items\":[]}", "\"two\"").is_err());
    assert_eq!(status()["etag"], "\"one\"");
    // A failure in the middle of the write leaves everything as it was.
    db::with(&dir.d(), |o| {
        o.conn.execute_batch(
            "CREATE TRIGGER fail BEFORE INSERT ON catalog_items WHEN new.data_id = 3
             BEGIN SELECT raise(ABORT, 'full'); END;",
        )
    })
    .unwrap();
    assert!(dir.catalog(CATALOG, "\"three\"").is_err());
    assert_eq!((status()["items"].clone(), status()["etag"].clone()), (json!(19), json!("\"one\"")));
    assert_eq!(dir.count("catalog_level_costs"), 43);
    assert!(db::write(&dir.d(), |c| catalog::mark_checked(c, 5000)).unwrap());
    assert_eq!((status()["checkedAt"].clone(), status()["items"].clone()), (json!(5), json!(19)));
}

#[test]
fn an_import_is_reviewed_then_saved_once() {
    let dir = Dir::new("import");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let export = export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 2, "timer": 7200 }, { "data": 1000999, "lvl": 1 }],
        "units": [{ "data": 4000000, "lvl": 1 }], "new_section": []
    }));
    let read: Value = serde_json::from_str(&review(&dir.d(), export.to_string()).unwrap()).unwrap();
    assert_eq!(dir.count("imports"), 0);
    assert_eq!((&read["tag"], &read["name"], &read["newProfile"]), (&json!("#P0Y8"), &json!("#P0Y8"), &json!(true)));
    assert_eq!((&read["townHall"], &read["hallArt"]), (&json!(14), &json!("town_hall/level_14.webp")));
    assert_eq!((&read["gains"], &read["finished"], &read["timers"][0]["queue"]), (&json!([]), &json!(0), &json!("builder")));
    assert_eq!(read["timers"][0]["name"], "Cannon");
    assert_eq!(read["timers"][0]["endsAt"], export["timestamp"].as_i64().unwrap() + 7200);
    assert_eq!(read["unknown"], json!([{ "type": "building", "dataId": 1000999 }]));
    assert_eq!(read["warnings"], json!(["1 unknown section was left out"]));

    let token = read["token"].as_u64().unwrap() as u32;
    save(&dir.d(), token).unwrap();
    assert_eq!((dir.count("profiles"), dir.count("imports"), dir.count("imported_entities"), dir.count("timers")), (1, 1, 4, 1));
    // The text is gone from memory, and the export is kept as it was.
    assert!(save(&dir.d(), token).is_err());
    let raw: String = db::with(&dir.d(), |o| o.conn.query_row("SELECT raw_json FROM imports", [], |r| r.get(0))).unwrap();
    assert_eq!(raw, export.to_string());

    let again = dir.import(&export);
    assert_eq!((&again["alreadySaved"], dir.count("imports"), dir.count("timers")), (&json!(true), 1, 1));
}

#[test]
fn a_review_says_which_levels_the_export_raises() {
    let dir = Dir::new("raises");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let at = |hours: i64, queen: i64, cannon: i64, troop: i64| {
        let mut e = export(json!({
            "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": cannon, "cnt": 2 }],
            "units": [{ "data": 4000000, "lvl": troop, "timer": 900000 }],
            "heroes": [{ "data": 28000001, "lvl": queen }],
        }));
        e["timestamp"] = json!(db::now() - hours * 3600);
        e
    };
    let review = |e: Value| -> Value { serde_json::from_str(&review(&dir.d(), e.to_string()).unwrap()).unwrap() };
    dir.import(&at(9, 1, 1, 1));
    let read = review(at(2, 3, 2, 1));
    let gains = |read: &Value| -> Vec<String> {
        let gain = |g: &Value| format!("{} {}>{} x{} {}", g["name"].as_str().unwrap(), g["from"], g["to"], g["copies"], g["builder"]);
        read["gains"].as_array().unwrap().iter().map(gain).collect()
    };
    // The hero first; both cannons went up together.
    assert_eq!(gains(&read), ["Archer Queen 1>3 x1 false", "Cannon 1>2 x2 false"]);
    assert_eq!(read["finished"], 3);
    assert!(read["gains"][1]["art"].as_str().unwrap().ends_with("level_2.webp"), "{read}");
    // The old picture too, which turns into the new one.
    assert!(read["gains"][1]["oldArt"].as_str().unwrap().ends_with("level_1.webp"), "{read}");
    assert_eq!(read["timers"][0]["queue"], "lab");
    // An older one goes into the history and raises nothing on screen, and neither does the same.
    for e in [at(20, 4, 4, 2), at(9, 1, 1, 1)] {
        let read = review(e);
        assert_eq!((&read["gains"], &read["finished"]), (&json!([]), &json!(0)));
    }
    // A hall comes before a hero, and walls count as one.
    let mut more = at(1, 2, 1, 1);
    more["buildings"] = json!([{ "data": 1000001, "lvl": 15 }, { "data": 1000008, "lvl": 1 }, { "data": 1000008, "lvl": 1 }]);
    more["buildings2"] = json!([{ "data": 1000034, "lvl": 9 }]);
    let read = review(more);
    assert_eq!(gains(&read), ["Town Hall 14>15 x1 false", "Archer Queen 1>2 x1 false"]);
    let walls = |level: i64| json!([{ "data": 1000001, "lvl": 14 }, { "data": 1000010, "lvl": level, "cnt": 40 }]);
    for (hours, level) in [(5, 1), (3, 2)] {
        let mut e = at(hours, 1, 1, 1);
        e["buildings"] = walls(level);
        if hours == 5 {
            dir.import(&e);
        } else {
            let read = review(e);
            assert_eq!((gains(&read), &read["finished"]), (vec!["Wall 1>2 x40 false".to_owned()], &json!(1)));
        }
    }
}

#[test]
fn a_failed_save_leaves_nothing_and_can_be_repeated() {
    let dir = Dir::new("atomic");
    let export = export(json!({ "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 2, "timer": 60 }] }));
    db::with(&dir.d(), |o| {
        o.conn.execute_batch("CREATE TRIGGER fail BEFORE INSERT ON timers BEGIN SELECT raise(ABORT, 'full'); END;")
    })
    .unwrap();
    let read: Value = serde_json::from_str(&review(&dir.d(), export.to_string()).unwrap()).unwrap();
    let token = read["token"].as_u64().unwrap() as u32;
    assert!(save(&dir.d(), token).unwrap_err().contains("Nothing was changed"));
    for table in ["profiles", "imports", "imported_entities", "timers"] {
        assert_eq!(dir.count(table), 0, "{table}");
    }
    assert_eq!(PlayerData::village(dir.d()), "null");
    db::with(&dir.d(), |o| o.conn.execute_batch("DROP TRIGGER fail")).unwrap();
    save(&dir.d(), token).unwrap();
    assert_eq!(dir.count("timers"), 1);
    // Discarding forgets a reviewed export.
    let read: Value = serde_json::from_str(&review(&dir.d(), export.to_string()).unwrap()).unwrap();
    PlayerData::discard();
    assert!(save(&dir.d(), read["token"].as_u64().unwrap() as u32).is_err());
}

#[test]
fn rows_follow_the_hall_the_facilities_and_the_queues() {
    let dir = Dir::new("rows");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    dir.import(&export(json!({
        "helpers": [{ "data": 93000000, "lvl": 1 }],
        "buildings": [
            { "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 3, "timer": 90000 }, { "data": 1000008, "lvl": 3, "cnt": 2 },
            { "data": 1000008, "lvl": 2 }, { "data": 1000008, "lvl": 4, "gear_up": 1 }, { "data": 1000008, "lvl": 4 },
            { "data": 1000007, "lvl": 2 }, { "data": 1000015, "lvl": 1 }, { "data": 1000010, "lvl": 3, "cnt": 5 },
            { "data": 1000010, "lvl": 1, "cnt": 20 }
        ],
        "units": [{ "data": 4000000, "lvl": 2 }, { "data": 4000001, "lvl": 1 }],
        "buildings2": [{ "data": 1000034, "lvl": 9 }, { "data": 1000040, "lvl": 1 }]
    })));
    // The hall allows level 4. Copies of one level share a row, but the running one has its own, and
    // numbers go from the highest level down.
    assert_eq!(brief(&dir.rows(false, "defenses", "")), [
        "Cannon #3 3>4/4 x1 running -",
        "Cannon 3>4/4 x2 available -",
        "Cannon #6 2>3/4 x1 available -",
        "Cannon 4>null/4 x2 max Max for Town Hall 14",
    ]);
    let defenses = dir.rows(false, "defenses", "");
    assert_eq!((&defenses[0]["cost"], &defenses[0]["seconds"], &defenses[0]["imported"]), (&json!(400), &json!(14400), &json!(true)));
    assert_eq!(defenses[0]["art"], "cannon/level_3.webp");
    assert_eq!((&defenses[1]["canStart"], &defenses[2]["canStart"]), (&json!(false), &json!(true)));
    assert!(defenses[1]["note"].as_str().unwrap().starts_with("To time one"));
    assert_eq!(brief(&dir.rows(false, "resources", "")), [
        "Town Hall 14>15/15 x1 available -",
        "Builder's Apprentice 1>null/null x1 helper -",
    ]);
    assert_eq!(brief(&dir.rows(false, "army", "")), [
        "Archer 1>2/2 x1 available -",
        "Barbarian 2>3/3 x1 locked Needs Laboratory level 3",
        "Laboratory 2>3/3 x1 available -",
    ]);
    assert_eq!(brief(&dir.rows(false, "walls", "")), ["Wall 1>2/3 x20 available -", "Wall 3>null/3 x5 max Max for Town Hall 14"]);
    assert_eq!(brief(&dir.rows(true, "defenses", "")), ["Double Cannon 1>2/2 x1 available -"]);
    assert_eq!(dir.rows(true, "defenses", "")[0]["resourceArt"], "resources/builder_gold.webp");
    assert_eq!(dir.rows(true, "defenses", "")[0]["resource"], "Builder gold");

    // A busy Laboratory holds the other troops back.
    let archer = dir.rows(false, "army", "archer")[0]["id"].as_str().unwrap().to_owned();
    assert!(dir.start(&archer).as_str().unwrap().starts_with('t'));
    let army = dir.rows(false, "army", "");
    assert_eq!((&army[0]["state"], &army[0]["imported"], &army[0]["next"]), (&json!("running"), &json!(false), &json!(2)));
    // A second start does nothing, and only the app's own timers can be removed.
    assert_eq!(dir.start(&archer), Value::Null);
    assert_eq!(dir.count("timers"), 2);
    assert_eq!(Upgrades::stop(dir.d(), defenses[0]["id"].as_str().unwrap().into()), "");
    assert_eq!(dir.count("timers"), 2);
    assert_eq!(Upgrades::stop(dir.d(), army[0]["id"].as_str().unwrap().into()), "");
    assert_eq!(dir.count("timers"), 1);
}

#[test]
fn a_busy_laboratory_queues_the_other_troops_and_finished_timers_do_not() {
    let dir = Dir::new("queue");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let army = |timer: i64| {
        json!({ "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }],
                "units": [{ "data": 4000000, "lvl": 2, "timer": timer }, { "data": 4000001, "lvl": 1 }] })
    };
    dir.import(&export(army(7200)));
    let archer = |rows: Vec<Value>| rows.into_iter().find(|r| r["name"] == "Archer").unwrap();
    let queued = archer(dir.rows(false, "army", ""));
    assert_eq!((&queued["state"], &queued["canStart"], &queued["cost"]), (&json!("queued"), &json!(false), &json!(20)));
    // An hour old with 60 seconds left then: it is over, so the Laboratory is free, and the troop waits for the next import.
    let mut later = export(army(60));
    later["timestamp"] = json!(db::now() - 3000);
    dir.import(&later);
    assert_eq!(archer(dir.rows(false, "army", ""))["state"], "available");
    assert_eq!(dir.rows(false, "army", "barbarian")[0]["state"], "ready");
}

#[test]
fn a_list_has_its_parts_its_queues_and_the_order_and_states_asked_for() {
    let dir = Dir::new("page");
    let mut catalog: Value = serde_json::from_str(CATALOG).unwrap();
    let levels: Vec<Value> = (1..=3)
        .map(|n| json!({ "level": n, "cost": n * 5, "resource": "Dark Elixir", "costs": [], "durationSeconds": 900, "requiredHallLevel": 14 }))
        .collect();
    catalog["items"].as_array_mut().unwrap().push(json!({
        "dataId": 73000000, "catalogId": "home:pet:owl", "type": "pet", "name": "Owl", "village": "home", "levels": levels
    }));
    dir.catalog(&catalog.to_string(), "\"one\"").unwrap();
    let village = |barbarian: i64, owl: bool| {
        export(json!({
            "helpers": [{ "data": 93000000, "lvl": 1 }],
            "buildings": [
                { "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }, { "data": 1000008, "lvl": 3, "timer": 20000 },
                { "data": 1000008, "lvl": 1 }, { "data": 1000008, "lvl": 2 }, { "data": 1000008, "lvl": 4 },
                { "data": 1000010, "lvl": 3, "cnt": 5 }, { "data": 1000010, "lvl": 1, "cnt": 20 }
            ],
            "units": [{ "data": 4000000, "lvl": 2, "timer": barbarian }, { "data": 4000001, "lvl": 2 }],
            "pets": if owl { json!([{ "data": 73000000, "lvl": 3 }]) } else { json!([]) }
        }))
    };
    dir.import(&village(7200, true));
    let levels = |sort: &str, show: &str| -> Vec<i64> {
        let page = dir.page(false, "defenses", "", sort, show);
        page["rows"].as_array().unwrap().iter().map(|r| r["level"].as_i64().unwrap()).collect()
    };
    assert_eq!(levels("upgrading", ALL), [3, 2, 1, 4]);
    // Two hours for level 2, three for level 3, over four are left of level 4; the maxed one has no time.
    assert_eq!(levels("time", ALL), [1, 2, 3, 4]);
    // The running one is paid for.
    assert_eq!(levels("cost", ALL), [1, 2, 4, 3]);
    assert_eq!(levels("name", ALL), [4, 3, 2, 1]);
    assert_eq!(levels("upgrading", "available"), [2, 1]);
    assert_eq!(levels("upgrading", "upgrading,maxed"), [3, 4]);
    assert!(levels("upgrading", "").is_empty());

    let army = dir.page(false, "army", "", "name", ALL);
    let parts = |page: &Value| -> Vec<String> {
        page["rows"].as_array().unwrap().iter().map(|r| format!("{} {}", r["section"].as_str().unwrap(), r["name"].as_str().unwrap())).collect()
    };
    assert_eq!(parts(&army), ["troops Archer", "troops Barbarian", "pets Owl", "armyBuildings Laboratory"]);
    let lab = &army["lab"]["timer"];
    assert_eq!((&lab["name"], &lab["from"], &lab["to"]), (&json!("Barbarian"), &json!(2), &json!(3)));
    assert_eq!((&army["pets"], &army["walls"]), (&json!({ "timer": null }), &Value::Null));
    assert_eq!(parts(&dir.page(false, "resources", "", "name", ALL)), ["resources Town Hall", "helpers Builder's Apprentice"]);
    assert_eq!(dir.page(true, "army", "", "name", ALL)["lab"], json!({ "timer": null }));

    // The walls count whatever shows, and keep their order.
    let walls = dir.page(false, "walls", "", "name", "maxed");
    assert_eq!((&walls["walls"], walls["rows"].as_array().unwrap().len()), (&json!({ "maxed": 5, "total": 25, "costs": [cost("Gold", "gold", 5000)] }), 1));
    assert_eq!(dir.page(false, "walls", "", "name", ALL)["rows"][0]["level"], 1);
    // A search has neither parts nor queues.
    let found = dir.page(false, "army", "a", "name", ALL);
    assert_eq!((&found["lab"], &found["pets"], &found["walls"]), (&Value::Null, &Value::Null, &Value::Null));

    let mut later = village(60, false);
    later["timestamp"] = json!(db::now() - 3000);
    dir.import(&later);
    let army = dir.page(false, "army", "", "name", ALL);
    assert_eq!((&army["lab"], &army["pets"]), (&json!({ "timer": null }), &Value::Null));
}

#[test]
fn the_army_has_a_part_for_each_kind_of_unit() {
    let dir = Dir::new("army");
    let mut catalog: Value = serde_json::from_str(CATALOG).unwrap();
    // The game data calls a siege machine a troop.
    for (id, kind, name, resource) in [
        (4000010, "troop", "Minion", "Dark Elixir"),
        (4000051, "troop", "Wall Wrecker", "Elixir"),
        (26000000, "spell", "Lightning Spell", "Elixir"),
        (26000009, "spell", "Poison Spell", "Dark Elixir"),
    ] {
        let levels: Vec<Value> = (1..=2)
            .map(|n| json!({ "level": n, "cost": 5, "resource": resource, "costs": [], "durationSeconds": 900, "requiredHallLevel": 1 }))
            .collect();
        catalog["items"].as_array_mut().unwrap().push(json!({
            "dataId": id, "catalogId": format!("home:{kind}:{id}"), "type": kind, "name": name, "village": "home", "levels": levels
        }));
    }
    dir.catalog(&catalog.to_string(), "\"one\"").unwrap();
    dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }],
        "units": [{ "data": 4000010, "lvl": 2 }, { "data": 4000000, "lvl": 2 }],
        "siege_machines": [{ "data": 4000051, "lvl": 1 }],
        "spells": [{ "data": 26000009, "lvl": 1 }, { "data": 26000000, "lvl": 1 }]
    })));
    let army = dir.rows(false, "army", "");
    let parts: Vec<(&str, &str)> =
        army.iter().map(|r| (r["section"].as_str().unwrap(), r["name"].as_str().unwrap())).collect();
    assert_eq!(parts, [
        ("troops", "Barbarian"),
        ("darkTroops", "Minion"),
        ("spells", "Lightning Spell"),
        ("spells", "Poison Spell"),
        ("sieges", "Wall Wrecker"),
        ("armyBuildings", "Laboratory"),
    ]);
    // A siege machine still takes the Laboratory.
    let wrecker = army[4]["id"].as_str().unwrap();
    assert!(dir.start(wrecker).as_str().unwrap().starts_with('t'));
    assert_eq!(dir.page(false, "army", "", "name", ALL)["lab"]["timer"]["name"], "Wall Wrecker");
    let timer = dir.rows(false, "army", "wrecker")[0]["timer"].as_i64().unwrap() as u32;
    assert_eq!(Reminders::place(dir.d(), timer), r##"{"tag":"#P0Y8","builder":false}"##);
    assert_eq!(Reminders::place(dir.d(), timer + 1), "null");
}

#[test]
fn an_import_with_huts_says_how_many_builders_there_are() {
    let dir = Dir::new("builders");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let mut age = 100;
    let mut builders = |buildings: Value, buildings2: Value| -> (Value, Value) {
        let mut e = export(json!({ "buildings": buildings, "buildings2": buildings2 }));
        age -= 1;
        e["timestamp"] = json!(db::now() - age);
        dir.import(&e);
        let home: Value = serde_json::from_str(&super::Overview::get(dir.d(), false)).unwrap();
        (home["builders"]["total"].clone(), home["builders"]["ask"].clone())
    };
    let hall = json!({ "data": 1000001, "lvl": 14 });
    let huts = json!({ "data": 1000015, "lvl": 1, "cnt": 3 });
    assert_eq!(builders(json!([hall]), json!([])), (Value::Null, json!(true)));
    assert_eq!(super::Overview::set_builders(dir.d(), 6), "");
    // The huts count, whatever the player said before; one that is upgraded still has its builder.
    assert_eq!(builders(json!([hall, huts]), json!([])), (json!(3), json!(false)));
    let upgraded = json!({ "data": 1000015, "lvl": 2, "timer": 900 });
    let all = json!([hall, huts, upgraded, { "data": 1000015, "lvl": 4 }]);
    assert_eq!(builders(all.clone(), json!([{ "data": 1000065, "lvl": 4 }])), (json!(5), json!(false)));
    // B.O.B comes with the last level of his control, or is there in a hut of his own.
    assert_eq!(builders(all, json!([{ "data": 1000065, "lvl": 5 }])), (json!(6), json!(false)));
    assert_eq!(builders(json!([hall, huts, { "data": 1000064, "lvl": 1 }]), json!([{ "data": 1000065, "lvl": 5 }])), (json!(4), json!(false)));
}

#[test]
fn the_newest_export_shows_and_replaces_a_timer_started_here() {
    let dir = Dir::new("newest");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let cannon = |hours: i64, level: i64, timer: i64| {
        let mut e = export(json!({ "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": level, "timer": timer }] }));
        e["timestamp"] = json!(db::now() - hours * 3600);
        e
    };
    dir.import(&cannon(5, 3, 0));
    let id = dir.rows(false, "defenses", "")[0]["id"].as_str().unwrap().to_owned();
    assert!(dir.start(&id).is_string());
    // An older export is kept, and does not take over.
    let old = dir.import(&cannon(50, 1, 0));
    assert_eq!(old["older"], true);
    assert_eq!((dir.count("imports"), &dir.rows(false, "defenses", "")[0]["level"]), (2, &json!(3)));
    assert_eq!(dir.rows(false, "defenses", "")[0]["imported"], false);
    // The new export has the same upgrade: one timer is left, the import's.
    dir.import(&cannon(1, 3, 14000));
    assert_eq!((dir.count("imports"), dir.count("timers")), (3, 1));
    assert_eq!(dir.rows(false, "defenses", "")[0]["imported"], true);
    // Another profile takes over, with its own name.
    let mut other = cannon(9, 2, 0);
    other["tag"] = json!("#28PYLQGRJ");
    other["name"] = json!("Test Chief");
    dir.import(&other);
    let village: Value = serde_json::from_str(&PlayerData::village(dir.d())).unwrap();
    assert_eq!((&village["name"], &village["townHall"]), (&json!("Test Chief"), &json!(14)));
    assert_eq!(dir.rows(false, "defenses", "")[0]["level"], 2);
}

#[test]
fn a_finished_upgrade_is_not_offered_again_and_goes_with_the_next_import() {
    let dir = Dir::new("finished");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    // Exported `hours` ago: one cannon that may have a timer, and two others.
    let import = |hours: i64, cannon: Value, others: i64| {
        let mut e = export(json!({ "buildings": [{ "data": 1000001, "lvl": 14 }, cannon, { "data": 1000008, "lvl": 1, "cnt": others }] }));
        e["timestamp"] = json!(db::now() - hours * 3600);
        dir.import(&e);
    };
    let rows = || brief(&dir.rows(false, "defenses", ""));
    let overview = || -> Value { serde_json::from_str(&Overview::get(dir.d(), false)).unwrap() };
    let over = || {
        db::with(&dir.d(), |o| {
            o.change(|c| c.execute("UPDATE timers SET ends_ms = ?1 WHERE import_id IS NULL", [db::now_ms() - 1000]))
        })
        .unwrap();
    };
    // The timer came with the export and is over.
    import(9, json!({ "data": 1000008, "lvl": 2, "timer": 3600 }), 1);
    assert_eq!(rows(), ["Cannon #1 2>3/4 x1 ready -", "Cannon #2 1>2/4 x1 available -"]);
    let ready = dir.rows(false, "defenses", "")[0].clone();
    assert_eq!((&ready["canStart"], dir.start(ready["id"].as_str().unwrap())), (&json!(false), Value::Null));
    let next = overview()["categories"][0]["next"].clone();
    assert_eq!(next.as_array().unwrap().iter().map(|r| r["level"].as_i64().unwrap()).collect::<Vec<_>>(), [1]);

    // One started here: it stays paid once it is over, and the other cannon can still start.
    import(8, json!({ "data": 1000008, "lvl": 4 }), 1);
    let left = || overview()["categories"][0]["costs"].clone();
    let before = left();
    dir.start(dir.rows(false, "defenses", "")[0]["id"].as_str().unwrap());
    let paid = left();
    assert_ne!(before, paid);
    over();
    assert_eq!((left(), &rows()[0]), (paid, &"Cannon #2 1>2/4 x1 ready -".to_owned()));
    assert_eq!(overview()["timers"].as_array().unwrap().len(), 1);

    // An export from after its end says what became of it, also when another cannon has the old level.
    import(0, json!({ "data": 1000008, "lvl": 2 }), 1);
    assert_eq!(rows(), ["Cannon #1 2>3/4 x1 available -", "Cannon #2 1>2/4 x1 available -"]);
    assert_eq!(overview()["timers"], json!([]));
    // The history keeps its time.
    let history = db::read(&dir.d(), history::list).unwrap();
    assert!(serde_json::to_value(&history).unwrap().as_array().unwrap().iter().any(|e| e["name"] == "Cannon" && e["timed"] == true));
}

#[test]
fn without_game_data_an_import_waits_for_it() {
    let dir = Dir::new("offline");
    let read = dir.import(&export(json!({ "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 2, "timer": 7200 }] })));
    assert_eq!((&read["catalogReady"], &read["timers"][0]["name"]), (&json!(false), &json!("Building")));
    let village = || serde_json::from_str::<Value>(&PlayerData::village(dir.d())).unwrap();
    assert_eq!((&village()["catalogReady"], village()["unresolved"].as_array().unwrap().len()), (&json!(false), 2));
    assert!(dir.rows(false, "defenses", "").is_empty());
    dir.catalog(CATALOG, "\"one\"").unwrap();
    assert_eq!(village()["unresolved"], json!([]));
    assert_eq!(dir.rows(false, "defenses", "").len(), 1);
}

#[test]
fn only_what_a_page_would_show_counts_as_missing() {
    let dir = Dir::new("missing");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let read = dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1999999, "lvl": 1 }],
        "obstacles": [{ "data": 8999999, "cnt": 2 }],
    })));
    assert_eq!(read["unknown"], json!([{ "type": "building", "dataId": 1999999 }]));
    let village: Value = serde_json::from_str(&PlayerData::village(dir.d())).unwrap();
    assert_eq!(village["unresolved"], json!([{ "type": "building", "dataId": 1999999, "builder": false }]));
}

#[test]
fn guardians_stand_after_the_defenses_and_take_a_builder() {
    let dir = Dir::new("guardians");
    let mut catalog: Value = serde_json::from_str(CATALOG).unwrap();
    let levels: Vec<Value> = (1..=3)
        .map(|n| json!({ "level": n, "cost": n * 5, "resource": "Elixir", "costs": [], "durationSeconds": 900, "requiredHallLevel": 14 }))
        .collect();
    let items = catalog["items"].as_array_mut().unwrap();
    items.push(json!({
        "dataId": 107000000, "catalogId": "home:guardian:longshot", "type": "guardian", "name": "Longshot", "village": "home", "levels": levels
    }));
    items.push(json!({
        "dataId": 1000106, "catalogId": "home:building:squad_barracks", "type": "building", "name": "Squad Barracks", "village": "home", "levels": levels
    }));
    dir.catalog(&catalog.to_string(), "\"one\"").unwrap();
    let village = |guardians: Value| {
        export(json!({
            "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 1 }, { "data": 1000106, "lvl": 1 }],
            "guardians": guardians
        }))
    };
    let defenses = |dir: &Dir| {
        let overview: Value = serde_json::from_str(&super::Overview::get(dir.d(), false)).unwrap();
        overview["categories"].as_array().unwrap().iter().find(|c| c["id"] == "defenses").unwrap().clone()
    };
    let mut earlier = village(json!([]));
    earlier["timestamp"] = json!(db::now() - 7200);
    dir.import(&earlier);
    let before = defenses(&dir);

    let read = dir.import(&village(json!([{ "data": 107000000, "lvl": 1, "timer": 7200 }])));
    assert_eq!(read["unknown"], json!([]));
    assert_eq!(read["timers"][0]["queue"], "builder");
    let rows = dir.rows(false, "defenses", "");
    let shown: Vec<_> = rows.iter().map(|r| (r["name"].as_str().unwrap(), r["section"].as_str().unwrap())).collect();
    assert_eq!(shown, [("Cannon", "defenses"), ("Longshot", "guardians")]);
    assert_eq!((&rows[1]["state"], &rows[1]["next"], &rows[1]["usesBuilder"]), (&json!("running"), &json!(2), &json!(true)));
    assert_eq!(plan(&dir), ["60: A builder is free, Longshot is finished."]);
    // It counts to the progress of the defenses.
    let after = defenses(&dir);
    let grown = |key: &str| after[key].as_i64().unwrap() - before[key].as_i64().unwrap();
    assert_eq!((grown("current"), grown("maximum"), grown("running")), (1, 3, 1));

    let army = dir.rows(false, "army", "squad");
    assert_eq!(army[0]["name"], "Squad Barracks");
    assert!(dir.rows(false, "army", "").iter().any(|r| r["name"] == "Squad Barracks" && r["section"] == "armyBuildings"));
}

#[test]
fn an_update_put_off_is_remembered() {
    let dir = Dir::new("later");
    assert_eq!(Settings::later(dir.d()), "");
    assert_eq!(Settings::set_later(dir.d(), "1.2.0".into()), "");
    assert_eq!(Settings::later(dir.d()), "1.2.0");
}

/// `CATALOG_JSON=<file> cargo test --release -- --ignored --nocapture times`, with a downloaded catalogue.
#[test]
#[ignore = "measures; needs a downloaded catalogue"]
fn times_a_large_village() {
    let body = std::fs::read_to_string(std::env::var("CATALOG_JSON").unwrap()).unwrap();
    let dir = Dir::new("times");
    let ms = |at: std::time::Instant| at.elapsed().as_secs_f64() * 1000.0;
    let at = std::time::Instant::now();
    println!("catalogue: {} items in {:.1} ms", dir.catalog(&body, "\"x\"").unwrap(), ms(at));
    let items: Value = serde_json::from_str(&body).unwrap();
    let mut sections = json!({});
    for item in items["items"].as_array().unwrap().iter().filter(|i| !i["levels"].as_array().unwrap().is_empty()) {
        let kind = item["type"].as_str().unwrap();
        let Some(section) = (match kind {
            "building" => Some("buildings"),
            "trap" => Some("traps"),
            "troop" => Some("units"),
            "spell" => Some("spells"),
            "hero" => Some("heroes"),
            "pet" => Some("pets"),
            "equipment" => Some("equipment"),
            _ => None,
        }) else {
            continue;
        };
        let section = if item["village"] == "builder" { format!("{section}2") } else { section.to_owned() };
        let list = sections.as_object_mut().unwrap().entry(section).or_insert(json!([])).as_array_mut().unwrap();
        for n in 0..if kind == "building" || kind == "trap" { 6 } else { 1 } {
            list.push(json!({ "data": item["dataId"], "lvl": 1 + n, "cnt": 1 + n, "timer": if n == 0 && kind == "building" { 9000 } else { 0 } }));
        }
    }
    let export = export(sections).to_string();
    let at = std::time::Instant::now();
    let read: Value = serde_json::from_str(&review(&dir.d(), export.clone()).unwrap()).unwrap();
    println!("review: {} KB in {:.1} ms", export.len() / 1024, ms(at));
    let at = std::time::Instant::now();
    save(&dir.d(), read["token"].as_u64().unwrap() as u32).unwrap();
    println!("save: {} records in {:.1} ms", dir.count("imported_entities"), ms(at));
    db::with(&dir.d(), |o| o.change(|_| Ok(()))).unwrap();
    for tab in ["defenses", "army", "traps"] {
        let at = std::time::Instant::now();
        let rows = dir.rows(false, tab, "").len();
        println!("list {tab}: {rows} rows in {:.1} ms", ms(at));
    }
}

/// Each planned notification as "minutes from now: title, body".
fn plan(dir: &Dir) -> Vec<String> {
    let plan: Vec<Value> = serde_json::from_str(&Reminders::plan(dir.d())).unwrap();
    plan.iter()
        .map(|a| {
            let minutes = (a["at"].as_i64().unwrap() - db::now_ms() + 30_000).div_euclid(60_000);
            format!("{minutes}: {}, {}", a["title"].as_str().unwrap(), a["body"].as_str().unwrap())
        })
        .collect()
}

#[test]
fn a_reminder_is_off_until_turned_on_and_each_deadline_has_one_alert() {
    let dir = Dir::new("remind");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    // An hour old: ends in 2 hours, in 1 hour, and half an hour and two hours ago.
    dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 2, "timer": 10800 },
                      { "data": 1000008, "lvl": 3, "timer": 1800 }],
        "units": [{ "data": 4000000, "lvl": 2, "timer": 7200 }],
    })));
    // Without a reminder it says who is free. The late one may be on its way.
    let builder = |m: i64| format!("{m}: A builder is free, Cannon is finished.");
    let laboratory = || "60: The Laboratory is free, Barbarian is finished.".to_owned();
    assert_eq!(plan(&dir), [builder(-30), laboratory(), builder(120)]);
    let timer = |name: &str| {
        let row = dir.rows(false, "", name).into_iter().find(|r| r["state"] == "running").unwrap();
        assert_eq!(row["reminder"], false);
        row["timer"].as_u64().unwrap() as u32
    };
    let (cannon, troop) = (timer("cannon"), timer("barbarian"));
    for id in [cannon, troop] {
        assert_eq!(Reminders::set(dir.d(), id, true), "");
    }
    assert_eq!(plan(&dir), [
        builder(-30),
        "60: Upgrade complete, Barbarian is ready.".into(),
        "120: Upgrade complete, Cannon is ready.".into()
    ]);
    // "Timer finished" off: both still free somebody.
    assert_eq!(Reminders::set_switch(dir.d(), "timer_finished".into(), false), "");
    assert_eq!(plan(&dir), [builder(-30), laboratory(), builder(120)]);
    assert_eq!(Reminders::set_switch(dir.d(), "lab_free".into(), false), "");
    assert_eq!(plan(&dir), [builder(-30), builder(120)]);
    assert_eq!(Reminders::set_switch(dir.d(), "builder_free".into(), false), "");
    assert_eq!(plan(&dir), [""; 0]);
    assert_eq!(Reminders::switches(dir.d()), r#"{"timerFinished":false,"builderFree":false,"labFree":false,"clockTower":true}"#);
}

#[test]
fn the_clock_tower_says_when_it_is_ready() {
    let dir = Dir::new("clock");
    dir.catalog(CATALOG, "e").unwrap();
    let village = |ago: i64, boosts: Value| json!({
        "tag": "#P0Y8", "timestamp": db::now() - ago, "boosts": boosts, "buildings2": [{ "data": 1000034, "lvl": 9 }],
    });
    dir.import(&village(3600, json!({ "clocktower_cooldown": 7200 })));
    assert_eq!(plan(&dir), ["60: The Clock Tower is ready, You can use it again in the Builder Base."]);
    assert!(dir.overview(true)["clockTower"]["readyAt"].as_i64().unwrap() - db::now() > 3500);
    assert_eq!(dir.overview(false)["clockTower"], Value::Null);
    // A press leads to the Builder Base of that player.
    let id = serde_json::from_str::<Value>(&Reminders::plan(dir.d())).unwrap()[0]["id"].as_u64().unwrap() as u32;
    assert_eq!(Reminders::place(dir.d(), id), r##"{"tag":"#P0Y8","builder":true}"##);
    assert_eq!(Reminders::set_switch(dir.d(), "clock_tower".into(), false), "");
    assert_eq!(plan(&dir), [""; 0]);
    assert_eq!(Reminders::set_switch(dir.d(), "clock_tower".into(), true), "");
    // Only the newest import counts.
    dir.import(&village(60, json!({ "clocktower_cooldown": 0 })));
    assert_eq!((plan(&dir), &dir.overview(true)["clockTower"]), (vec![], &Value::Null));
}

#[test]
fn a_timer_of_a_part_is_not_one_of_its_building() {
    let dir = Dir::new("parts");
    dir.catalog(CATALOG, "e").unwrap();
    let village = |ago: i64| json!({
        "tag": "#P0Y8", "timestamp": db::now() - ago,
        "buildings": [{ "data": 1000001, "lvl": 14, "weapon": 2, "timer": 90_000 - ago }, { "data": 1000008, "lvl": 5, "timer": 80_000 - ago },
                      { "data": 1000097, "types": [{ "data": 103000000, "modules": [{ "data": 102000000, "lvl": 3, "timer": 70_000 - ago }] }] }],
    });
    dir.import(&village(600));
    let timers = || {
        let shown = dir.overview(false);
        assert_eq!(shown["builders"]["busy"], 3);
        let of = |t: &Value| format!("{} {}>{}", t["title"].as_str().unwrap(), t["from"], t["to"]);
        shown["timers"].as_array().unwrap().iter().map(of).collect::<Vec<_>>()
    };
    assert_eq!(timers(), ["Crafted defense null>null", "Cannon supercharge null>null", "Town Hall weapon 2>3"]);
    let hall = dir.rows(false, "resources", "town hall").remove(0);
    assert_ne!(hall["state"], "running");
    assert_eq!(dir.rows(false, "defenses", "cannon")[0]["next"], Value::Null);
    // Its reminder goes along into the next import.
    let id = dir.overview(false)["timers"][2]["id"].as_u64().unwrap() as u32;
    assert_eq!(Reminders::set(dir.d(), id, true), "");
    dir.import(&village(60));
    let on: Vec<_> = dir.overview(false)["timers"].as_array().unwrap().iter().map(|t| t["reminder"] == true).collect();
    assert_eq!((timers().len(), on), (3, vec![false, false, true]));
}

#[test]
fn two_imports_show_a_boost_that_is_not_set() {
    let guess = |name: &str, seconds: i64, left: i64, more: Value, hours: i64| {
        let dir = Dir::new(name);
        dir.catalog(CATALOG, "e").unwrap();
        db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE catalog_levels SET seconds = ?1", [seconds]))).unwrap();
        let village = |ago: i64, timer: Value| {
            let mut cannon = json!({ "data": 1000008, "lvl": 2 });
            cannon.as_object_mut().unwrap().extend(timer.as_object().unwrap().clone());
            let mut village = json!({ "tag": "#P0Y8", "timestamp": db::now() - ago, "buildings": [{ "data": 1000001, "lvl": 14 }, cannon] });
            village.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            village
        };
        dir.import(&village(60 + hours * 3600, json!({})));
        dir.import(&village(60, json!({ "timer": left })));
        let of = || serde_json::from_str::<Value>(&GoldPass::get(dir.d())).unwrap()["guess"].clone();
        let found = of();
        if !found.is_null() {
            assert_eq!((GoldPass::skip(dir.d()), of()), (String::new(), Value::Null));
        }
        found
    };
    let day = 86_400;
    // In the first hours of a season the older import is from the one before, which says nothing.
    if season_end(db::now_ms() - 30 * 3_600_000) != season_end(db::now_ms()) {
        return;
    }
    // Ten days that began within two hours: eight of them are left with 20 %, 8.5 with 15 %.
    assert_eq!(guess("guess-20", 10 * day, 8 * day - 3600, json!({}), 2), json!({ "builder": 20, "research": 0 }));
    assert_eq!(guess("guess-15", 10 * day, 8 * day + day / 2 - 3600, json!({}), 2), json!({ "builder": 15, "research": 0 }));
    // The whole time, one that helpers can have made shorter, a potion, and imports that lie too far apart.
    assert_eq!(guess("guess-full", 10 * day, 10 * day - 3600, json!({}), 2), Value::Null);
    assert_eq!(guess("guess-short", 2 * day, 2 * day * 8 / 10 - 1800, json!({}), 2), Value::Null);
    assert_eq!(guess("guess-potion", 10 * day, 8 * day - 3600, json!({ "boosts": { "builder_boost": 600 } }), 2), Value::Null);
    assert_eq!(guess("guess-far", 10 * day, 8 * day - 3600, json!({}), 26), Value::Null);
}

#[test]
fn a_reminder_follows_its_upgrade_into_the_next_export() {
    let dir = Dir::new("remind-import");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    assert_eq!(Reminders::set_switch(dir.d(), "builder_free".into(), false), "");
    let at = |hours: i64, first: i64, second: i64, troop: Value| {
        let mut export = export(json!({
            "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 },
                          { "data": 1000008, "lvl": 2, "timer": first },
                          { "data": 1000008, "lvl": 2, "timer": second }],
            "units": [troop],
        }));
        export["timestamp"] = json!(db::now() - hours * 3600);
        export
    };
    // Two cannons go from 2 to 3; the later one has the reminder. The troop's timer is started here.
    dir.import(&at(2, 5 * 3600, 9 * 3600, json!({ "data": 4000000, "lvl": 1 })));
    let running = |name: &str| -> Vec<Value> {
        dir.rows(false, "", name).into_iter().filter(|r| r["state"] == "running").collect()
    };
    assert_eq!(Reminders::set(dir.d(), running("cannon")[1]["timer"].as_u64().unwrap() as u32, true), "");
    let troop = dir.rows(false, "army", "barbarian")[0]["id"].as_str().unwrap().to_owned();
    assert!(dir.start(&troop).is_string());
    assert_eq!(Reminders::set(dir.d(), running("barbarian")[0]["timer"].as_u64().unwrap() as u32, true), "");

    // An hour later, with the cannons the other way round and the troop's timer from the game.
    dir.import(&at(1, 8 * 3600, 4 * 3600, json!({ "data": 4000000, "lvl": 1, "timer": 7200 })));
    let reminders = |name: &str| running(name).iter().map(|r| r["reminder"].as_bool().unwrap()).collect::<Vec<_>>();
    assert_eq!((reminders("cannon"), reminders("barbarian")), (vec![false, true], vec![true]));
    // Only the newest export's timers count, each once.
    assert_eq!(plan(&dir), ["60: Upgrade complete, Barbarian is ready.", "420: Upgrade complete, Cannon is ready."]);
}

#[test]
fn the_overview_counts_builders_timers_and_the_levels_of_this_hall() {
    let dir = Dir::new("overview");
    assert_eq!(super::Overview::get(dir.d(), false), "null");
    // With a spell, a copy of the Barbarian: it counts to the army with the troops.
    let mut catalog: Value = serde_json::from_str(CATALOG).unwrap();
    let items = catalog["items"].as_array_mut().unwrap();
    let mut spell = items.iter().find(|i| i["dataId"] == 4000000).unwrap().clone();
    (spell["dataId"], spell["type"]) = (json!(26000000), json!("spell"));
    (spell["name"], spell["catalogId"]) = (json!("Healing Spell"), json!("home:spell:healing_spell"));
    items.push(spell);
    dir.catalog(&catalog.to_string(), "\"one\"").unwrap();
    // An hour old: one cannon ends in an hour and one ended half an hour ago; the Laboratory is no builder.
    dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }, { "data": 1000008, "lvl": 3, "timer": 7200 },
                      { "data": 1000008, "lvl": 1, "timer": 1800 }, { "data": 1000008, "lvl": 4 }],
        "units": [{ "data": 4000000, "lvl": 2, "timer": 9000 }, { "data": 4000001, "lvl": 1 }],
        "spells": [{ "data": 26000000, "lvl": 1 }],
        "buildings2": [{ "data": 1000034, "lvl": 9 }, { "data": 1000040, "lvl": 1, "timer": 7200 }],
    })));
    let get = |builder| -> Value { serde_json::from_str(&super::Overview::get(dir.d(), builder)).unwrap() };
    let home = get(false);
    assert_eq!((&home["hall"], &home["stats"]), (&json!(14), &Value::Null));
    assert_eq!((&home["builders"]["busy"], &home["builders"]["total"]), (&json!(1), &Value::Null));
    let timers: Vec<String> = home["timers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| format!("{} {}>{}", t["title"].as_str().unwrap(), t["from"], t["to"]))
        .collect();
    assert_eq!(timers, ["Cannon #3 1>2", "Cannon #2 3>4", "Lab · Barbarian 2>3"]);
    // Town Hall 14 allows cannons of level 4: 3 + 1 + 4 of 12 levels, with 4 h, and 2 + 3 + 4 h left.
    let category = |at: usize| {
        let mut category = home["categories"][at].clone();
        let next = category["next"].as_array().unwrap().iter().map(|r| format!("{} {}>{}", r["name"].as_str().unwrap(), r["level"], r["next"]));
        category["next"] = next.collect();
        category
    };
    // The shortest upgrades that aren't running, each item once. One cannon runs, one is over and one is at its maximum.
    assert_eq!(
        category(0),
        json!({ "id": "defenses", "current": 8, "maximum": 12, "percent": 66, "running": 1, "daysLeft": 1, "costs": [cost("Gold", "gold", 700)], "next": [], "locks": [] })
    );
    // They wait for the Laboratory, which the Barbarian keeps busy.
    assert_eq!(
        category(1),
        json!({ "id": "army", "current": 4, "maximum": 8, "percent": 50, "running": 1, "daysLeft": null, "costs": [cost("Elixir", "elixir", 70)], "next": ["Archer 1>2", "Healing Spell 1>2"], "locks": [] })
    );
    // Running upgrades are paid, and so is the cannon that is over: one to level 4 is left, by way of 3.
    // The Upgrades screen says the same, whatever its filter shows, and nothing in a search.
    let progress = |tab: &str, search: &str, show: &str| dir.page(false, tab, search, "upgrading", show)["progress"].clone();
    assert_eq!(progress("defenses", "", "maxed"), json!({ "percent": 66, "left": 4, "days": 1, "worker": "Builder", "costs": [cost("Gold", "gold", 700)] }));
    assert_eq!(progress("army", "", ALL), json!({ "percent": 50, "left": 4, "days": 1, "worker": "Lab", "costs": [cost("Elixir", "elixir", 70)] }));
    assert_eq!((progress("traps", "", ALL), progress("defenses", "cannon", ALL)), (Value::Null, Value::Null));
    assert_eq!(dir.page(true, "defenses", "", "upgrading", ALL)["progress"]["worker"], "Builder");
    let sum = |key: &str| home["categories"].as_array().unwrap().iter().map(|c| c[key].as_i64().unwrap()).sum::<i64>();
    assert_eq!(home["percent"], sum("current") * 100 / sum("maximum"));

    // The import lists none, so the builders are the player's to say, and stay unknown in the Builder Base.
    assert_eq!(super::Overview::set_builders(dir.d(), 5), "");
    assert_eq!(get(false)["builders"]["total"], 5);
    let builder = get(true);
    assert_eq!((&builder["hall"], &builder["builders"]["total"]), (&json!(9), &Value::Null));
    assert_eq!((&builder["builders"]["busy"], &builder["timers"][0]["name"]), (&json!(1), &json!("Double Cannon")));

    // Official stats of the newest snapshot; a clan war needs a clan.
    db::with(&dir.d(), |o| {
        o.conn.execute_batch(
            "INSERT INTO official_snapshots (tag, fetched_ms, hash, name, experience, town_hall, builder_hall, trophies,
                best_trophies, builder_trophies, war_stars, attack_wins, defense_wins, war_opted_in, capital_contributions)
             VALUES ('#P0Y8', 1000, 'a', 'A', 1, 14, 9, 10, 20, 30, 40, 0, 0, 1, 50),
                    ('#P0Y8', 2000, 'b', 'A', 1, 14, 9, 11, 21, 31, 41, 0, 0, 1, 51);",
        )
    })
    .unwrap();
    let stats = get(false)["stats"].clone();
    assert_eq!((&stats["updatedAt"], &stats["trophies"], &stats["warOptedIn"]), (&json!(2), &json!(11), &Value::Null));
    let stats = get(true)["stats"].clone();
    assert_eq!((&stats["trophies"], &stats["warStars"], &stats["bestTrophies"]), (&json!(31), &Value::Null, &Value::Null));

    // A league has the picture of its troop, if there is one.
    for (league, troop) in [
        ("Barbarian League 4", json!("barbarian")),
        ("P.E.K.K.A League 22", json!("pekka")),
        ("Titan League 25", json!("electro_titan")),
        ("Electro League 31", json!("electro_dragon")),
        ("Skeleton League 1", Value::Null),
        ("Legend League", Value::Null),
    ] {
        db::with(&dir.d(), |o| o.conn.execute("UPDATE official_snapshots SET league_name = ?1, league_icon = 'https://icon'", [league])).unwrap();
        let picture = troop.as_str().map_or(Value::Null, |t| json!(format!("troops/{t}/portrait.webp")));
        let stats = get(false)["stats"].clone();
        assert_eq!((&stats["league"], &stats["picture"], &stats["leagueIcon"]), (&json!(league), &picture, &json!("https://icon")));
    }
}

#[test]
fn the_widget_knows_ahead_when_builders_are_free() {
    let dir = Dir::new("widget");
    let widget = || -> Value { serde_json::from_str(&super::Overview::widget(dir.d())).unwrap() };
    assert_eq!(widget(), Value::Null);
    dir.catalog(CATALOG, "\"one\"").unwrap();
    // An hour old: one cannon was done half an hour ago, two end in one and in two hours, and the Laboratory in between.
    dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }, { "data": 1000008, "lvl": 1, "timer": 1800 },
                      { "data": 1000008, "lvl": 3, "timer": 7200 }, { "data": 1000008, "lvl": 2, "timer": 10800 }],
        "units": [{ "data": 4000000, "lvl": 2, "timer": 9000 }],
        "buildings2": [{ "data": 1000034, "lvl": 9 }, { "data": 1000040, "lvl": 1, "timer": 8000 }],
    })));
    let plan = widget();
    let timers = plan["timers"].as_array().unwrap();
    let titles: Vec<_> = timers.iter().map(|t| t["title"].as_str().unwrap().split(" #").next().unwrap()).collect();
    assert_eq!(titles, ["Cannon", "Cannon", "Double Cannon", "Lab · Barbarian", "Cannon"]);
    assert_eq!((&timers[1]["from"], &timers[1]["to"], timers[1]["art"].is_string()), (&json!(3), &json!(4), true));
    // Neither the Laboratory nor the Builder Base takes a builder of the Home Village.
    let busy = |plan: &Value| -> Vec<(i64, i64)> {
        let steps = plan["builders"]["busy"].as_array().unwrap();
        steps.iter().map(|s| (s["until"].as_i64().unwrap(), s["count"].as_i64().unwrap())).collect()
    };
    let end = |at: usize| timers[at]["endsAt"].as_i64().unwrap();
    assert_eq!((&plan["builders"]["total"], busy(&plan)), (&Value::Null, vec![(end(1), 2), (end(4), 1)]));

    // Two timers of one builder keep only that one busy, until the later ends.
    db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE timers SET builder_slot = 2 WHERE kind = 'building' AND builder = 0", []))).unwrap();
    assert_eq!(super::Overview::set_builders(dir.d(), 5), "");
    let plan = widget();
    assert_eq!((&plan["builders"]["total"], busy(&plan)), (&json!(5), vec![(end(1), 1), (end(4), 1)]));
    // What a free builder could start is there too, but not again the upgrade that is done.
    let titles = |plan: &Value| -> Vec<String> {
        plan["next"].as_array().unwrap().iter().map(|t| t["title"].as_str().unwrap().to_owned()).collect()
    };
    assert_eq!(titles(&plan), ["Town Hall"]);

    // Without a timer: each item once, and nothing of the Laboratory.
    let mut idle = export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 3 }, { "data": 1000008, "lvl": 1 }],
        "units": [{ "data": 4000000, "lvl": 1 }],
    }));
    idle["timestamp"] = json!(db::now());
    dir.import(&idle);
    let plan = widget();
    assert_eq!((&plan["timers"], titles(&plan)), (&json!([]), vec!["Cannon".into(), "Town Hall".into()]));
    let next = &plan["next"][0];
    assert_eq!((&next["title"], &next["from"], &next["to"], next["seconds"].is_i64()), (&json!("Cannon"), &json!(1), &json!(2), true));

    assert_eq!(super::Profiles::delete_all(dir.d()), "");
    assert_eq!(widget(), Value::Null);
}

/// The widget's colours are Android resources, so they are written down twice.
#[test]
fn the_widget_has_the_colours_of_the_theme() {
    let theme: Value = serde_json::from_str(include_str!("../../../../theme.json")).unwrap();
    for (mode, colours) in [
        ("light", include_str!("../../../../modules/nsh-widget/java/res/values/colors.xml")),
        ("dark", include_str!("../../../../modules/nsh-widget/java/res/values-night/colors.xml")),
    ] {
        let named: Vec<_> = colours.lines().filter_map(|l| l.trim().strip_prefix("<color name=\"widget_")?.strip_suffix("</color>")?.split_once("\">")).collect();
        assert_eq!(named.len(), 9);
        for (name, colour) in named {
            assert_eq!(theme["cssVars"][mode][name.replace('_', "-")], colour, "{mode} {name}");
        }
    }
}

#[test]
fn heroes_have_their_states_and_equipment_its_ores() {
    let dir = Dir::new("heroes");
    let get = |builder| -> Value { serde_json::from_str(&Upgrades::heroes(dir.d(), builder, "upgrading".into(), ALL.into())).unwrap() };
    assert_eq!(get(false), json!({ "heroes": [], "equipment": [] }));
    dir.catalog(CATALOG, "\"one\"").unwrap();
    // Exported `hours` ago with a timer of the King that long.
    let import = |hours: i64, king: i64, queen: i64, timer: i64| {
        let mut e = export(json!({
            "buildings": [{ "data": 1000001, "lvl": 14 }],
            "heroes": [{ "data": 28000000, "lvl": king, "timer": timer }, { "data": 28000001, "lvl": queen }],
            "equipment": [{ "data": 90000001, "lvl": 1 }, { "data": 90000000, "lvl": 2 }],
            "buildings2": [{ "data": 1000034, "lvl": 9 }], "heroes2": [{ "data": 28000003, "lvl": 1 }],
        }));
        e["timestamp"] = json!(db::now() - hours * 3600);
        dir.import(&e);
    };
    let heroes = || brief(get(false)["heroes"].as_array().unwrap());
    let id = |at: usize| get(false)["heroes"][at]["id"].as_str().unwrap().to_owned();

    // Town Hall 14 allows the Queen 4 levels, and the King's timer of five hours still runs.
    import(4, 2, 4, 5 * 3600);
    assert_eq!(heroes(), ["Barbarian King 2>3/5 x1 running -", "Archer Queen 4>null/4 x1 max Max for Town Hall 14"]);
    // Over since an hour, and not in the export yet.
    import(3, 2, 3, 2 * 3600);
    assert_eq!(heroes(), ["Barbarian King 2>3/5 x1 ready -", "Archer Queen 3>4/4 x1 available -"]);
    let king = get(false)["heroes"][0].clone();
    assert_eq!((&king["imported"], &king["canStart"]), (&json!(true), &json!(false)));
    assert!(Upgrades::path(dir.d(), id(0)).starts_with(r#"[{"level":3,"cost":3000,"#));
    assert_eq!(dir.start(&id(0)), Value::Null);
    assert_eq!(dir.count("timers"), 2);
    // The next export has the new level; the one after it needs a facility.
    import(2, 3, 3, 0);
    assert_eq!(heroes(), ["Archer Queen 3>4/4 x1 available -", "Barbarian King 3>4/5 x1 locked Needs Hero Hall level 4"]);

    // A timer started here runs, ends, and can be removed then.
    assert!(dir.start(&id(0)).is_string());
    assert_eq!(heroes()[0], "Archer Queen 3>4/4 x1 running -");
    db::with(&dir.d(), |o| o.change(|c| c.execute("UPDATE timers SET ends_ms = ?1 WHERE import_id IS NULL", [db::now_ms() - 1000]))).unwrap();
    assert_eq!(heroes()[0], "Archer Queen 3>4/4 x1 ready -");
    assert_eq!(Upgrades::stop(dir.d(), id(0)), "");
    assert_eq!(heroes()[0], "Archer Queen 3>4/4 x1 available -");

    let equipment = get(false)["equipment"].clone();
    assert_eq!(brief(equipment.as_array().unwrap()), [
        "Giant Gauntlet 2>3/3 x1 available -",
        "Frozen Arrow 1>2/2 x1 locked Needs Blacksmith level 3",
    ]);
    let gauntlet = &equipment[0];
    assert_eq!((&gauntlet["canStart"], &gauntlet["seconds"]), (&json!(false), &Value::Null));
    assert_eq!(gauntlet["equipment"], json!({ "hero": "Barbarian King", "costs": [
        { "name": "Shiny ore", "amount": 3000, "art": "resources/shiny_ore.webp" },
        { "name": "Glowy ore", "amount": 600, "art": null }, { "name": "Starry ore", "amount": 100, "art": null },
    ] }));

    let builder = get(true);
    assert_eq!((brief(builder["heroes"].as_array().unwrap()), &builder["equipment"]), (
        vec!["Battle Machine 1>2/3 x1 available -".into()],
        &json!([])
    ));
    // The search of the Upgrades screen leaves them out.
    assert!(dir.rows(false, "", "archer queen").is_empty());
}

#[test]
fn a_timer_starts_with_the_time_left() {
    let dir = Dir::new("timers");
    let choices = |builder| -> Vec<Value> { serde_json::from_str(&Upgrades::choices(dir.d(), builder)).unwrap() };
    let timers = |builder| {
        let overview: Value = serde_json::from_str(&Overview::get(dir.d(), builder)).unwrap();
        overview["timers"].as_array().unwrap().clone()
    };
    assert!(choices(false).is_empty());
    dir.catalog(CATALOG, "\"one\"").unwrap();
    dir.import(&export(json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }],
        "heroes": [{ "data": 28000000, "lvl": 2, "timer": 7200 }, { "data": 28000001, "lvl": 2 }],
        "equipment": [{ "data": 90000000, "lvl": 2 }],
        "buildings2": [{ "data": 1000034, "lvl": 9 }], "heroes2": [{ "data": 28000003, "lvl": 1 }],
    })));
    // Neither the running hero, nor equipment, nor what is maxed.
    let names = |builder| choices(builder).iter().map(|c| c["name"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(names(false), ["Archer Queen", "Town Hall"]);
    assert_eq!(names(true), ["Battle Machine", "Builder Hall"]);

    let queen = choices(false)[0]["id"].as_str().unwrap().to_owned();
    assert!(Upgrades::start(dir.d(), queen.clone(), 0).contains("error"));
    let undo: String = serde_json::from_str(&Upgrades::start(dir.d(), queen.clone(), 600)).unwrap();
    assert_eq!(timers(false).len(), 2);
    // It is taken back, and can start again.
    assert_eq!(Upgrades::stop(dir.d(), undo), "");
    assert_eq!(timers(false).len(), 1);
    assert_ne!(Upgrades::start(dir.d(), queen.clone(), 600), "null");
    // It runs now, so it cannot start again.
    assert_eq!(Upgrades::start(dir.d(), queen, 600), "null");
    let rows = timers(false);
    assert_eq!(rows.len(), 2);
    let left = rows[0]["endsAt"].as_i64().unwrap() - db::now();
    assert!((598..=601).contains(&left), "{left}");
    let brief = |r: &Value| json!([r["name"], r["from"], r["to"], r["hallMax"], r["seconds"], r["imported"], r["reminder"]]);
    assert_eq!(brief(&rows[0]), json!(["Archer Queen", 2, 3, 4, 7200, false, false]));
    assert_eq!(brief(&rows[1]), json!(["Barbarian King", 2, 3, 5, 3600, true, false]));

    // Only the one started here can be removed.
    for row in &rows {
        assert_eq!(Upgrades::stop(dir.d(), format!("t{}", row["id"])), "");
    }
    assert_eq!(timers(false).len(), 1);
    assert_eq!(timers(false)[0]["name"], "Barbarian King");
    assert!(timers(true).is_empty());
}

#[test]
fn profiles_switch_and_are_deleted_with_all_they_have() {
    let dir = Dir::new("profiles");
    let list = || -> Vec<Value> { serde_json::from_str(&Profiles::list(dir.d())).unwrap() };
    let brief = || {
        let row = |p: &Value| format!("{} TH{}{}", p["name"].as_str().unwrap(), p["townHall"], if p["active"] == true { " active" } else { "" });
        list().iter().map(row).collect::<Vec<_>>()
    };
    let shown = || -> Value { serde_json::from_str(&PlayerData::village(dir.d())).unwrap() };
    let alerts = || -> Vec<Value> { serde_json::from_str(&Reminders::plan(dir.d())).unwrap() };
    assert!(list().is_empty());
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let import = |tag: &str, name: &str, hall: i64, ago: i64| {
        let mut e = export(json!({
            "buildings": [{ "data": 1000001, "lvl": hall }],
            "heroes": [{ "data": 28000000, "lvl": 2, "timer": 9000 }],
        }));
        (e["tag"], e["name"], e["timestamp"]) = (json!(tag), json!(name), json!(db::now() - ago));
        dir.import(&e);
    };
    import("#P0Y2", "Nova", 14, 200);
    import("#P0Y9", "Pebble", 13, 100);
    import("#P0Y2", "Nova", 15, 10);
    import("#P0YL", "Vega", 14, 50);
    // In the order they were added, with the hall of their newest export.
    assert_eq!(brief(), ["Nova TH15", "Pebble TH13", "Vega TH14 active"]);
    assert_eq!(alerts().len(), 3);

    assert_eq!(Profiles::select(dir.d(), "#P0Y9".into()), "");
    assert_eq!(brief(), ["Nova TH15", "Pebble TH13 active", "Vega TH14"]);
    assert_eq!(shown()["name"], "Pebble");
    assert_ne!(Profiles::select(dir.d(), "#QQQ".into()), "");

    // One that is not shown: the one that is stays, and only the other's reminders go.
    db::with(&dir.d(), |o| {
        o.conn.execute(
            "INSERT INTO timers (tag, data_id, kind, builder, from_level, target_level, ends_ms)
             VALUES ('#P0Y2', 28000001, 'hero', 0, 2, 3, ?1)",
            [db::now_ms() + 9_000_000],
        )?;
        o.conn.execute_batch(
            "INSERT INTO official_snapshots (tag, fetched_ms, hash, name, experience, town_hall, builder_hall, trophies,
                best_trophies, builder_trophies, war_stars, attack_wins, defense_wins, capital_contributions)
             VALUES ('#P0Y2', 1, '', 'Nova', 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
             INSERT INTO official_entities (snapshot_id, catalog_id, type, builder, name, level)
             VALUES (last_insert_rowid(), 'x', 'hero', 0, 'x', 1);",
        )
    })
    .unwrap();
    assert_eq!(alerts().len(), 4);
    assert_eq!(Profiles::delete(dir.d(), "#P0Y2".into()), "");
    assert_eq!(brief(), ["Pebble TH13 active", "Vega TH14"]);
    assert_eq!(alerts().len(), 2);
    let counts = ["profiles", "imports", "timers", "official_snapshots", "official_entities"].map(|t| dir.count(t));
    assert_eq!(counts, [2, 2, 2, 0, 0]);
    assert_eq!(dir.count("imported_entities"), 4);
    assert_ne!(Profiles::delete(dir.d(), "#P0Y2".into()), "");

    // The one that is shown: the one selected before it takes its place, then none is left.
    assert_eq!(Profiles::delete(dir.d(), "#P0Y9".into()), "");
    assert_eq!(brief(), ["Vega TH14 active"]);
    assert_eq!(shown()["name"], "Vega");
    assert_eq!(Profiles::delete(dir.d(), "#P0YL".into()), "");
    assert_eq!(shown(), Value::Null);
    assert!(list().is_empty() && alerts().is_empty());
    assert_eq!(["imports", "imported_entities", "timers"].map(|t| dir.count(t)), [0, 0, 0]);
}

#[test]
fn history_lists_imports_and_finished_upgrades() {
    let dir = Dir::new("history");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let list = || -> Vec<Value> {
        let entries = db::read(&dir.d(), history::list).unwrap();
        serde_json::from_str(&to_json(&entries)).unwrap()
    };
    let start = db::now() - 10 * 86_400;
    let day = |n: i64| start + n * 86_400;
    let show = || {
        let line = |e: &Value| {
            let when = if e["timed"] == true { format!("{}", e["at"].as_i64().unwrap() - start) } else { "day".into() };
            match e["name"].as_str() {
                None => format!("{when} import TH{}", e["townHall"]),
                Some(n) => format!("{when} {} {n} {}>{} x{}", e["kind"].as_str().unwrap(), e["from"], e["to"], e["copies"]),
            }
        };
        list().iter().map(line).collect::<Vec<_>>()
    };
    assert!(show().is_empty());
    let import = |at: i64, sections: Value| {
        let mut e = export(sections);
        e["timestamp"] = json!(at);
        dir.import(&e);
    };
    import(day(0), json!({
        "buildings": [{ "data": 1000001, "lvl": 13 }, { "data": 1000008, "lvl": 1, "cnt": 2 },
            { "data": 1000008, "lvl": 2, "timer": 5000 }, { "data": 1000010, "lvl": 1, "cnt": 9 }],
        "units": [{ "data": 4000000, "lvl": 1 }],
        "heroes": [{ "data": 28000000, "lvl": 1, "timer": 900000 }],
        "pets": [{ "data": 73000000, "lvl": 1 }],
    }));
    // Started in the app after the first import.
    db::with(&dir.d(), |o| {
        o.conn.execute(
            "INSERT INTO timers (tag, data_id, kind, builder, from_level, target_level, ends_ms)
             VALUES ('#P0Y8', 4000000, 'troop', 0, 1, 2, ?1)",
            [(day(0) + 7000) * 1000],
        )
    })
    .unwrap();
    // One cannon by its timer, one without; a new cannon and a new wall are no upgrades. The
    // king was finished with gems before its timer, by two levels.
    import(day(3), json!({
        "buildings": [{ "data": 1000001, "lvl": 13 }, { "data": 1000008, "lvl": 1, "cnt": 2 }, { "data": 1000008, "lvl": 2 },
            { "data": 1000008, "lvl": 3 }, { "data": 1000010, "lvl": 1, "cnt": 6 }, { "data": 1000010, "lvl": 2, "cnt": 4 }],
        "units": [{ "data": 4000000, "lvl": 2 }],
        "heroes": [{ "data": 28000000, "lvl": 3 }],
        "pets": [{ "data": 73000000, "lvl": 2 }],
    }));
    let first = [
        "259200 import TH13",
        "day builder Cannon 1>2 x1",
        "day builder Wall 1>2 x4",
        "day hero Barbarian King 1>2 x1",
        "day hero Barbarian King 2>3 x1",
        "day pet #73000000 1>2 x1",
        "7000 lab Barbarian 1>2 x1",
        "5000 builder Cannon 2>3 x1",
        "0 import TH13",
    ];
    assert_eq!(show(), first);
    let entries = list();
    let keys: std::collections::HashSet<_> = entries.iter().map(|e| e["key"].as_str().unwrap()).collect();
    assert_eq!(keys.len(), entries.len());
    let imports: Vec<&Value> = entries.iter().filter(|e| e["kind"] == "import").collect();
    assert_eq!((&imports[0]["comparable"], &imports[0]["current"]), (&json!(true), &json!(true)));
    assert_eq!((&imports[1]["comparable"], &imports[1]["current"]), (&json!(false), &json!(false)));

    // Compared: only what differs.
    let (newer, older) = (imports[0]["import"].as_f64().unwrap(), imports[1]["import"].as_f64().unwrap());
    let compared: Value = serde_json::from_str(&History::compare(dir.d(), newer)).unwrap();
    assert_eq!((&compared["before"]["at"], &compared["after"]["at"]), (&json!(day(0)), &json!(day(3))));
    let changes = compared["changes"].as_array().unwrap();
    let names: Vec<&str> = changes.iter().map(|c| c["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["Cannon", "Wall", "Barbarian King", "#73000000", "Barbarian"]);
    assert_eq!(changes[1], json!({ "name": "Wall", "before": [[1, 9]], "after": [[1, 6], [2, 4]] }));
    assert_eq!(History::compare(dir.d(), older), "null");

    // An older copy imported later takes its place between the others.
    import(day(1), json!({
        "buildings": [{ "data": 1000001, "lvl": 13 }, { "data": 1000008, "lvl": 1, "cnt": 2 }, { "data": 1000008, "lvl": 3 }],
        "units": [{ "data": 4000000, "lvl": 2 }],
        "heroes": [{ "data": 28000000, "lvl": 1 }],
    }));
    let middle = show();
    assert_eq!(middle.iter().filter(|l| l.contains("import")).count(), 3);
    assert!(middle.contains(&"5000 builder Cannon 2>3 x1".to_owned()));

    // The newest stays; another goes with its rows, and the list is as it was without it.
    assert_ne!(History::delete(dir.d(), newer), "");
    let id = list().into_iter().filter(|e| e["kind"] == "import").nth(1).unwrap()["import"].as_f64().unwrap();
    assert_eq!(History::delete(dir.d(), id), "");
    assert_ne!(History::delete(dir.d(), id), "");
    assert_eq!(show(), first);
    assert_eq!(History::delete(dir.d(), older), "");
    assert_eq!(show(), ["259200 import TH13"]);
    // The timer started in the app stays, the others went with their import.
    assert_eq!([dir.count("profiles"), dir.count("imports"), dir.count("timers")], [1, 1, 1]);
}

#[test]
fn progress_counts_the_levels_gained_since_the_first_import() {
    let dir = Dir::new("progress");
    let progress = |builder: bool| -> Value {
        serde_json::from_str(&to_json(&db::read(&dir.d(), move |c| history::progress(c, builder)).unwrap())).unwrap()
    };
    assert_eq!(progress(false), Value::Null);
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let start = db::now() - 10 * 86_400;
    let import = |days: i64, sections: Value| {
        let mut e = export(sections);
        e["timestamp"] = json!(start + days * 86_400);
        dir.import(&e);
    };
    // Walls don't count, and what the game data lacks (the pet) can't.
    import(0, json!({
        "buildings": [{ "data": 1000001, "lvl": 13 }, { "data": 1000008, "lvl": 3, "cnt": 2 }, { "data": 1000010, "lvl": 1, "cnt": 9 }],
        "heroes": [{ "data": 28000000, "lvl": 1 }],
        "pets": [{ "data": 73000000, "lvl": 1 }],
    }));
    assert_eq!(progress(false), json!({ "levels": 20, "points": [{ "at": start, "gained": 0, "hall": 13, "hallArt": "town_hall/level_13.webp" }] }));
    assert_eq!(progress(true), Value::Null);
    // The hall, the king by two, and one new cannon of level 1.
    import(4, json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 3, "cnt": 2 }, { "data": 1000008, "lvl": 1 },
            { "data": 1000010, "lvl": 2, "cnt": 9 }],
        "heroes": [{ "data": 28000000, "lvl": 3 }],
        "pets": [{ "data": 73000000, "lvl": 5 }],
    }));
    // Two cannons were merged into something else: nothing is lost.
    import(6, json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000008, "lvl": 3 }],
        "heroes": [{ "data": 28000000, "lvl": 4 }],
    }));
    let points = |p: &Value| -> Vec<Value> { p["points"].as_array().unwrap().iter().map(|p| json!([p["gained"], p["hall"]])).collect() };
    let now = progress(false);
    assert_eq!((&now["levels"], points(&now)), (&json!(21), vec![json!([0, 13]), json!([4, 14]), json!([5, 14])]));
    assert_eq!(now["points"][2]["hallArt"], "town_hall/level_14.webp");
}

#[test]
fn a_deleted_profile_or_copy_leaves_nothing_in_the_files() {
    let dir = Dir::new("delete-one");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    for (tag, name, ago) in [("#P0Y8", "Xylophonist", 0), ("#P0Y9", "Glockenspieler", 5000), ("#P0Y9", "Marimbist", 0)] {
        let mut e = export(json!({ "heroes": [{ "data": 28000000, "lvl": 2, "timer": 9000 }] }));
        (e["tag"], e["name"]) = (json!(tag), json!(name));
        e["timestamp"] = json!(e["timestamp"].as_i64().unwrap() - ago);
        dir.import(&e);
    }
    let in_files = |what: &str| {
        let has = |f: std::fs::DirEntry| std::fs::read(f.path()).unwrap().windows(what.len()).any(|w| w == what.as_bytes());
        std::fs::read_dir(&dir.0).unwrap().any(|f| has(f.unwrap()))
    };
    assert!(in_files("Xylophonist") && in_files("Glockenspieler"));
    assert_eq!(Profiles::delete(dir.d(), "#P0Y8".into()), "");
    assert!(!in_files("Xylophonist") && !in_files("#P0Y8"));
    let older = "SELECT id FROM imports ORDER BY payload_ms LIMIT 1";
    let older: i64 = db::with(&dir.d(), |o| o.conn.query_row(older, [], |r| r.get(0))).unwrap();
    assert_eq!(History::delete(dir.d(), older as f64), "");
    assert!(!in_files("Glockenspieler") && in_files("Marimbist"));
}

#[test]
fn delete_all_leaves_no_player_data_in_the_files() {
    let dir = Dir::new("delete-all");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    for (tag, name) in [("#P0Y8", "Xylophonist"), ("#P0Y9", "Xylophonist Two")] {
        let mut e = export(json!({ "heroes": [{ "data": 28000000, "lvl": 2, "timer": 9000 }] }));
        (e["tag"], e["name"]) = (json!(tag), json!(name));
        dir.import(&e);
    }
    assert_eq!(Settings::set_theme(dir.d(), "dark".into()), "");
    assert_ne!(Settings::set_theme(dir.d(), "pink".into()), "");
    assert_eq!(Reminders::set_switch(dir.d(), "builder_free".into(), false), "");
    let moved = "INSERT INTO moves VALUES ('com.theyash.clashmate', 10, 1, 2, 2, 2, 0)";
    db::with(&dir.d(), |o| o.conn.execute(moved, [])).unwrap();
    let in_files = || {
        let has = |f: std::fs::DirEntry| std::fs::read(f.path()).unwrap().windows(11).any(|w| w == b"Xylophonist");
        std::fs::read_dir(&dir.0).unwrap().any(|f| has(f.unwrap()))
    };
    assert!(in_files());
    // One that was read and not saved yet.
    let read = review(&dir.d(), export(json!({ "heroes": [{ "data": 28000000, "lvl": 3 }] })).to_string()).unwrap();
    let token = serde_json::from_str::<Value>(&read).unwrap()["token"].as_u64().unwrap() as u32;

    assert_eq!(Profiles::delete_all(dir.d()), "");
    assert!(save(&dir.d(), token).is_err());
    for table in ["profiles", "imports", "imported_entities", "timers", "official_snapshots", "official_entities"] {
        assert_eq!(dir.count(table), 0, "{table}");
    }
    assert!(!in_files());
    assert_eq!(PlayerData::village(dir.d()), "null");
    assert_eq!(Reminders::plan(dir.d()), "[]");
    // What is not the player's stays, and nothing is moved a second time.
    assert_eq!((dir.count("catalog_items"), dir.count("moves")), (19, 1));
    assert_eq!(Settings::theme(dir.d()), "dark");
    assert!(Reminders::switches(dir.d()).contains("\"builderFree\":false"));
    assert_eq!(Profiles::delete_all(dir.d()), "");
}

#[test]
fn every_license_has_its_text_once() {
    let all: Vec<Value> = serde_json::from_str(&Licenses::texts()).unwrap();
    assert!(all.iter().all(|t| t["text"].as_str().unwrap().len() > 100));
    for title in ["MIT License", "Apache License 2.0", "BSD 3-Clause License", "SIL Open Font License 1.1"] {
        assert!(all.iter().any(|t| t["title"] == title), "{title}");
    }
    // The usual MIT License names everyone who uses it; what others add to it stands below, each with its packages.
    assert!(all[0]["text"].as_str().unwrap().contains("Rust standard library: Copyright (c) The Rust Project Developers"));
    assert!(all[0]["text"].as_str().unwrap().contains("shadcn-nsh: Copyright (c) 2026 aningdev"));
    assert!(all[1..].iter().all(|t| !t["packages"].as_str().unwrap().is_empty()));
    assert_eq!(all.iter().filter(|t| t["title"] == "Apache License 2.0").count(), 1);
    // What names copied code stays.
    assert!(all.iter().any(|t| t["packages"].as_str().unwrap().contains("nsh-icon-lucide")));
    for package in ["escape-simd", "quickjs-jit-stdlib"] {
        assert!(all.iter().any(|t| t["title"] == "Other notices" && t["packages"].as_str().unwrap().contains(package)), "{package}");
    }
}

#[test]
fn the_time_of_the_last_backup_stays_on_this_phone() {
    let dir = filled("backed-up");
    assert_eq!(Settings::backed_up(dir.d()), 0);
    assert_eq!(Settings::set_backed_up(dir.d(), 1_800_000_000), "");
    assert_eq!(Settings::backed_up(dir.d()), 1_800_000_000);
    let phone = Dir::new_unlocked("backed-up-phone");
    phone.catalog(CATALOG, "e").unwrap();
    phone.restore(&dir.backup());
    assert_eq!(Settings::backed_up(phone.d()), 0);
}

/// A made-up answer of the backend for `#P0Y8`.
fn answer(changes: Value) -> Value {
    let entity = |id: &str, name: &str, level: i64| {
        let mut part = id.split(':');
        json!({ "village": part.next(), "type": part.next(), "catalogId": id, "dataId": null, "name": name, "level": level,
                "maxLevel": 99, "active": null })
    };
    let mut answer = json!({
        "tag": "#P0Y8", "name": "Vega", "experienceLevel": 100, "townHallLevel": 14, "townHallWeaponLevel": null,
        "builderHallLevel": 9, "trophies": 412, "bestTrophies": 5214, "builderBaseTrophies": 2100,
        "bestBuilderBaseTrophies": null, "warStars": 1248, "attackWins": 3, "defenseWins": 1, "warOptedIn": true,
        "clanCapitalContributions": 2_400_000,
        "clan": { "tag": "#2PP", "name": "Night Owls", "level": 12, "badgeUrl": null },
        "league": { "id": null, "name": "Titan League 25", "iconUrl": null }, "builderBaseLeague": null,
        "troops": [entity("home:troop:barbarian", "Barbarian", 3), entity("home:troop:archer", "Archer", 1),
                   entity("home:troop:new_troop", "New Troop", 2)],
        "heroes": [entity("home:hero:archer_queen", "Archer Queen", 4)], "spells": [], "pets": [],
        "equipment": [entity("home:equipment:frozen_arrow", "Frozen Arrow", 2)],
    });
    for (key, value) in changes.as_object().unwrap() {
        answer[key] = value.clone();
    }
    answer
}

fn official(dir: &Dir, answer: &Value, now_ms: i64) -> official::Saved {
    let player = official::parse(&answer.to_string(), "#P0Y8").unwrap();
    db::write(&dir.d(), |c| official::save(c, "#P0Y8", &player, now_ms)).unwrap()
}

#[test]
fn official_answers_are_checked_as_a_whole() {
    let parses = |a: Value| official::parse(&a.to_string(), "#P0Y8").is_some();
    assert!(parses(answer(json!({}))));
    // The tag as the backend may write it, and what a newer backend may add.
    assert!(parses(answer(json!({ "tag": "poy8", "new": [1] }))));
    for wrong in [
        json!({ "tag": "#2PP" }),
        json!({ "name": " " }),
        json!({ "trophies": null }),
        json!({ "trophies": -1 }),
        json!({ "townHallLevel": 0 }),
        json!({ "heroes": null }),
        json!({ "heroes": [{ "catalogId": "home:hero:archer_queen", "name": "Archer Queen", "type": "hero", "village": "home" }] }),
        json!({ "clan": { "tag": "#2PP" } }),
    ] {
        assert!(!parses(answer(wrong.clone())), "{wrong}");
    }
    assert!(official::parse("<html>", "#P0Y8").is_none());
}

#[test]
fn official_snapshots_are_kept_when_something_changed_and_for_90_days() {
    use official::Saved;
    const DAY: i64 = 86_400_000;
    let dir = Dir::new("snapshots");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let now = db::now_ms();
    // Without the profile nothing is kept.
    assert_eq!(official(&dir, &answer(json!({})), now), Saved::Gone);
    assert_eq!(dir.count("official_snapshots"), 0);

    dir.import(&export(json!({ "heroes": [{ "data": 28000001, "lvl": 3 }] })));
    assert_eq!(official(&dir, &answer(json!({})), now - 100 * DAY), Saved::New);
    let mut turned = answer(json!({}));
    turned["troops"].as_array_mut().unwrap().reverse();
    assert_eq!(official(&dir, &turned, now - 95 * DAY), Saved::Same);
    assert_eq!((dir.count("official_snapshots"), dir.count("official_entities")), (1, 5));
    let fetched = || -> Vec<i64> {
        db::with(&dir.d(), |o| {
            o.conn.prepare("SELECT fetched_ms FROM official_snapshots ORDER BY id")?.query_map([], |r| r.get(0))?.collect()
        })
        .unwrap()
    };
    // The newest stays however old it is, and goes once there is a newer one.
    assert_eq!(fetched(), [now - 95 * DAY]);
    assert_eq!(official(&dir, &answer(json!({ "trophies": 500 })), now - 89 * DAY), Saved::New);
    assert_eq!(fetched(), [now - 95 * DAY, now - 89 * DAY]);
    // Back to what it once was is a change too.
    assert_eq!(official(&dir, &answer(json!({})), now), Saved::New);
    assert_eq!(fetched(), [now - 89 * DAY, now]);
    assert_eq!(dir.count("official_entities"), 10);
    let profiles: Value = serde_json::from_str(&Profiles::list(dir.d())).unwrap();
    assert_eq!(profiles[0]["name"], "Vega");
}

#[test]
fn official_levels_show_and_the_exports_stay() {
    let dir = Dir::new("official-levels");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    let units = json!({
        "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": 3 }],
        "units": [{ "data": 4000000, "lvl": 2, "timer": 90000 }],
        "heroes": [{ "data": 28000001, "lvl": 3 }],
    });
    dir.import(&export(units.clone()));
    let find = |name: &str| dir.rows(false, "army", name).into_iter().find(|r| r["name"] == name);
    let barbarian = find("Barbarian").unwrap();
    assert_eq!((&barbarian["level"], &barbarian["state"], &barbarian["exportedLevel"]), (&json!(2), &json!("running"), &Value::Null));
    assert!(find("Archer").is_none());

    // Fetched before the export: its levels are the newer ones, but the stats show.
    let now = db::now_ms();
    official(&dir, &answer(json!({})), now - 40 * 86_400_000);
    assert_eq!(find("Barbarian").unwrap()["level"], 2);
    let overview = || -> Value { serde_json::from_str(&super::Overview::get(dir.d(), false)).unwrap() };
    assert_eq!((&overview()["stats"]["clan"], overview()["timers"].as_array().unwrap().len()), (&json!("Night Owls"), 1));

    official(&dir, &answer(json!({})), now);
    // The Laboratory finished early: the timer is over, and its reminder does not come.
    let barbarian = find("Barbarian").unwrap();
    assert_eq!((&barbarian["level"], &barbarian["exportedLevel"]), (&json!(3), &json!(2)));
    assert_ne!(barbarian["state"], "running");
    assert_eq!(overview()["timers"], json!([]));
    db::with(&dir.d(), |o| o.conn.execute("UPDATE timers SET reminder = 1", [])).unwrap();
    assert!(plan(&dir).is_empty());
    // Unlocked since the export.
    let archer = find("Archer").unwrap();
    assert_eq!((&archer["level"], &archer["exportedLevel"]), (&json!(1), &Value::Null));
    let heroes: Value =
        serde_json::from_str(&Upgrades::heroes(dir.d(), false, "upgrading".into(), ALL.into())).unwrap();
    assert_eq!((&heroes["heroes"][0]["level"], &heroes["heroes"][0]["exportedLevel"]), (&json!(4), &json!(3)));
    assert_eq!((&heroes["equipment"][0]["name"], &heroes["equipment"][0]["level"]), (&json!("Frozen Arrow"), &json!(2)));
    // A timer can be started for one that no import has.
    assert_ne!(dir.start(archer["id"].as_str().unwrap()), Value::Null);
    assert_eq!(find("Archer").unwrap()["state"], "running");
    // The export itself is unchanged.
    let kept: i64 = db::with(&dir.d(), |o| {
        o.conn.query_row("SELECT level FROM imported_entities WHERE data_id = 28000001", [], |r| r.get(0))
    })
    .unwrap();
    assert_eq!(kept, 3);
}

#[test]
fn an_official_level_below_the_exports_does_not_show() {
    let dir = Dir::new("official-below");
    dir.catalog(CATALOG, "\"one\"").unwrap();
    dir.import(&export(json!({ "buildings": [{ "data": 1000001, "lvl": 15 }], "heroes": [{ "data": 28000001, "lvl": 5 }] })));
    official(&dir, &answer(json!({})), db::now_ms());
    let heroes: Value =
        serde_json::from_str(&Upgrades::heroes(dir.d(), false, "upgrading".into(), ALL.into())).unwrap();
    assert_eq!((&heroes["heroes"][0]["level"], &heroes["heroes"][0]["exportedLevel"]), (&json!(5), &Value::Null));
}

impl Dir {
    fn backup(&self) -> String {
        db::write(&self.d(), |c| backup::make(c, db::now_ms())).unwrap().unwrap()
    }

    /// What the review said, after restoring.
    fn restore(&self, text: &str) -> Value {
        let read = backup::read(text, db::now_ms()).map_err(|e| panic!("{e}")).unwrap();
        let before = self.count("imports");
        let review = db::write(&self.d(), |c| backup::review(c, &read, db::now_ms())).unwrap();
        assert_eq!(self.count("imports"), before, "a review changes nothing");
        db::write(&self.d(), |c| backup::restore(c, &read, db::now_ms())).unwrap();
        serde_json::to_value(review).unwrap()
    }

    /// Everything a backup has to bring back, without the IDs.
    fn content(&self) -> Vec<String> {
        let queries = [
            "SELECT tag || name || created_ms || selected_ms || ifnull(builders, '-') || ifnull(builders_source, '-') || builder_boost || research_boost || ifnull(boosts_until_ms, '-') FROM profiles",
            "SELECT tag || payload_ms || imported_ms || raw_json || hash || warnings || ifnull(town_hall, '-') FROM imports",
            "SELECT data_id || type || builder || ifnull(level, '-') || count || source_path FROM imported_entities",
            "SELECT tag || (import_id IS NULL) || data_id || kind || builder || ifnull(from_level, '-') ||
                ifnull(target_level, '-') || ends_ms || reminder FROM timers",
            "SELECT key || value FROM settings",
        ];
        db::with(&self.d(), |o| {
            let mut all = Vec::new();
            for query in queries {
                all.extend(o.conn.prepare(&format!("{query} ORDER BY 1"))?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?);
            }
            Ok(all)
        })
        .unwrap()
    }
}

/// Two profiles, two exports of the first, a timer of each kind with its reminder, builders and settings.
fn filled(name: &str) -> Dir {
    let dir = Dir::new(name);
    dir.catalog(CATALOG, "e").unwrap();
    dir.import(&json!({ "tag": "#P0Y8", "timestamp": db::now() - 9000, "buildings": [{ "data": 1000008, "lvl": 2 }] }));
    dir.import(&export(json!({ "buildings": [{ "data": 1000001, "lvl": 15 }, { "data": 1000008, "lvl": 3, "timer": 90000 }, { "data": 1000007, "lvl": 2 }], "units": [{ "data": 4000001, "lvl": 1 }] })));
    db::with(&dir.d(), |o| o.conn.execute("UPDATE timers SET reminder = 1", [])).unwrap();
    let row = dir.rows(false, "army", "archer").remove(0);
    assert!(!dir.start(row["id"].as_str().unwrap()).is_null());
    assert_eq!(Overview::set_builders(dir.d(), 5), "");
    assert_eq!(GoldPass::set(dir.d(), 20, 15), "");
    dir.import(&json!({ "tag": "#QQQ", "timestamp": db::now() - 60, "heroes": [{ "data": 28000000, "lvl": 9 }] }));
    assert_eq!(Profiles::select(dir.d(), "#P0Y8".into()), "");
    assert_eq!(Settings::set_theme(dir.d(), "dark".into()), "");
    assert_eq!(Settings::set_place(dir.d(), "here".into()), "");
    assert_eq!(dir.count("timers"), 2);
    dir
}

#[test]
fn a_backup_brings_everything_back_on_another_phone() {
    let dir = filled("backup");
    let text = dir.backup();
    let place = "placehere".to_owned();
    let before: Vec<String> = dir.content().into_iter().filter(|c| *c != place).collect();
    let phone = Dir::new_unlocked("backup-phone");
    phone.catalog(CATALOG, "e").unwrap();
    let review = phone.restore(&text);
    assert_eq!(phone.content(), before);
    let brief: Vec<_> = review["profiles"].as_array().unwrap().iter().map(|p| (p["tag"].clone(), p["newProfile"].clone(), p["imports"].clone(), p["townHall"].clone())).collect();
    assert_eq!(brief, [(json!("#P0Y8"), json!(true), json!(2), json!(15)), (json!("#QQQ"), json!(true), json!(1), Value::Null)]);
    // The same again adds nothing.
    let again = phone.restore(&text);
    assert!(again["profiles"].as_array().unwrap().iter().all(|p| p["newProfile"] == false && p["imports"] == 0));
    assert_eq!(phone.content(), before);
}

#[test]
fn a_backup_only_adds_to_what_is_here() {
    let dir = filled("backup-merge");
    let text = dir.backup();
    let phone = Dir::new_unlocked("backup-merge-phone");
    phone.catalog(CATALOG, "e").unwrap();
    // A newer export of one profile, which has no timer any more, and a profile that the backup lacks.
    phone.import(&json!({ "tag": "#P0Y8", "timestamp": db::now() - 30, "buildings": [{ "data": 1000008, "lvl": 4 }] }));
    phone.import(&json!({ "tag": "#LLL", "timestamp": db::now() - 30, "buildings": [{ "data": 1000008, "lvl": 1 }] }));
    let review = phone.restore(&text);
    assert_eq!((review["profiles"][0]["newProfile"].clone(), review["profiles"][0]["imports"].clone()), (json!(false), json!(2)));
    assert_eq!((phone.count("profiles"), phone.count("imports")), (3, 5));
    assert_eq!(phone.count("profiles WHERE builder_boost = 20 AND research_boost = 15"), 1);
    // The newer export says what runs now: the backup's own timer is left out.
    assert_eq!(phone.count("timers WHERE import_id IS NULL"), 0);
    // The profile shown and the settings stay.
    let active: Value = serde_json::from_str(&PlayerData::village(phone.d())).unwrap();
    assert_eq!((active["tag"].clone(), Settings::theme(phone.d())), (json!("#LLL"), "system".into()));
}

#[test]
fn a_file_that_is_no_whole_backup_changes_nothing() {
    let dir = filled("backup-bad");
    let text = dir.backup();
    let why = |text: &str| backup::read(text, db::now_ms()).err().unwrap();
    for foreign in ["", "[]", "{}", "{ not json", r#"{"app":"Other","format":1}"#, &export(json!({})).to_string()] {
        assert!(why(foreign).contains("isn’t a ClashMate backup"), "{foreign}");
    }
    assert!(why(&text.replacen("\"format\":1", "\"format\":2", 1)).contains("newer version"));
    // One from before 1.9.0 has no boosts.
    let mut old: Value = serde_json::from_str(&text).unwrap();
    old["profiles"].as_array_mut().unwrap().iter_mut().for_each(|p| drop(p.as_object_mut().unwrap().remove("boosts")));
    assert!(old.to_string() != text && backup::read(&old.to_string(), db::now_ms()).is_ok());
    for damaged in [&text[..text.len() / 2], &text.replace("#QQQ", "#Q!"), &text.replacen("\"tag\":\"#QQQ\"", "\"tag\":\"#QQL\"", 1), &text.replace("\"builder\":20", "\"builder\":25")] {
        assert!(why(damaged).contains("damaged"));
    }
}

#[test]
fn an_older_export_leaves_a_timer_that_was_started_here() {
    let dir = Dir::new("older-timer");
    dir.catalog(CATALOG, "e").unwrap();
    dir.import(&export(json!({ "buildings": [{ "data": 1000001, "lvl": 15 }, { "data": 1000008, "lvl": 3 }] })));
    let row = dir.rows(false, "defenses", "cannon").remove(0);
    assert!(!dir.start(row["id"].as_str().unwrap()).is_null());
    dir.import(&json!({ "tag": "#P0Y8", "timestamp": db::now() - 9000, "buildings": [{ "data": 1000008, "lvl": 3, "timer": 60 }] }));
    assert_eq!(dir.count("timers WHERE import_id IS NULL"), 1);
}

#[test]
fn a_level_without_a_picture_has_the_one_before_or_the_apps_own() {
    let dir = Dir::new("level-art");
    let levels: Vec<Value> = [(9, Some("a/9.webp")), (10, None), (11, None)].iter().map(|(n, art)| json!({ "level": n, "assetPath": art })).collect();
    let item = |id: i64, name: &str| json!({ "dataId": id, "catalogId": name, "type": "building", "name": name, "village": "home", "assetPath": "a/1.webp", "heroDataId": null, "levels": levels });
    dir.catalog(&json!({ "version": "v", "items": [item(1000070, "blacksmith"), item(5, "other")] }).to_string(), "e").unwrap();
    let art: Vec<String> = db::with(&dir.d(), |o| {
        o.conn.prepare("SELECT asset_path FROM catalog_levels ORDER BY data_id, level")?.query_map([], |r| r.get(0))?.collect()
    })
    .unwrap();
    assert_eq!(art, ["a/9.webp", "a/9.webp", "a/9.webp", "a/9.webp", "a/9.webp", "buildings/home-village/blacksmith/level_11.webp"]);
}

#[test]
fn a_category_with_only_locked_upgrades_says_what_they_need() {
    let locks = |laboratory: i64| {
        let dir = Dir::new(&format!("locks{laboratory}"));
        dir.catalog(CATALOG, "\"one\"").unwrap();
        dir.import(&export(json!({
            "buildings": [{ "data": 1000001, "lvl": 14 }, { "data": 1000007, "lvl": laboratory }],
            "units": [{ "data": 4000000, "lvl": 2 }, { "data": 4000001, "lvl": 1 }],
        })));
        let home: Value = serde_json::from_str(&super::Overview::get(dir.d(), false)).unwrap();
        let army = home["categories"].as_array().unwrap().iter().find(|c| c["id"] == "army").unwrap().clone();
        (army["next"].as_array().unwrap().len(), army["locks"].clone())
    };
    assert_eq!(locks(1), (0, json!(["Needs Laboratory level 3", "Needs Laboratory level 2"])));
    // One that can start says enough.
    assert_eq!(locks(2), (1, json!([])));
}

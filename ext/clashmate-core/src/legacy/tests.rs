use serde_json::{Value as Json, json};

use super::*;
use crate::upgrades::{Upgrades, tests::Dir};

const NOW: i64 = 1_800_000_000_000;

fn schema(version: i64) -> &'static str {
    match version {
        7 => include_str!("../../tests/fixtures/room/7.json"),
        8 => include_str!("../../tests/fixtures/room/8.json"),
        9 => include_str!("../../tests/fixtures/room/9.json"),
        _ => include_str!("../../tests/fixtures/room/10.json"),
    }
}

/// The Kotlin app's private directory with made-up data, in the write-ahead log only: the
/// connection stays open, as closing it would merge the log into the file.
struct Old {
    dir: Dir,
    conn: Connection,
}

impl Old {
    fn new(name: &str, version: i64) -> Old {
        let dir = Dir::new(name);
        fs::create_dir_all(dir.0.join("databases")).unwrap();
        fs::create_dir_all(dir.0.join("files/datastore")).unwrap();
        let conn = Connection::open(dir.0.join("databases").join(DATABASE)).unwrap();
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; PRAGMA foreign_keys = ON;").unwrap();
        // As Room makes it: from the schema that the Kotlin app exports.
        let schema: Json = serde_json::from_str(schema(version)).unwrap();
        for entity in schema["database"]["entities"].as_array().unwrap() {
            let table = entity["tableName"].as_str().unwrap();
            let indices = entity["indices"].as_array().into_iter().flatten();
            for sql in std::iter::once(entity).chain(indices) {
                conn.execute_batch(&sql["createSql"].as_str().unwrap().replace("${TABLE_NAME}", table)).unwrap();
            }
        }
        for sql in schema["database"]["setupQueries"].as_array().unwrap() {
            conn.execute_batch(sql.as_str().unwrap()).unwrap();
        }
        conn.pragma_update(None, "user_version", version).unwrap();
        // The file has the tables, the log gets the rows.
        conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).unwrap();
        conn.execute_batch(
            "INSERT INTO profiles VALUES ('#P0Y8', 'First', 100, 200, 900, 5, 'detected'), ('#PYLQG', 'Second', 110, 210, 300, NULL, NULL);
             INSERT INTO imports VALUES
                (3, '#P0Y8', 1000, 1100, '{\"tag\":\"#P0Y8\",\"é\":1}', 'h3', 1, 1, 2, 15, 9, 180, 4000),
                (7, '#P0Y8', 5000, 5100, '{\"n\":7}', 'h7', 1, 1, 0, 16, 9, NULL, NULL),
                (8, '#PYLQG', 6000, 6100, '{\"n\":8}', 'h8', 1, 1, 0, NULL, NULL, NULL, NULL);
             INSERT INTO imported_entities VALUES
                (20, 3, 1000001, 'building', 'home', 15, 1, 'buildings[0]', 0, NULL, NULL),
                (21, 7, 1000008, 'building', 'home', 2, 3, 'buildings[0]', 0, 'Cannon', '{\"a\":1}'),
                (22, 7, NULL, 'building', 'builder_base', NULL, 1, 'buildings2[0]', 0, 'Odd', NULL);
             INSERT INTO timers (timerId, profileTag, importId, importedEntityId, dataId, kind, label, village, targetLevel,
                builderSlot, payloadTimestampEpochMillis, remainingSeconds, completionTimestampEpochMillis,
                calculationRuleVersion, confidenceStatus, notificationEnabled, schedulingState, createdAtEpochMillis,
                updatedAtEpochMillis) VALUES
                (40, '#P0Y8', 7, 21, 1000008, 'building', 'Cannon', 'home', NULL, NULL, 5000, 60, 65000, 1, 'verified', 1, 'scheduled', 5100, 5200),
                (41, '#P0Y8', NULL, NULL, NULL, 'upgrade', 'My own', 'builder_base', 4, 2, NULL, NULL, 99000, 0, 'verified', 0, 'not_scheduled', 5300, 5400);
             INSERT INTO official_player_snapshots (snapshotId, profileTag, fetchedAtEpochMillis, responseHash, name,
                experienceLevel, townHallLevel, builderHallLevel, trophies, bestTrophies, builderBaseTrophies, warStars,
                attackWins, defenseWins, clanCapitalContributions, clanName, leagueName)
                VALUES (5, '#P0Y8', 7000, 'r5', 'First', 181, 16, 9, 4100, 5000, 2000, 900, 10, 3, 12345, 'A Clan', 'A League');
             INSERT INTO official_owned_entities VALUES (5, 'home:hero:x', 28000000, 'hero', 'home', 'X', 80, 95, 1);",
        )
        .unwrap();
        // DataStore's files, by hand: the active profile, the dark theme and one switch turned off.
        let file = |name: &str, bytes: &[u8]| {
            fs::write(dir.0.join(format!("files/datastore/{name}.preferences_pb")), bytes).unwrap()
        };
        file("profile_preferences", b"\x0a\x1e\x0a\x12active_profile_tag\x12\x08\x2a\x06#PYLQG");
        file(
            "app_preferences",
            b"\x0a\x1a\x0a\x10theme_preference\x12\x06\x2a\x04Dark\x0a\x1c\x0a\x16timer_finished_enabled\x12\x02\x08\x00",
        );
        Old { dir, conn }
    }

    /// Where NSH keeps its files on Android.
    fn d(&self) -> String {
        self.dir.0.join("files/nsh/com.example.app").display().to_string()
    }

    fn files(&self) -> Vec<Vec<u8>> {
        ["databases/clashmate.db", "databases/clashmate.db-wal", "files/datastore/app_preferences.preferences_pb"]
            .map(|f| fs::read(self.dir.0.join(f)).unwrap())
            .into()
    }

    /// Rows of the new database, each as a JSON array.
    fn rows(&self, columns: &str, from: &str) -> Vec<Json> {
        db::with(&self.d(), |o| {
            o.conn
                .prepare(&format!("SELECT json_array({columns}) FROM {from}"))?
                .query_map([], |r| r.get::<_, String>(0))?
                .map(|r| r.map(|r| serde_json::from_str(&r).unwrap()))
                .collect()
        })
        .unwrap()
    }

    fn sql(&self, sql: &str) {
        db::with(&self.d(), |o| o.conn.execute_batch(sql)).unwrap()
    }
}

#[test]
fn moves_everything_once_from_the_log_and_leaves_the_old_files() {
    let old = Old::new("move", 10);
    let before = old.files();
    assert!(before[1].len() > 4096, "the rows are in the log");
    assert!(!before[0].windows(6).any(|w| w == b"My own"), "and not yet in the file");
    assert_eq!(needed(&old.d()), Ok(true));

    let moved = Moved { profiles: 2, imports: 3, timers: 2, snapshots: 1 };
    assert_eq!(run(&old.d(), NOW), Ok(Some(moved.clone())));
    assert_eq!(old.files(), before);
    assert!(!Path::new(&old.d()).join("moving").exists());

    assert_eq!(old.rows("tag, name, created_ms, updated_ms, builders, builders_source", "profiles ORDER BY tag"), [
        json!(["#P0Y8", "First", 100, 200, 5, "detected"]),
        json!(["#PYLQG", "Second", 110, 210, null, null]),
    ]);
    // The active profile wins over the one opened later.
    assert_eq!(old.rows("tag", "profiles ORDER BY selected_ms DESC LIMIT 1"), [json!(["#PYLQG"])]);
    assert_eq!(
        old.rows(
            "id, tag, payload_ms, imported_ms, raw_json, hash, parser_version, schema_version, warnings, town_hall,
             builder_hall, experience, trophies",
            "imports ORDER BY id LIMIT 2"
        ),
        [
            json!([3, "#P0Y8", 1000, 1100, "{\"tag\":\"#P0Y8\",\"é\":1}", "h3", 1, 1, 2, 15, 9, 180, 4000]),
            json!([7, "#P0Y8", 5000, 5100, "{\"n\":7}", "h7", 1, 1, 0, 16, 9, null, null]),
        ]
    );
    assert_eq!(
        old.rows("id, import_id, data_id, type, builder, level, count, source_path, ordinal, name, attributes", "imported_entities ORDER BY id"),
        [
            json!([20, 3, 1000001, "building", 0, 15, 1, "buildings[0]", 0, null, null]),
            json!([21, 7, 1000008, "building", 0, 2, 3, "buildings[0]", 0, "Cannon", "{\"a\":1}"]),
            json!([22, 7, null, "building", 1, null, 1, "buildings2[0]", 0, "Odd", null]),
        ]
    );
    assert_eq!(
        old.rows(
            "id, tag, import_id, entity_id, data_id, kind, label, builder, from_level, target_level, builder_slot, payload_ms,
             seconds, ends_ms, rule_version, status, reminder, created_ms, updated_ms",
            "timers ORDER BY id"
        ),
        [
            json!([40, "#P0Y8", 7, 21, 1000008, "building", "Cannon", 0, 2, null, null, 5000, 60, 65000, 1, "verified", 1, 5100, 5200]),
            json!([41, "#P0Y8", null, null, null, "upgrade", "My own", 1, null, 4, 2, null, null, 99000, 0, "verified", 0, 5300, 5400]),
        ]
    );
    assert_eq!(
        old.rows("id, tag, fetched_ms, hash, name, experience, town_hall, trophies, war_stars, capital_contributions, clan_name, league_name", "official_snapshots"),
        [json!([5, "#P0Y8", 7000, "r5", "First", 181, 16, 4100, 900, 12345, "A Clan", "A League"])]
    );
    assert_eq!(old.rows("snapshot_id, catalog_id, data_id, name, level, max_level, active", "official_entities"), [
        json!([5, "home:hero:x", 28000000, "X", 80, 95, 1])
    ]);
    assert_eq!(old.rows("key, value", "settings ORDER BY key"), [json!(["theme", "dark"]), json!(["timer_finished", "false"])]);

    // The reminder the player had on is scheduled again, that of the profile not shown too. The
    // profile's own timer has no reminder, but it is an upgrade: "Builder free" announces it.
    let plan: Json = serde_json::from_str(&json_plan(&old, 50_000)).unwrap();
    assert_eq!(plan, json!([
        { "id": 40, "at": 65000, "title": "A builder is free", "body": "Cannon is finished." },
        { "id": 41, "at": 99000, "title": "A builder is free", "body": "My own is finished." },
    ]));
    assert_eq!(crate::upgrades::Reminders::set_switch(old.d(), "timer_finished".into(), true), "");
    let plan: Json = serde_json::from_str(&json_plan(&old, 50_000)).unwrap();
    assert_eq!((&plan[0]["title"], &plan[0]["body"]), (&json!("Upgrade complete"), &json!("Cannon is ready.")));

    // A second start has nothing to do, also when the old app's data changed.
    old.conn.execute("DELETE FROM profiles", []).unwrap();
    assert_eq!(needed(&old.d()), Ok(false));
    assert_eq!(run(&old.d(), NOW), Ok(None));
    assert_eq!(old.rows("count(*)", "imports"), [json!([3])]);
    assert_eq!(db::with(&old.d(), |o| super::moved(&o.conn)), Ok(Some(moved)));
    // The moved village shows.
    let village: Json = serde_json::from_str(&crate::upgrades::PlayerData::village(old.d())).unwrap();
    assert_eq!(village["tag"], "#PYLQG");
    assert!(Upgrades::list(old.d(), false, "defenses".into(), String::new(), "name".into(), "maxed".into()).contains("\"rows\":[]"));
}

fn json_plan(old: &Old, now_ms: i64) -> String {
    serde_json::to_string(&db::with(&old.d(), |o| crate::reminders::plan(&o.conn, now_ms)).unwrap()).unwrap()
}

#[test]
fn a_failure_halfway_leaves_nothing_and_the_next_try_moves_all() {
    let old = Old::new("move-fail", 10);
    // Of all tables the last one to be filled.
    old.sql("CREATE TRIGGER fail BEFORE INSERT ON settings BEGIN SELECT raise(ABORT, 'full'); END;");
    // And what a crash while copying leaves.
    let moving = Path::new(&old.d()).join("moving");
    fs::create_dir_all(&moving).unwrap();
    fs::write(moving.join(DATABASE), "half").unwrap();
    assert!(run(&old.d(), NOW).unwrap_err().contains("full"));
    for table in ["profiles", "imports", "imported_entities", "timers", "official_snapshots", "settings", "moves"] {
        assert_eq!(old.rows("count(*)", table), [json!([0])], "{table}");
    }
    assert_eq!(needed(&old.d()), Ok(true));
    old.sql("DROP TRIGGER fail");
    assert_eq!(run(&old.d(), NOW).unwrap().unwrap().imports, 3);
}

#[test]
fn every_released_version_moves() {
    for version in 7..=9 {
        let old = Old::new(&format!("move-{version}"), version);
        assert_eq!(run(&old.d(), NOW).unwrap().unwrap().timers, 2, "version {version}");
        // Before version 9 a timer did not know its level, but its record does.
        assert_eq!(old.rows("from_level", "timers ORDER BY id"), [json!([2]), json!([null])]);
    }
}

/// Before the app is opened, Java sets the Kotlin app's reminders again; afterwards it is the plan.
/// Both have to be the same alarms, or one would come twice or not at all.
#[test]
fn the_reminders_set_at_the_update_are_the_ones_of_the_plan() {
    let java = include_str!("../../../../modules/nsh-alarms/java/src/dev/clashmate/alarms/OldAlarms.java");
    let query = java.split("String QUERY =").nth(1).unwrap().split(';').next().unwrap();
    let query: String = query.split('"').skip(1).step_by(2).collect();
    for version in 7..=10 {
        let old = Old::new(&format!("alarms-{version}"), version);
        old.conn.execute_batch(
            "INSERT INTO timers (timerId, profileTag, dataId, kind, label, village, completionTimestampEpochMillis,
                calculationRuleVersion, confidenceStatus, notificationEnabled, schedulingState, createdAtEpochMillis,
                updatedAtEpochMillis) VALUES
                (50, '#P0Y8', NULL, 'building', 'Mine', 'home', 70000, 0, 'verified', 0, 'scheduled', 1, 1),
                (51, '#P0Y8', NULL, 'building', 'Past', 'home', 50000, 0, 'verified', 1, 'scheduled', 1, 1),
                (52, '#P0Y8', NULL, 'lab', 'Off', 'home', 80000, 0, 'verified', 0, 'not_scheduled', 1, 1)",
        )
        .unwrap();
        let now = 60000;
        let conn = Connection::open(old.dir.0.join("databases/clashmate.db")).unwrap();
        let mut taken: Vec<(i64, i64, bool)> = conn
            .prepare(&query)
            .unwrap()
            .query_map([now.to_string()], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        taken.sort();
        assert_eq!(taken, [(40, 65000, true), (50, 70000, false)], "version {version}");
        drop(conn);
        run(&old.d(), now).unwrap().unwrap();
        old.sql("DELETE FROM settings");
        let plan: Vec<Json> = serde_json::from_str(&json_plan(&old, now)).unwrap();
        for (id, at, own) in taken {
            let title = if own { "Upgrade complete" } else { "A builder is free" };
            assert!(plan.iter().any(|a| a["id"] == id && a["at"] == at && a["title"] == title), "{version}: {plan:?}");
        }
    }
}

#[test]
fn an_unknown_version_or_a_damaged_file_is_refused() {
    let old = Old::new("move-new", 10);
    for version in [6, 11] {
        old.conn.pragma_update(None, "user_version", version).unwrap();
        let error = run(&old.d(), NOW).unwrap_err();
        assert!(error.contains(&format!("version {version}")), "{error}");
        assert_eq!(old.rows("count(*)", "profiles"), [json!([0])]);
    }
    assert_eq!(needed(&old.d()), Ok(true));

    let other = Dir::new_unlocked("move-damaged");
    fs::create_dir_all(other.0.join("databases")).unwrap();
    fs::write(other.0.join("databases").join(DATABASE), "not a database at all, but long enough to look at".repeat(40)).unwrap();
    assert!(run(&other.d(), NOW).is_err());
}

#[test]
fn a_late_move_joins_what_was_imported_here() {
    let old = Old::new("move-late", 10);
    old.sql(
        "INSERT INTO profiles (tag, name, created_ms, updated_ms, selected_ms) VALUES ('#P0Y8', 'Here', 150, 150, 9999);
         INSERT INTO imports (id, tag, payload_ms, imported_ms, raw_json, hash, parser_version, warnings)
            VALUES (1, '#P0Y8', 5000, 9000, '{}', 'other', 1, 0), (2, '#P0Y8', 8000, 9000, '{}', 'new', 1, 0);
         INSERT INTO imported_entities (id, import_id, data_id, type, builder, count, source_path) VALUES (1, 2, 1, 'building', 0, 1, 'x');",
    );
    // The export of 5000 is here already, so it and its timer are left out.
    assert_eq!(run(&old.d(), NOW), Ok(Some(Moved { profiles: 2, imports: 2, timers: 1, snapshots: 1 })));
    assert_eq!(old.rows("id, payload_ms", "imports ORDER BY id"), [
        json!([1, 5000]), json!([2, 8000]), json!([5, 1000]), json!([10, 6000])
    ]);
    assert_eq!(old.rows("import_id", "imported_entities ORDER BY id"), [json!([2]), json!([5])]);
    assert_eq!(old.rows("name, created_ms, builders", "profiles WHERE tag = '#P0Y8'"), [json!(["Here", 100, 5])]);
    // What the player looks at stays.
    assert_eq!(old.rows("tag", "profiles ORDER BY selected_ms DESC LIMIT 1"), [json!(["#P0Y8"])]);
}

#[test]
fn without_the_old_app_there_is_nothing_to_move() {
    let dir = Dir::new("move-none");
    assert_eq!((needed(&dir.d()), run(&dir.d(), NOW)), (Ok(false), Ok(None)));
    assert_eq!(needed(""), Ok(false));
}

#[test]
fn settings_files_that_are_not_what_they_should_be_are_refused() {
    assert_eq!(decode(b""), Some(HashMap::new()));
    assert_eq!(decode(b"\x0a\x1a\x0a\x10theme"), None);
    // A number the app does not use is passed over.
    assert_eq!(decode(b"\x0a\x07\x0a\x01n\x12\x02\x18\x05"), Some(HashMap::new()));
}

/// What the Kotlin app would find: the count of each table's rows for a condition.
fn left(old: &Old, table: &str) -> i64 {
    Connection::open(old.dir.0.join("databases").join(DATABASE))
        .unwrap()
        .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
        .unwrap()
}

/// Whether any of the old files still has these bytes, deleted rows included.
fn holds(old: &Old, bytes: &[u8]) -> bool {
    let mut files = vec![];
    for dir in ["databases", "files/datastore"] {
        files.extend(fs::read_dir(old.dir.0.join(dir)).unwrap().map(|f| f.unwrap().path()));
    }
    files.iter().any(|f| fs::read(f).unwrap().windows(bytes.len()).any(|w| w == bytes))
}

#[test]
fn a_deleted_profile_leaves_the_old_files_and_the_other_can_go_back() {
    for version in 7..=10 {
        let old = Old::new(&format!("forget-{version}"), version);
        run(&old.d(), NOW).unwrap();
        assert!(holds(&old, b"\"n\":8") && holds(&old, b"PYLQG"));
        let kept = |conn: &Connection| -> String {
            conn.query_row(
                "SELECT (SELECT json_group_array(json_array(importId, rawJson, payloadHash)) FROM imports WHERE profileTag = '#P0Y8')
                    || (SELECT json_group_array(json_array(timerId, label, completionTimestampEpochMillis, notificationEnabled)) FROM timers)
                    || (SELECT count(*) FROM imported_entities) || (SELECT count(*) FROM official_owned_entities)",
                [], |r| r.get(0),
            ).unwrap()
        };
        let before = kept(&old.conn);
        // The Kotlin app does not run beside this one: its connection is closed.
        let Old { dir, conn } = old;
        drop(conn);
        let old = Old { dir, conn: Connection::open_in_memory().unwrap() };

        assert_eq!(crate::upgrades::Profiles::delete(old.d(), "#PYLQG".into()), "", "version {version}");
        assert!(!holds(&old, b"\"n\":8") && !holds(&old, b"PYLQG"), "version {version}");
        // The profile that was not touched is there as before, in a file that Room still accepts.
        let file = Connection::open(old.dir.0.join("databases").join(DATABASE)).unwrap();
        assert_eq!(kept(&file), before);
        assert_eq!(file.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)), Ok(version));
        assert_eq!(file.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0)), Ok("ok".into()));
        assert_eq!((left(&old, "room_master_table"), left(&old, "profiles")), (1, 1));
        assert!(old.dir.0.join("files/datastore/app_preferences.preferences_pb").exists());
    }
}

#[test]
fn deleting_the_profile_that_was_not_active_keeps_the_pointer() {
    let old = Old::new("forget-pointer", 10);
    run(&old.d(), NOW).unwrap();
    assert_eq!(crate::upgrades::Profiles::delete(old.d(), "#P0Y8".into()), "");
    assert!(old.dir.0.join("files/datastore/profile_preferences.preferences_pb").exists());
    for table in ["timers", "imported_entities", "official_player_snapshots", "official_owned_entities"] {
        assert_eq!(left(&old, table), 0, "{table}");
    }
    assert_eq!((left(&old, "profiles"), left(&old, "imports")), (1, 1));
    assert!(!holds(&old, b"\"n\":7") && !holds(&old, b"A Clan"));
}

#[test]
fn deleting_everything_removes_the_old_files() {
    let old = Old::new("forget-all", 10);
    run(&old.d(), NOW).unwrap();
    let Old { dir, conn } = old;
    drop(conn);
    let old = Old { dir, conn: Connection::open_in_memory().unwrap() };
    assert_eq!(crate::upgrades::Profiles::delete_all(old.d()), "");
    assert_eq!(fs::read_dir(old.dir.0.join("databases")).unwrap().count(), 0);
    assert!(!holds(&old, b"P0Y8") && !holds(&old, b"PYLQG"));
    // The theme and the switches are not the player's data.
    assert!(old.dir.0.join("files/datastore/app_preferences.preferences_pb").exists());
    assert_eq!((needed(&old.d()), old.rows("count(*)", "profiles")), (Ok(false), vec![json!([0])]));
}

#[test]
fn the_old_files_go_once_they_were_moved() {
    let old = Old::new("clean", 10);
    // Before the move nothing may be lost.
    assert_eq!(clean(&old.d()), Ok(()));
    assert_eq!(left(&old, "profiles"), 2);
    run(&old.d(), NOW).unwrap();
    let Old { dir, conn } = old;
    drop(conn);
    let old = Old { dir, conn: Connection::open_in_memory().unwrap() };
    assert_eq!((clean(&old.d()), clean(&old.d())), (Ok(()), Ok(())));
    assert_eq!(fs::read_dir(old.dir.0.join("databases")).unwrap().count(), 0);
    assert_eq!(fs::read_dir(old.dir.0.join("files/datastore")).unwrap().count(), 0);
    assert_eq!((needed(&old.d()), old.rows("count(*)", "profiles")), (Ok(false), vec![json!([2])]));
}

#[test]
fn a_deleted_import_leaves_the_old_files_too() {
    let old = Old::new("forget-import", 10);
    run(&old.d(), NOW).unwrap();
    let id = old.rows("id", "imports WHERE payload_ms = 1000")[0][0].as_f64().unwrap();
    assert_eq!(crate::upgrades::History::delete(old.d(), id), "");
    assert!(!holds(&old, "\"é\":1".as_bytes()) && holds(&old, b"\"n\":7"));
    assert_eq!((left(&old, "imports"), left(&old, "profiles"), left(&old, "timers")), (2, 2, 2));
    // The newest cannot be deleted, there neither.
    let newest = old.rows("id", "imports WHERE payload_ms = 5000")[0][0].as_f64().unwrap();
    assert_ne!(crate::upgrades::History::delete(old.d(), newest), "");
    assert_eq!(left(&old, "imports"), 2);
}

#[test]
fn what_cannot_be_deleted_there_is_not_deleted_here() {
    let old = Old::new("forget-fail", 10);
    run(&old.d(), NOW).unwrap();
    old.conn.execute_batch("CREATE TRIGGER fail BEFORE DELETE ON imports BEGIN SELECT raise(ABORT, 'full'); END;").unwrap();
    assert_ne!(crate::upgrades::Profiles::delete(old.d(), "#P0Y8".into()), "");
    assert_eq!((old.rows("count(*)", "profiles"), left(&old, "profiles"), left(&old, "imports")), (vec![json!([2])], 2, 3));
    // The next try can.
    old.conn.execute_batch("DROP TRIGGER fail").unwrap();
    assert_eq!(crate::upgrades::Profiles::delete(old.d(), "#P0Y8".into()), "");
    assert_eq!((old.rows("count(*)", "profiles"), left(&old, "profiles")), (vec![json!([1])], 1));
}

#[test]
fn a_profile_can_be_deleted_before_the_move() {
    let old = Old::new("forget-first", 10);
    old.sql("INSERT INTO profiles (tag, name, created_ms, updated_ms, selected_ms) VALUES ('#PYLQG', 'Here', 1, 1, 1);");
    assert_eq!(crate::upgrades::Profiles::delete(old.d(), "#PYLQG".into()), "");
    assert_eq!(run(&old.d(), NOW).unwrap().unwrap().profiles, 1);
    assert_eq!(old.rows("tag", "profiles"), [json!(["#P0Y8"])]);
}

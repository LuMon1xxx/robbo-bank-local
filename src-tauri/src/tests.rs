use crate::backup::{self, select_backups_to_keep, BackupState};
use crate::db::{init_pool, operation_effect, run_migrations_and_heal};
use crate::models::{
    AddOperationInput, BulkOperationInput, BulkOperationItem, CreateReasonInput,
    CreateStudentInput, GroupScheduleInput, UpdateReasonInput, UpdateStudentInput,
};
use crate::repo;
use serde_json::json;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use uuid::Uuid;

fn block_on<F: Future>(fut: F) -> F::Output {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("tokio runtime")
        .block_on(fut)
}

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(prefix: &str) -> Self {
        let path = std::env::temp_dir().join(format!("{prefix}-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

async fn setup_fresh_db(dir: &TempDir) -> (SqlitePool, Vec<String>) {
    let db_path = dir.path.join("robbo.db");
    let pool = init_pool(&db_path).await.expect("init_pool");
    let notes = run_migrations_and_heal(&pool)
        .await
        .expect("run_migrations_and_heal");
    (pool, notes)
}

#[test]
fn fresh_db_seeds_and_pragmas() {
    let dir = TempDir::new("robbo-fresh");
    block_on(async {
        let (pool, notes) = setup_fresh_db(&dir).await;
        assert!(notes.is_empty());

        let user_version: i64 = sqlx::query_scalar("PRAGMA user_version;")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(user_version, 3);

        let fk: i64 = sqlx::query_scalar("PRAGMA foreign_keys;")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(fk, 1);

        let state = repo::get_bootstrap_state(&pool, notes).await.unwrap();
        assert_eq!(state.reasons.len(), 8);
        let quick_labels: Vec<&str> = state
            .reasons
            .iter()
            .filter(|r| r.is_quick)
            .map(|r| r.label.as_str())
            .collect();
        assert_eq!(quick_labels, vec!["За занятие", "Активность", "Штраф"]);
    });
}

#[test]
fn v018_db_migration_merges_presets_and_heals_drift() {
    let dir = TempDir::new("robbo-migrate");
    block_on(async {
        let db_path = dir.path.join("robbo.db");
        let pool = init_pool(&db_path).await.unwrap();

        // Create genuine v0.1.8 schema (no weekday/time on groups, no bulk_key, no is_quick, WITH operation_presets).
        sqlx::query(
            "CREATE TABLE teachers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE students (id TEXT PRIMARY KEY, first_name TEXT, last_name TEXT, patronymic TEXT, full_name TEXT NOT NULL, group_name TEXT, parent_phone TEXT, birth_date TEXT, balance INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE reason_templates (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, kind TEXT NOT NULL, default_amount INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1);",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE operations (id TEXT PRIMARY KEY, student_id TEXT NOT NULL, op_type TEXT NOT NULL, amount INTEGER NOT NULL, reason_id INTEGER NULL, comment TEXT, author_name TEXT, source_op_type TEXT NULL, idempotency_key TEXT NOT NULL UNIQUE, correction_of_id TEXT NULL UNIQUE, created_at TEXT NOT NULL);",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("CREATE TABLE groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("CREATE TABLE group_members (student_id TEXT NOT NULL, group_name TEXT NOT NULL);")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE operation_presets (id TEXT PRIMARY KEY, label TEXT NOT NULL, amount INTEGER NOT NULL, reason_id INTEGER NULL);",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query("INSERT INTO reason_templates (id, label, kind, default_amount, is_active) VALUES (1, 'За занятие', 'accrual', 4, 1), (2, 'Штраф', 'write_off', 5, 1), (3, 'Старая', 'any', 0, 1);")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query("INSERT INTO students (id, first_name, last_name, patronymic, full_name, group_name, parent_phone, birth_date, balance, status, created_at) VALUES ('s1', NULL, NULL, NULL, 'Иванов Иван', NULL, NULL, NULL, 99, 'active', '2026-01-01T10:00:00Z');")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO operations (id, student_id, op_type, amount, reason_id, comment, author_name, source_op_type, idempotency_key, correction_of_id, created_at) VALUES ('o1', 's1', 'accrual', 10, 1, NULL, NULL, NULL, 'k1', NULL, '2026-01-01T10:05:00Z');")
            .execute(&pool)
            .await
            .unwrap();

        // 4 presets testing exact merge, diff-amount disambiguation, write_off collision safety, and brand-new preset.
        sqlx::query("INSERT INTO operation_presets (id, label, amount, reason_id) VALUES ('p1', 'за занятие', 4, 1), ('p2', 'За занятие', 10, 1), ('p3', 'Штраф', 5, NULL), ('p4', 'Домашка', 8, NULL);")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("PRAGMA user_version = 1;")
            .execute(&pool)
            .await
            .unwrap();

        let repair_notes = run_migrations_and_heal(&pool).await.unwrap();
        assert_eq!(repair_notes.len(), 1);
        assert!(repair_notes[0].contains("было 99, стало 10"));

        let presets_table: Option<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'operation_presets';",
        )
        .fetch_optional(&pool)
        .await
        .unwrap();
        assert!(presets_table.is_none());

        let state = repo::get_bootstrap_state(&pool, repair_notes).await.unwrap();
        assert_eq!(state.students[0].balance, 10);
        assert_eq!(state.students[0].first_name, "");

        // Reason 3 had default_amount=0 -> clamped to 1.
        let r3 = state.reasons.iter().find(|r| r.id == 3).unwrap();
        assert_eq!(r3.default_amount, 1);

        // 'За занятие' (4, accrual) merged to is_quick=true.
        let r1 = state.reasons.iter().find(|r| r.id == 1).unwrap();
        assert!(r1.is_quick);

        // 'Штраф' (5, write_off) must NOT become quick from an accrual preset; a disambiguated accrual reason was created.
        let r2 = state.reasons.iter().find(|r| r.id == 2).unwrap();
        assert!(!r2.is_quick);
        assert!(state
            .reasons
            .iter()
            .any(|r| r.label == "Штраф (+5)" && r.kind == "accrual" && r.is_quick));
        assert!(state
            .reasons
            .iter()
            .any(|r| r.label == "За занятие (+10)" && r.kind == "accrual" && r.is_quick));
        assert!(state
            .reasons
            .iter()
            .any(|r| r.label == "Домашка" && r.default_amount == 8 && r.is_quick));
    });
}

#[test]
fn import_real_robbo_test_data_json() {
    let dir = TempDir::new("robbo-testdata");
    let raw = include_str!("../../robbo-test-data.json");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;
        let res = repo::import_backup_json(&pool, raw)
            .await
            .expect("import robbo-test-data.json");
        assert!(!res.state.students.is_empty());
        assert!(!res.state.operations.is_empty());
        assert_eq!(res.state.reasons.len(), 8);
        assert_eq!(res.state.groups.len(), 6);

        // Verify every student's balance equals sum of their operations.
        let mut expected: HashMap<String, i64> = HashMap::new();
        for op in &res.state.operations {
            let eff = operation_effect(&op.op_type, op.amount, op.source_op_type.as_deref());
            *expected.entry(op.student_id.clone()).or_insert(0) += eff;
        }
        for st in &res.state.students {
            assert_eq!(
                st.balance,
                expected.get(&st.id).copied().unwrap_or(0),
                "balance mismatch for {}",
                st.full_name
            );
        }
    });
}

#[test]
fn import_backup_handles_reversals_before_base_ops_and_rejects_bad_presets() {
    let dir = TempDir::new("robbo-import-fk");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;

        // Seed an existing reversal in DB first so DELETE ordering is also exercised!
        let st = repo::create_student(
            &pool,
            CreateStudentInput {
                first_name: None,
                last_name: None,
                patronymic: None,
                full_name: "Тестов Тест".into(),
                group_name: Some("G1".into()),
                parent_phone: None,
                birth_date: None,
            },
        )
        .await
        .unwrap()
        .student;
        let op = repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: st.id.clone(),
                op_type: "accrual".into(),
                amount: 10,
                reason_id: Some(1),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap()
        .operation;
        repo::reverse_operation(&pool, &op.id, Some("Учитель".into()))
            .await
            .unwrap();

        // Snapshot where reversal appears BEFORE base operation + group id=0 + balance drift.
        let payload = json!({
            "students": [{
                "id": "st-1",
                "first_name": "Аня",
                "last_name": "Петрова",
                "patronymic": "",
                "full_name": "Петрова Аня",
                "group_name": "П1",
                "parent_phone": "",
                "birth_date": "",
                "balance": 999,
                "status": "active",
                "created_at": "2026-01-01T10:00:00.000Z"
            }],
            "operations": [
                {
                    "id": "rev-1",
                    "student_id": "st-1",
                    "op_type": "reversal",
                    "amount": 5,
                    "reason_id": null,
                    "comment": "Reversal of base-1",
                    "author_name": "Учитель",
                    "source_op_type": "accrual",
                    "idempotency_key": "k-rev",
                    "correction_of_id": "base-1",
                    "created_at": "2026-01-02T10:00:00.000Z"
                },
                {
                    "id": "base-1",
                    "student_id": "st-1",
                    "op_type": "accrual",
                    "amount": 5,
                    "reason_id": 1,
                    "comment": "",
                    "author_name": "Учитель",
                    "source_op_type": null,
                    "idempotency_key": "k-base",
                    "correction_of_id": null,
                    "created_at": "2026-01-01T10:00:00.000Z"
                },
                {
                    "id": "base-2",
                    "student_id": "st-1",
                    "op_type": "accrual",
                    "amount": 12,
                    "reason_id": 1,
                    "comment": "",
                    "author_name": "Учитель",
                    "source_op_type": null,
                    "idempotency_key": "k-base-2",
                    "correction_of_id": null,
                    "created_at": "2026-01-03T10:00:00.000Z"
                }
            ],
            "groups": [{ "id": 0, "name": "П1", "weekday": "Пн", "time": "16:00" }]
        });

        let imported = repo::import_backup_json(&pool, &payload.to_string())
            .await
            .expect("import with reversal first");
        assert_eq!(imported.repair_notes.len(), 1);
        assert_eq!(imported.state.students[0].balance, 12);
        assert_eq!(imported.state.operations.len(), 3);

        // Legacy preset referencing write_off reason must be rejected without touching DB.
        let bad_preset_payload = json!({
            "students": [],
            "operations": [],
            "reasons": [
                { "id": 7, "label": "Штраф", "kind": "write_off", "default_amount": 5, "is_active": true }
            ],
            "presets": [
                { "id": "pr-1", "label": "Плохой", "amount": 5, "reason_id": 7 }
            ]
        });
        let err = repo::import_backup_json(&pool, &bad_preset_payload.to_string())
            .await
            .unwrap_err();
        assert_eq!(err.code, "VALIDATION_ERROR");

        // DB state was NOT wiped on Level-1 reject.
        let after = repo::get_bootstrap_state(&pool, vec![]).await.unwrap();
        assert_eq!(after.students.len(), 1);
        assert_eq!(after.students[0].id, "st-1");
    });
}

#[test]
fn bulk_operation_accrual_and_atomic_write_off() {
    let dir = TempDir::new("robbo-bulk-ops");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;
        let s1 = repo::create_student(
            &pool,
            CreateStudentInput {
                first_name: None,
                last_name: None,
                patronymic: None,
                full_name: "Ученик Один".into(),
                group_name: Some("G1".into()),
                parent_phone: None,
                birth_date: None,
            },
        )
        .await
        .unwrap()
        .student;
        let s2 = repo::create_student(
            &pool,
            CreateStudentInput {
                first_name: None,
                last_name: None,
                patronymic: None,
                full_name: "Ученик Два".into(),
                group_name: Some("G1".into()),
                parent_phone: None,
                birth_date: None,
            },
        )
        .await
        .unwrap()
        .student;

        // Bulk accrual with bulk_key + idempotent replay.
        let res = repo::bulk_operation(
            &pool,
            BulkOperationInput {
                op_type: "accrual".into(),
                bulk_key: Some("lesson-1".into()),
                items: vec![
                    BulkOperationItem {
                        student_id: s1.id.clone(),
                        amount: 10,
                        reason_id: Some(1),
                        comment: None,
                        author_name: Some("Учитель".into()),
                        idempotency_key: None,
                    },
                    BulkOperationItem {
                        student_id: s2.id.clone(),
                        amount: 4,
                        reason_id: Some(1),
                        comment: None,
                        author_name: Some("Учитель".into()),
                        idempotency_key: None,
                    },
                ],
            },
        )
        .await
        .unwrap();
        assert_eq!(res.operations.len(), 2);
        assert_eq!(res.students[0].balance, 10);
        assert_eq!(res.students[1].balance, 4);

        // Replay with same bulk_key returns existing ops without double-adding.
        let replay = repo::bulk_operation(
            &pool,
            BulkOperationInput {
                op_type: "accrual".into(),
                bulk_key: Some("lesson-1".into()),
                items: vec![
                    BulkOperationItem {
                        student_id: s1.id.clone(),
                        amount: 10,
                        reason_id: Some(1),
                        comment: None,
                        author_name: Some("Учитель".into()),
                        idempotency_key: None,
                    },
                    BulkOperationItem {
                        student_id: s2.id.clone(),
                        amount: 4,
                        reason_id: Some(1),
                        comment: None,
                        author_name: Some("Учитель".into()),
                        idempotency_key: None,
                    },
                ],
            },
        )
        .await
        .unwrap();
        assert_eq!(replay.operations[0].id, res.operations[0].id);
        assert_eq!(replay.students[0].balance, 10);

        // Atomic write_off failure: s1 has 10, s2 has 4, trying to write off 6 from both -> must fail completely!
        let err = repo::bulk_operation(
            &pool,
            BulkOperationInput {
                op_type: "write_off".into(),
                bulk_key: Some("wo-fail".into()),
                items: vec![
                    BulkOperationItem {
                        student_id: s1.id.clone(),
                        amount: 6,
                        reason_id: Some(7),
                        comment: None,
                        author_name: None,
                        idempotency_key: None,
                    },
                    BulkOperationItem {
                        student_id: s2.id.clone(),
                        amount: 6,
                        reason_id: Some(7),
                        comment: None,
                        author_name: None,
                        idempotency_key: None,
                    },
                ],
            },
        )
        .await
        .unwrap_err();
        assert_eq!(err.code, "INSUFFICIENT_BALANCE");
        let details = err.details.unwrap();
        assert_eq!(details["insufficient"].as_array().unwrap().len(), 1);
        assert_eq!(details["insufficient"][0]["student_id"], s2.id);

        // Neither student's balance changed!
        let state = repo::get_bootstrap_state(&pool, vec![]).await.unwrap();
        assert_eq!(
            state.students.iter().find(|s| s.id == s1.id).unwrap().balance,
            10
        );
        assert_eq!(
            state.students.iter().find(|s| s.id == s2.id).unwrap().balance,
            4
        );

        // Valid bulk write_off succeeds atomically.
        let ok = repo::bulk_operation(
            &pool,
            BulkOperationInput {
                op_type: "write_off".into(),
                bulk_key: Some("wo-ok".into()),
                items: vec![
                    BulkOperationItem {
                        student_id: s1.id.clone(),
                        amount: 3,
                        reason_id: Some(7),
                        comment: None,
                        author_name: None,
                        idempotency_key: None,
                    },
                    BulkOperationItem {
                        student_id: s2.id.clone(),
                        amount: 4,
                        reason_id: Some(7),
                        comment: None,
                        author_name: None,
                        idempotency_key: None,
                    },
                ],
            },
        )
        .await
        .unwrap();
        assert_eq!(ok.students[0].balance, 7);
        assert_eq!(ok.students[1].balance, 0);
    });
}

#[test]
fn reverse_and_bulk_reverse_accrual_and_write_off() {
    let dir = TempDir::new("robbo-reverse");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;
        let st = repo::create_student(
            &pool,
            CreateStudentInput {
                first_name: None,
                last_name: None,
                patronymic: None,
                full_name: "Реверс Реверсович".into(),
                group_name: None,
                parent_phone: None,
                birth_date: None,
            },
        )
        .await
        .unwrap()
        .student;

        let op_acc = repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: st.id.clone(),
                op_type: "accrual".into(),
                amount: 10,
                reason_id: Some(1),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap()
        .operation;

        let op_wo = repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: st.id.clone(),
                op_type: "write_off".into(),
                amount: 8,
                reason_id: Some(7),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap()
        .operation;
        // Balance is now 2. Reversing op_acc (-10) takes balance to -8 (negative allowed!),
        // and reversing op_wo (+8) brings it to 0.
        let bulk_rev = repo::bulk_reverse(
            &pool,
            vec![
                op_acc.id.clone(),
                op_acc.id.clone(), // duplicate in batch -> skipped
                op_wo.id.clone(),
                "non-existent".into(),
            ],
            Some("Учитель".into()),
        )
        .await
        .unwrap();
        assert_eq!(bulk_rev.reversed.len(), 2);
        assert_eq!(bulk_rev.skipped.len(), 2);
        assert_eq!(bulk_rev.students[0].balance, 0);

        // Reversing a reversal fails.
        let rev_id = bulk_rev.reversed[0].id.clone();
        let err = repo::reverse_operation(&pool, &rev_id, None)
            .await
            .unwrap_err();
        assert_eq!(err.code, "VALIDATION_ERROR");

        // Reversing an already-reversed op fails with ALREADY_REVERSED.
        let err2 = repo::reverse_operation(&pool, &op_acc.id, None)
            .await
            .unwrap_err();
        assert_eq!(err2.code, "ALREADY_REVERSED");

        // Direct single reversal allowing negative balance.
        let op2 = repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: st.id.clone(),
                op_type: "accrual".into(),
                amount: 15,
                reason_id: Some(1),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap()
        .operation;
        repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: st.id.clone(),
                op_type: "write_off".into(),
                amount: 10,
                reason_id: Some(7),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap();
        let rev2 = repo::reverse_operation(&pool, &op2.id, None).await.unwrap();
        assert_eq!(rev2.student.balance, -10);
    });
}

#[test]
fn students_groups_and_reasons_invariants() {
    let dir = TempDir::new("robbo-crud");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;

        let created = repo::bulk_create_students(
            &pool,
            vec![
                CreateStudentInput {
                    first_name: Some("А".into()),
                    last_name: Some("Б".into()),
                    patronymic: None,
                    full_name: "Б А".into(),
                    group_name: Some("Питон-1".into()),
                    parent_phone: None,
                    birth_date: None,
                },
                CreateStudentInput {
                    first_name: Some("В".into()),
                    last_name: Some("Г".into()),
                    patronymic: None,
                    full_name: "Г В".into(),
                    group_name: None,
                    parent_phone: None,
                    birth_date: None,
                },
            ],
        )
        .await
        .unwrap();
        assert_eq!(created.students.len(), 2);

        // Atomic bulk_move fails if any ID is missing.
        let move_err = repo::bulk_move_students(
            &pool,
            vec![created.students[0].id.clone(), "missing-id".into()],
            "Питон-2".into(),
        )
        .await
        .unwrap_err();
        assert_eq!(move_err.code, "NOT_FOUND");
        // Verify first student wasn't moved.
        let state = repo::get_bootstrap_state(&pool, vec![]).await.unwrap();
        assert_eq!(state.students[0].group_name, "Питон-1");

        // Group schedule + rename + delete.
        repo::set_group_schedule(
            &pool,
            "Питон-1",
            GroupScheduleInput {
                weekday: Some("Пн".into()),
                time: Some("16:00".into()),
            },
        )
        .await
        .unwrap();
        let renamed = repo::rename_group(&pool, "Питон-1", "Питон-А")
            .await
            .unwrap();
        let g = renamed.groups.iter().find(|x| x.name == "Питон-А").unwrap();
        assert_eq!(g.weekday, "Пн");
        assert_eq!(g.count, 1);

        // Reason in-use guard for kind change & delete.
        let r_custom = repo::create_reason(
            &pool,
            CreateReasonInput {
                label: "Бонус".into(),
                kind: "accrual".into(),
                default_amount: 10,
                is_quick: Some(true),
            },
        )
        .await
        .unwrap();
        assert!(r_custom.is_quick);

        repo::add_operation(
            &pool,
            AddOperationInput {
                student_id: created.students[0].id.clone(),
                op_type: "accrual".into(),
                amount: 10,
                reason_id: Some(r_custom.id),
                comment: None,
                author_name: None,
                idempotency_key: None,
                bulk_key: None,
            },
        )
        .await
        .unwrap();

        let kind_err = repo::update_reason(
            &pool,
            r_custom.id,
            UpdateReasonInput {
                label: "Бонус+".into(),
                kind: "write_off".into(),
                default_amount: 15,
                is_quick: Some(false),
            },
        )
        .await
        .unwrap_err();
        assert_eq!(kind_err.code, "REASON_IN_USE");

        let del_err = repo::delete_reason(&pool, r_custom.id).await.unwrap_err();
        assert_eq!(del_err.code, "REASON_IN_USE");

        // Same kind edit succeeds.
        let updated_r = repo::update_reason(
            &pool,
            r_custom.id,
            UpdateReasonInput {
                label: "Бонус+".into(),
                kind: "accrual".into(),
                default_amount: 15,
                is_quick: Some(false),
            },
        )
        .await
        .unwrap();
        assert_eq!(updated_r.label, "Бонус+");
        assert!(!updated_r.is_quick);

        // Student update + archive + restore.
        let upd_st = repo::update_student(
            &pool,
            &created.students[1].id,
            UpdateStudentInput {
                first_name: None,
                last_name: None,
                patronymic: None,
                full_name: Some("Г В (обн.)".into()),
                group_name: Some("Питон-А".into()),
                parent_phone: None,
                birth_date: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(
            upd_st
                .groups
                .iter()
                .find(|x| x.name == "Питон-А")
                .unwrap()
                .count,
            2
        );
        let arch = repo::archive_student(&pool, &created.students[1].id)
            .await
            .unwrap();
        assert_eq!(arch.student.status, "archived");
        assert_eq!(
            arch.groups
                .iter()
                .find(|x| x.name == "Питон-А")
                .unwrap()
                .count,
            1
        );
    });
}

#[test]
fn auto_backup_writes_and_rotates_ignoring_tmp() {
    let dir = TempDir::new("robbo-backup");
    block_on(async {
        let (pool, _) = setup_fresh_db(&dir).await;
        let backups_dir = dir.path.join("backups");
        std::fs::create_dir_all(&backups_dir).unwrap();

        // Pre-populate 11 old backups and 1 stray .tmp file.
        for i in 1..=11 {
            let name = format!("robbo-autobackup-2026-01-{i:02}-1000.json");
            std::fs::write(backups_dir.join(name), "{}").unwrap();
        }
        std::fs::write(backups_dir.join("robbo-autobackup-2026-01-01-0000.json.tmp"), "{}")
            .unwrap();

        let state = BackupState {
            backups_dir: backups_dir.clone(),
            last_backup_at: Mutex::new(None),
            is_closing: AtomicBool::new(false),
        };
        let created = backup::write_auto_backup(&pool, &state).await.unwrap();
        assert!(created.file_name.starts_with("robbo-autobackup-"));

        let info = backup::get_backup_info(&state).await.unwrap();
        assert_eq!(info.files.len(), 10);
        assert!(info.last_backup_at.is_some());
        // .tmp file must remain untouched (ignored by rotation & listing).
        assert!(backups_dir
            .join("robbo-autobackup-2026-01-01-0000.json.tmp")
            .exists());

        // Pure rotation helper sanity check.
        let kept = select_backups_to_keep(&(1..=12).map(|i| format!("robbo-autobackup-2026-01-{i:02}-1000.json")).collect::<Vec<_>>());
        assert_eq!(kept.len(), 10);
        assert_eq!(kept[0], "robbo-autobackup-2026-01-03-1000.json");
    });
}

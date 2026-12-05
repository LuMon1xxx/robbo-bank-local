use crate::error::ApiError;
use crate::models::{ReasonTemplate, Teacher};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

pub const MAX_REASON_LEN: usize = 40;

#[derive(Debug, Clone)]
pub struct SeedReason {
    pub label: &'static str,
    pub kind: &'static str,
    pub default_amount: i64,
    pub is_quick: bool,
}

pub const SEED_TEACHERS: [&str; 2] = ["Учитель 1", "Учитель 2"];

pub const SEED_REASONS: [SeedReason; 8] = [
    SeedReason {
        label: "За занятие",
        kind: "accrual",
        default_amount: 4,
        is_quick: true,
    },
    SeedReason {
        label: "Активность",
        kind: "accrual",
        default_amount: 5,
        is_quick: true,
    },
    SeedReason {
        label: "Прочее",
        kind: "any",
        default_amount: 5,
        is_quick: false,
    },
    SeedReason {
        label: "Конкурс",
        kind: "accrual",
        default_amount: 20,
        is_quick: false,
    },
    SeedReason {
        label: "Привёл друга",
        kind: "accrual",
        default_amount: 15,
        is_quick: false,
    },
    SeedReason {
        label: "Олимпиада",
        kind: "accrual",
        default_amount: 30,
        is_quick: false,
    },
    SeedReason {
        label: "Штраф",
        kind: "write_off",
        default_amount: 5,
        is_quick: true,
    },
    SeedReason {
        label: "Нарушение",
        kind: "write_off",
        default_amount: 10,
        is_quick: false,
    },
];

pub fn default_seed_teachers() -> Vec<Teacher> {
    SEED_TEACHERS
        .iter()
        .enumerate()
        .map(|(i, name)| Teacher {
            id: (i + 1) as i64,
            name: (*name).to_string(),
        })
        .collect()
}

pub fn default_seed_reasons() -> Vec<ReasonTemplate> {
    SEED_REASONS
        .iter()
        .enumerate()
        .map(|(i, r)| ReasonTemplate {
            id: (i + 1) as i64,
            label: r.label.to_string(),
            kind: r.kind.to_string(),
            default_amount: r.default_amount,
            is_active: true,
            is_quick: r.is_quick,
        })
        .collect()
}

/// Initialize the single-connection SQLite pool with WAL, foreign_keys=ON, and 5s busy_timeout.
pub async fn init_pool(db_path: &Path) -> Result<SqlitePool, ApiError> {
    if let Some(parent) = db_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| ApiError::db(format!("failed to create db directory: {e}")))?;
    }

    let opts = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));

    SqlitePoolOptions::new()
        .max_connections(1)
        .after_connect(|conn, _| {
            Box::pin(async move {
                sqlx::query("PRAGMA foreign_keys = ON;")
                    .execute(conn)
                    .await?;
                Ok(())
            })
        })
        .connect_with(opts)
        .await
        .map_err(ApiError::from)
}

/// Create schema v3, safely auto-migrate v0.1.8 databases, seed defaults, and repair any balance drift.
pub async fn run_migrations_and_heal(pool: &SqlitePool) -> Result<Vec<String>, ApiError> {
    let mut tx = pool.begin().await?;

    // 1. Ensure base tables exist (schema compatible with v0.1.8 + v0.2.0).
    let ddl_statements = [
        r#"
        CREATE TABLE IF NOT EXISTS teachers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL
        );
        "#,
        r#"
        CREATE TABLE IF NOT EXISTS students (
          id TEXT PRIMARY KEY,
          first_name TEXT NOT NULL DEFAULT '',
          last_name TEXT NOT NULL DEFAULT '',
          patronymic TEXT NOT NULL DEFAULT '',
          full_name TEXT NOT NULL,
          group_name VARCHAR(10) NOT NULL DEFAULT '',
          parent_phone TEXT NOT NULL DEFAULT '',
          birth_date TEXT NOT NULL DEFAULT '',
          balance INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        "#,
        r#"
        CREATE TABLE IF NOT EXISTS reason_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          label TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('accrual', 'write_off', 'any')),
          default_amount INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          is_quick INTEGER NOT NULL DEFAULT 0
        );
        "#,
        r#"
        CREATE TABLE IF NOT EXISTS operations (
          id TEXT PRIMARY KEY,
          student_id TEXT NOT NULL REFERENCES students (id) ON DELETE CASCADE,
          op_type TEXT NOT NULL CHECK (op_type IN ('accrual', 'write_off', 'reversal')),
          amount INTEGER NOT NULL CHECK (amount >= 1 AND amount <= 100000),
          reason_id INTEGER NULL REFERENCES reason_templates (id),
          comment TEXT NOT NULL DEFAULT '',
          author_name TEXT NOT NULL DEFAULT '',
          source_op_type TEXT NULL CHECK (source_op_type IS NULL OR source_op_type IN ('accrual', 'write_off')),
          idempotency_key TEXT NOT NULL UNIQUE,
          correction_of_id TEXT NULL UNIQUE REFERENCES operations (id),
          bulk_key TEXT NULL,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        "#,
        r#"
        CREATE TABLE IF NOT EXISTS groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          weekday TEXT NOT NULL DEFAULT '',
          time TEXT NOT NULL DEFAULT ''
        );
        "#,
        r#"
        CREATE TABLE IF NOT EXISTS group_members (
          student_id TEXT NOT NULL REFERENCES students (id) ON DELETE CASCADE,
          group_name TEXT NOT NULL,
          UNIQUE (student_id, group_name)
        );
        "#,
    ];

    for ddl in ddl_statements {
        sqlx::query(ddl).execute(&mut *tx).await?;
    }

    // 2. Column migrations for v0.1.8 databases (v1 -> v2 -> v3).
    ensure_column(&mut tx, "groups", "weekday", "TEXT NOT NULL DEFAULT ''").await?;
    ensure_column(&mut tx, "groups", "time", "TEXT NOT NULL DEFAULT ''").await?;
    ensure_column(&mut tx, "operations", "bulk_key", "TEXT NULL").await?;
    ensure_column(
        &mut tx,
        "reason_templates",
        "is_quick",
        "INTEGER NOT NULL DEFAULT 0",
    )
    .await?;

    // Create indexes AFTER column migrations so v1 DBs have bulk_key before indexing it.
    sqlx::query(
        r#"
        CREATE INDEX IF NOT EXISTS idx_operations_student_created
          ON operations (student_id, created_at DESC);
        "#,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"
        CREATE INDEX IF NOT EXISTS idx_operations_bulk_key
          ON operations (bulk_key) WHERE bulk_key IS NOT NULL;
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // Normalize any legacy NULL text fields or <1 default_amount from older DBs.
    sqlx::query(
        r#"
        UPDATE students SET
          first_name = COALESCE(first_name, ''),
          last_name = COALESCE(last_name, ''),
          patronymic = COALESCE(patronymic, ''),
          group_name = COALESCE(group_name, ''),
          parent_phone = COALESCE(parent_phone, ''),
          birth_date = COALESCE(birth_date, '')
        WHERE first_name IS NULL
           OR last_name IS NULL
           OR patronymic IS NULL
           OR group_name IS NULL
           OR parent_phone IS NULL
           OR birth_date IS NULL;
        "#,
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"
        UPDATE operations SET
          comment = COALESCE(comment, ''),
          author_name = COALESCE(author_name, '')
        WHERE comment IS NULL OR author_name IS NULL;
        "#,
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"
        UPDATE groups SET
          weekday = COALESCE(weekday, ''),
          time = COALESCE(time, '')
        WHERE weekday IS NULL OR time IS NULL;
        "#,
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE reason_templates SET default_amount = 1 WHERE default_amount < 1;",
    )
    .execute(&mut *tx)
    .await?;

    // 3. Migrate operation_presets -> reason_templates (is_quick = 1), then drop operation_presets.
    migrate_operation_presets(&mut tx).await?;

    // 4. Idempotent seeds (on a fresh DB where reason_templates is empty, default quick chips are enabled).
    let reason_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM reason_templates;")
        .fetch_one(&mut *tx)
        .await?;
    let is_fresh_reasons = reason_count == 0;

    for teacher_name in SEED_TEACHERS {
        sqlx::query(
            "INSERT INTO teachers (name) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM teachers WHERE name = ?);",
        )
        .bind(teacher_name)
        .bind(teacher_name)
        .execute(&mut *tx)
        .await?;
    }

    for seed in SEED_REASONS {
        let quick_flag: i64 = if is_fresh_reasons && seed.is_quick { 1 } else { 0 };
        sqlx::query(
            r#"
            INSERT INTO reason_templates (label, kind, default_amount, is_active, is_quick)
            SELECT ?, ?, ?, 1, ?
            WHERE NOT EXISTS (
              SELECT 1 FROM reason_templates WHERE LOWER(TRIM(label)) = LOWER(TRIM(?))
            );
            "#,
        )
        .bind(seed.label)
        .bind(seed.kind)
        .bind(seed.default_amount)
        .bind(quick_flag)
        .bind(seed.label)
        .execute(&mut *tx)
        .await?;
    }

    // 5. Boot-time balance drift repair.
    let repair_notes = heal_balance_drift(&mut tx).await?;

    // 6. Stamp schema version 3.
    sqlx::query("PRAGMA user_version = 3;")
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(repair_notes)
}

async fn ensure_column(
    tx: &mut Transaction<'_, Sqlite>,
    table: &str,
    column: &str,
    col_def: &str,
) -> Result<(), ApiError> {
    let pragma = format!("PRAGMA table_info({table});");
    let rows = sqlx::query(&pragma).fetch_all(&mut **tx).await?;
    let exists = rows.iter().any(|r| {
        let name: String = r.get("name");
        name.eq_ignore_ascii_case(column)
    });
    if !exists {
        let alter = format!("ALTER TABLE {table} ADD COLUMN {column} {col_def};");
        sqlx::query(&alter).execute(&mut **tx).await?;
    }
    Ok(())
}

/// Disambiguate a label against an existing lowercase label set while staying <= 40 chars.
pub fn disambiguate_preset_label(
    base_label: &str,
    amount: i64,
    used_lower: &mut HashSet<String>,
) -> String {
    let trimmed = base_label.trim();
    let base_low = trimmed.to_lowercase();
    if !used_lower.contains(&base_low) {
        used_lower.insert(base_low);
        return trimmed.to_string();
    }

    let suffix = format!(" (+{amount})");
    let candidate = truncate_with_suffix(trimmed, &suffix, MAX_REASON_LEN);
    if !used_lower.contains(&candidate.to_lowercase()) {
        used_lower.insert(candidate.to_lowercase());
        return candidate;
    }

    for n in 2..=999 {
        let numbered_suffix = format!(" (+{amount} #{n})");
        let numbered = truncate_with_suffix(trimmed, &numbered_suffix, MAX_REASON_LEN);
        let low = numbered.to_lowercase();
        if !used_lower.contains(&low) {
            used_lower.insert(low);
            return numbered;
        }
    }

    candidate
}

fn truncate_with_suffix(base: &str, suffix: &str, max_chars: usize) -> String {
    let suffix_len = suffix.chars().count();
    if suffix_len >= max_chars {
        return suffix.chars().take(max_chars).collect();
    }
    let keep = max_chars - suffix_len;
    let prefix: String = base.chars().take(keep).collect();
    format!("{}{}", prefix.trim_end(), suffix)
}

async fn migrate_operation_presets(tx: &mut Transaction<'_, Sqlite>) -> Result<(), ApiError> {
    let table_exists: Option<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'operation_presets';",
    )
    .fetch_optional(&mut **tx)
    .await?;

    if table_exists.is_none() {
        return Ok(());
    }

    let preset_rows = sqlx::query(
        "SELECT label, amount, reason_id FROM operation_presets ORDER BY rowid;",
    )
    .fetch_all(&mut **tx)
    .await?;

    let existing_reasons: Vec<ReasonTemplate> = sqlx::query_as(
        "SELECT id, label, kind, default_amount, is_active, is_quick FROM reason_templates ORDER BY id;",
    )
    .fetch_all(&mut **tx)
    .await?;

    let mut used_lower: HashSet<String> = existing_reasons
        .iter()
        .map(|r| r.label.trim().to_lowercase())
        .collect();
    let mut by_id: HashMap<i64, ReasonTemplate> = existing_reasons
        .iter()
        .cloned()
        .map(|r| (r.id, r))
        .collect();
    let mut by_lower: HashMap<String, Vec<ReasonTemplate>> = HashMap::new();
    for r in &existing_reasons {
        by_lower
            .entry(r.label.trim().to_lowercase())
            .or_default()
            .push(r.clone());
    }

    for row in preset_rows {
        let raw_label: String = row.get("label");
        let label = raw_label.trim();
        let amount: i64 = row.get::<i64, _>("amount").clamp(1, 100_000);
        let reason_id: Option<i64> = row.get("reason_id");
        let low = label.to_lowercase();

        // Merge ONLY when lower(trim(label)) matches AND default_amount == amount AND kind IN ('accrual', 'any').
        let mut merged_id: Option<i64> = None;
        if let Some(rid) = reason_id {
            if let Some(ref_reason) = by_id.get(&rid) {
                if ref_reason.label.trim().to_lowercase() == low
                    && ref_reason.default_amount == amount
                    && (ref_reason.kind == "accrual" || ref_reason.kind == "any")
                {
                    merged_id = Some(ref_reason.id);
                }
            }
        }
        if merged_id.is_none() {
            if let Some(candidates) = by_lower.get(&low) {
                if let Some(matched) = candidates.iter().find(|r| {
                    r.default_amount == amount && (r.kind == "accrual" || r.kind == "any")
                }) {
                    merged_id = Some(matched.id);
                }
            }
        }

        if let Some(id) = merged_id {
            sqlx::query("UPDATE reason_templates SET is_quick = 1 WHERE id = ?;")
                .bind(id)
                .execute(&mut **tx)
                .await?;
        } else {
            let kind = reason_id
                .and_then(|rid| by_id.get(&rid))
                .filter(|r| r.kind == "accrual" || r.kind == "any")
                .map(|r| r.kind.as_str())
                .unwrap_or("accrual")
                .to_string();

            let final_label = disambiguate_preset_label(label, amount, &mut used_lower);
            let res = sqlx::query(
                "INSERT INTO reason_templates (label, kind, default_amount, is_active, is_quick) VALUES (?, ?, ?, 1, 1);",
            )
            .bind(&final_label)
            .bind(&kind)
            .bind(amount)
            .execute(&mut **tx)
            .await?;

            let new_id = res.last_insert_rowid();
            let inserted = ReasonTemplate {
                id: new_id,
                label: final_label.clone(),
                kind,
                default_amount: amount,
                is_active: true,
                is_quick: true,
            };
            by_id.insert(new_id, inserted.clone());
            by_lower
                .entry(final_label.trim().to_lowercase())
                .or_default()
                .push(inserted);
        }
    }

    sqlx::query("DROP TABLE operation_presets;")
        .execute(&mut **tx)
        .await?;

    Ok(())
}

async fn heal_balance_drift(tx: &mut Transaction<'_, Sqlite>) -> Result<Vec<String>, ApiError> {
    let student_rows = sqlx::query("SELECT id, full_name, balance FROM students ORDER BY rowid;")
        .fetch_all(&mut **tx)
        .await?;

    let op_rows = sqlx::query(
        "SELECT student_id, op_type, amount, source_op_type FROM operations;",
    )
    .fetch_all(&mut **tx)
    .await?;

    let mut expected_map: HashMap<String, i64> = HashMap::new();
    for row in op_rows {
        let student_id: String = row.get("student_id");
        let op_type: String = row.get("op_type");
        let amount: i64 = row.get("amount");
        let source_op_type: Option<String> = row.get("source_op_type");
        let delta = operation_effect(&op_type, amount, source_op_type.as_deref());
        *expected_map.entry(student_id).or_insert(0) += delta;
    }

    let mut notes = Vec::new();
    for row in student_rows {
        let id: String = row.get("id");
        let full_name: String = row.get("full_name");
        let actual: i64 = row.get("balance");
        let expected = expected_map.get(&id).copied().unwrap_or(0);
        if actual != expected {
            sqlx::query("UPDATE students SET balance = ? WHERE id = ?;")
                .bind(expected)
                .bind(&id)
                .execute(&mut **tx)
                .await?;
            notes.push(format!(
                "Баланс «{full_name}»: было {actual}, стало {expected} (пересчитан по операциям)"
            ));
        }
    }

    Ok(notes)
}

pub fn operation_effect(op_type: &str, amount: i64, source_op_type: Option<&str>) -> i64 {
    match op_type {
        "accrual" => amount,
        "write_off" => -amount,
        "reversal" => match source_op_type {
            Some("accrual") => -amount,
            _ => amount,
        },
        _ => 0,
    }
}

use crate::db::{
    default_seed_reasons, default_seed_teachers, disambiguate_preset_label, operation_effect,
    MAX_REASON_LEN,
};
use crate::error::ApiError;
use crate::models::{
    AddOperationInput, BootstrapState, BulkOperationInput, BulkOperationResult, BulkReverseResult,
    CreateReasonInput, CreateStudentInput, DbSnapshot, GroupInfo, GroupMember, GroupRow,
    GroupScheduleInput, GroupsAndStudentsResult, ImportBackupResult, InsufficientStudentDetail,
    Operation, OperationAndStudentResult, ReasonTemplate, SkippedOp, Student,
    StudentAndGroupsResult, StudentsAndGroupsResult, Teacher, UpdateReasonInput,
    UpdateStudentInput,
};
use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub const MIN_AMOUNT: i64 = 1;
pub const MAX_AMOUNT: i64 = 100_000;
pub const MAX_GROUP_LEN: usize = 10;
pub const MAX_COMMENT_LEN: usize = 5_000;
pub const WEEKDAYS: [&str; 7] = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

fn new_id() -> String {
    Uuid::new_v4().to_string()
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn assert_amount(amount: i64) -> Result<(), ApiError> {
    if !(MIN_AMOUNT..=MAX_AMOUNT).contains(&amount) {
        return Err(ApiError::validation(format!(
            "amount must be between {MIN_AMOUNT} and {MAX_AMOUNT}"
        )));
    }
    Ok(())
}

fn assert_comment(comment: &str) -> Result<(), ApiError> {
    if comment.chars().count() > MAX_COMMENT_LEN {
        return Err(ApiError::validation(format!(
            "comment must be at most {MAX_COMMENT_LEN} characters"
        )));
    }
    Ok(())
}

fn assert_full_name(full_name: &str) -> Result<String, ApiError> {
    let trimmed = full_name.trim();
    if trimmed.is_empty() {
        return Err(ApiError::validation("full_name is required"));
    }
    Ok(trimmed.to_string())
}

fn assert_group_name_optional(group_name: &str) -> Result<String, ApiError> {
    let trimmed = group_name.trim();
    if trimmed.chars().count() > MAX_GROUP_LEN {
        return Err(ApiError::validation(format!(
            "group_name must be at most {MAX_GROUP_LEN} characters"
        )));
    }
    Ok(trimmed.to_string())
}

fn assert_group_title_required(name: &str) -> Result<String, ApiError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(ApiError::validation("group_name is required"));
    }
    if trimmed.chars().count() > MAX_GROUP_LEN {
        return Err(ApiError::validation(format!(
            "group_name must be at most {MAX_GROUP_LEN} characters"
        )));
    }
    Ok(trimmed.to_string())
}

fn is_valid_hhmm(time: &str) -> bool {
    let bytes = time.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return false;
    }
    if !bytes[0].is_ascii_digit()
        || !bytes[1].is_ascii_digit()
        || !bytes[3].is_ascii_digit()
        || !bytes[4].is_ascii_digit()
    {
        return false;
    }
    let hh = (bytes[0] - b'0') * 10 + (bytes[1] - b'0');
    let mm = (bytes[3] - b'0') * 10 + (bytes[4] - b'0');
    hh <= 23 && mm <= 59
}

fn assert_group_schedule(schedule: &GroupScheduleInput) -> Result<(String, String), ApiError> {
    let weekday = schedule.weekday.as_deref().unwrap_or("").trim().to_string();
    let time = schedule.time.as_deref().unwrap_or("").trim().to_string();
    if !weekday.is_empty() && !WEEKDAYS.contains(&weekday.as_str()) {
        return Err(ApiError::validation(format!(
            "group weekday must be one of {}",
            WEEKDAYS.join(", ")
        )));
    }
    if !time.is_empty() && !is_valid_hhmm(&time) {
        return Err(ApiError::validation("group time must be HH:MM"));
    }
    Ok((weekday, time))
}

fn assert_op_type(op_type: &str) -> Result<(), ApiError> {
    if op_type != "accrual" && op_type != "write_off" {
        return Err(ApiError::validation("op_type must be accrual or write_off"));
    }
    Ok(())
}

fn assert_reason_kind(kind: &str) -> Result<(), ApiError> {
    if kind != "accrual" && kind != "write_off" && kind != "any" {
        return Err(ApiError::validation(
            "reason kind must be accrual, write_off or any",
        ));
    }
    Ok(())
}

fn assert_reason_label(label: &str) -> Result<String, ApiError> {
    let trimmed = label.trim();
    if trimmed.is_empty() {
        return Err(ApiError::validation("reason label is required"));
    }
    if trimmed.chars().count() > MAX_REASON_LEN {
        return Err(ApiError::validation(format!(
            "reason label must be at most {MAX_REASON_LEN} characters"
        )));
    }
    Ok(trimmed.to_string())
}

fn assert_reason_compatible(reason: &ReasonTemplate, op_type: &str) -> Result<(), ApiError> {
    if reason.kind != "any" && reason.kind != op_type {
        return Err(ApiError::validation(format!(
            "reason \"{}\" cannot be used for {}",
            reason.label, op_type
        )));
    }
    Ok(())
}

fn is_valid_iso_timestamp(raw: &str) -> bool {
    DateTime::parse_from_rfc3339(raw.trim()).is_ok()
}

// ---------------------------------------------------------------------------
// Internal DB query helpers (reused inside transactions and bootstrap)
// ---------------------------------------------------------------------------

async fn fetch_students_tx(tx: &mut Transaction<'_, Sqlite>) -> Result<Vec<Student>, ApiError> {
    sqlx::query_as::<_, Student>(
        r#"
        SELECT
          id,
          COALESCE(first_name, '') AS first_name,
          COALESCE(last_name, '') AS last_name,
          COALESCE(patronymic, '') AS patronymic,
          full_name,
          COALESCE(group_name, '') AS group_name,
          COALESCE(parent_phone, '') AS parent_phone,
          COALESCE(birth_date, '') AS birth_date,
          balance,
          status,
          created_at
        FROM students
        ORDER BY rowid;
        "#,
    )
    .fetch_all(&mut **tx)
    .await
    .map_err(ApiError::from)
}

async fn fetch_student_by_id_tx(
    tx: &mut Transaction<'_, Sqlite>,
    id: &str,
) -> Result<Student, ApiError> {
    sqlx::query_as::<_, Student>(
        r#"
        SELECT
          id,
          COALESCE(first_name, '') AS first_name,
          COALESCE(last_name, '') AS last_name,
          COALESCE(patronymic, '') AS patronymic,
          full_name,
          COALESCE(group_name, '') AS group_name,
          COALESCE(parent_phone, '') AS parent_phone,
          COALESCE(birth_date, '') AS birth_date,
          balance,
          status,
          created_at
        FROM students
        WHERE id = ?;
        "#,
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| ApiError::not_found(format!("unknown student_id: {id}")))
}

async fn fetch_operations_tx(tx: &mut Transaction<'_, Sqlite>) -> Result<Vec<Operation>, ApiError> {
    sqlx::query_as::<_, Operation>(
        r#"
        SELECT
          id,
          student_id,
          op_type,
          amount,
          reason_id,
          COALESCE(comment, '') AS comment,
          COALESCE(author_name, '') AS author_name,
          source_op_type,
          idempotency_key,
          correction_of_id,
          bulk_key,
          created_at
        FROM operations
        ORDER BY rowid;
        "#,
    )
    .fetch_all(&mut **tx)
    .await
    .map_err(ApiError::from)
}

async fn fetch_reasons_tx(
    tx: &mut Transaction<'_, Sqlite>,
) -> Result<Vec<ReasonTemplate>, ApiError> {
    sqlx::query_as::<_, ReasonTemplate>(
        r#"
        SELECT id, label, kind, default_amount, is_active, is_quick
        FROM reason_templates
        ORDER BY id;
        "#,
    )
    .fetch_all(&mut **tx)
    .await
    .map_err(ApiError::from)
}

async fn fetch_reason_by_id_tx(
    tx: &mut Transaction<'_, Sqlite>,
    id: i64,
) -> Result<ReasonTemplate, ApiError> {
    sqlx::query_as::<_, ReasonTemplate>(
        r#"
        SELECT id, label, kind, default_amount, is_active, is_quick
        FROM reason_templates
        WHERE id = ?;
        "#,
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| ApiError::not_found(format!("unknown reason_id: {id}")))
}

async fn fetch_groups_info_tx(
    tx: &mut Transaction<'_, Sqlite>,
) -> Result<Vec<GroupInfo>, ApiError> {
    let group_rows = sqlx::query_as::<_, GroupRow>(
        "SELECT id, name, COALESCE(weekday, '') AS weekday, COALESCE(time, '') AS time FROM groups ORDER BY rowid;",
    )
    .fetch_all(&mut **tx)
    .await?;

    let student_rows = sqlx::query(
        "SELECT COALESCE(group_name, '') AS group_name, status FROM students;",
    )
    .fetch_all(&mut **tx)
    .await?;

    let mut by_name: HashMap<String, GroupRow> = HashMap::new();
    let mut names: HashSet<String> = HashSet::new();
    for g in group_rows {
        if !g.name.is_empty() {
            names.insert(g.name.clone());
            by_name.insert(g.name.clone(), g);
        }
    }

    let mut counts: HashMap<String, i64> = HashMap::new();
    for row in student_rows {
        let gname: String = row.get("group_name");
        let status: String = row.get("status");
        if !gname.is_empty() {
            names.insert(gname.clone());
            if status == "active" {
                *counts.entry(gname).or_insert(0) += 1;
            }
        }
    }

    let mut list: Vec<GroupInfo> = names
        .into_iter()
        .map(|name| {
            let row = by_name.get(&name);
            GroupInfo {
                id: row.map(|r| r.id),
                count: counts.get(&name).copied().unwrap_or(0),
                weekday: row.map(|r| r.weekday.clone()).unwrap_or_default(),
                time: row.map(|r| r.time.clone()).unwrap_or_default(),
                name,
            }
        })
        .collect();

    list.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(list)
}

async fn ensure_group_row_tx(
    tx: &mut Transaction<'_, Sqlite>,
    group_name: &str,
) -> Result<(), ApiError> {
    if group_name.is_empty() {
        return Ok(());
    }
    sqlx::query("INSERT OR IGNORE INTO groups (name, weekday, time) VALUES (?, '', '');")
        .bind(group_name)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn sync_group_member_tx(
    tx: &mut Transaction<'_, Sqlite>,
    student_id: &str,
    group_name: &str,
) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM group_members WHERE student_id = ?;")
        .bind(student_id)
        .execute(&mut **tx)
        .await?;
    if !group_name.is_empty() {
        sqlx::query("INSERT INTO group_members (student_id, group_name) VALUES (?, ?);")
            .bind(student_id)
            .bind(group_name)
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Public repository operations (called by Tauri commands & cargo tests)
// ---------------------------------------------------------------------------

pub async fn get_bootstrap_state(
    pool: &SqlitePool,
    repair_notes: Vec<String>,
) -> Result<BootstrapState, ApiError> {
    let mut tx = pool.begin().await?;
    let students = fetch_students_tx(&mut tx).await?;
    let operations = fetch_operations_tx(&mut tx).await?;
    let reasons = fetch_reasons_tx(&mut tx).await?;
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(BootstrapState {
        students,
        operations,
        reasons,
        groups,
        repair_notes,
    })
}

pub async fn create_student(
    pool: &SqlitePool,
    input: CreateStudentInput,
) -> Result<StudentAndGroupsResult, ApiError> {
    let full_name = assert_full_name(&input.full_name)?;
    let group_name = assert_group_name_optional(input.group_name.as_deref().unwrap_or(""))?;
    let first_name = input.first_name.unwrap_or_default();
    let last_name = input.last_name.unwrap_or_default();
    let patronymic = input.patronymic.unwrap_or_default();
    let parent_phone = input.parent_phone.unwrap_or_default();
    let birth_date = input.birth_date.unwrap_or_default();
    let id = new_id();
    let created_at = now_iso();

    let mut tx = pool.begin().await?;
    sqlx::query(
        r#"
        INSERT INTO students (
          id, first_name, last_name, patronymic, full_name,
          group_name, parent_phone, birth_date, balance, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?);
        "#,
    )
    .bind(&id)
    .bind(&first_name)
    .bind(&last_name)
    .bind(&patronymic)
    .bind(&full_name)
    .bind(&group_name)
    .bind(&parent_phone)
    .bind(&birth_date)
    .bind(&created_at)
    .execute(&mut *tx)
    .await?;

    if !group_name.is_empty() {
        ensure_group_row_tx(&mut tx, &group_name).await?;
        sync_group_member_tx(&mut tx, &id, &group_name).await?;
    }

    let student = fetch_student_by_id_tx(&mut tx, &id).await?;
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentAndGroupsResult { student, groups })
}

pub async fn update_student(
    pool: &SqlitePool,
    id: &str,
    input: UpdateStudentInput,
) -> Result<StudentAndGroupsResult, ApiError> {
    let mut tx = pool.begin().await?;
    let mut student = fetch_student_by_id_tx(&mut tx, id).await?;

    if let Some(ref fname) = input.full_name {
        student.full_name = assert_full_name(fname)?;
    }
    if let Some(v) = input.first_name {
        student.first_name = v;
    }
    if let Some(v) = input.last_name {
        student.last_name = v;
    }
    if let Some(v) = input.patronymic {
        student.patronymic = v;
    }
    let group_changed = if let Some(ref gname) = input.group_name {
        student.group_name = assert_group_name_optional(gname)?;
        true
    } else {
        false
    };
    if let Some(v) = input.parent_phone {
        student.parent_phone = v;
    }
    if let Some(v) = input.birth_date {
        student.birth_date = v;
    }

    sqlx::query(
        r#"
        UPDATE students SET
          first_name = ?,
          last_name = ?,
          patronymic = ?,
          full_name = ?,
          group_name = ?,
          parent_phone = ?,
          birth_date = ?
        WHERE id = ?;
        "#,
    )
    .bind(&student.first_name)
    .bind(&student.last_name)
    .bind(&student.patronymic)
    .bind(&student.full_name)
    .bind(&student.group_name)
    .bind(&student.parent_phone)
    .bind(&student.birth_date)
    .bind(&student.id)
    .execute(&mut *tx)
    .await?;

    if group_changed {
        if !student.group_name.is_empty() {
            ensure_group_row_tx(&mut tx, &student.group_name).await?;
        }
        sync_group_member_tx(&mut tx, &student.id, &student.group_name).await?;
    }

    let updated = fetch_student_by_id_tx(&mut tx, id).await?;
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentAndGroupsResult {
        student: updated,
        groups,
    })
}

pub async fn archive_student(
    pool: &SqlitePool,
    id: &str,
) -> Result<StudentAndGroupsResult, ApiError> {
    set_student_status(pool, id, "archived").await
}

pub async fn restore_student(
    pool: &SqlitePool,
    id: &str,
) -> Result<StudentAndGroupsResult, ApiError> {
    set_student_status(pool, id, "active").await
}

async fn set_student_status(
    pool: &SqlitePool,
    id: &str,
    status: &str,
) -> Result<StudentAndGroupsResult, ApiError> {
    let mut tx = pool.begin().await?;
    let _ = fetch_student_by_id_tx(&mut tx, id).await?;
    sqlx::query("UPDATE students SET status = ? WHERE id = ?;")
        .bind(status)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let student = fetch_student_by_id_tx(&mut tx, id).await?;
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentAndGroupsResult { student, groups })
}

pub async fn bulk_create_students(
    pool: &SqlitePool,
    items: Vec<CreateStudentInput>,
) -> Result<StudentsAndGroupsResult, ApiError> {
    let mut prepared = Vec::with_capacity(items.len());
    for (idx, item) in items.into_iter().enumerate() {
        let full_name = assert_full_name(&item.full_name)
            .map_err(|e| ApiError::validation(format!("row {}: {}", idx + 1, e.message)))?;
        let group_name = assert_group_name_optional(item.group_name.as_deref().unwrap_or(""))
            .map_err(|e| ApiError::validation(format!("row {}: {}", idx + 1, e.message)))?;
        prepared.push((
            new_id(),
            item.first_name.unwrap_or_default(),
            item.last_name.unwrap_or_default(),
            item.patronymic.unwrap_or_default(),
            full_name,
            group_name,
            item.parent_phone.unwrap_or_default(),
            item.birth_date.unwrap_or_default(),
            now_iso(),
        ));
    }

    let mut tx = pool.begin().await?;
    let mut created_ids = Vec::with_capacity(prepared.len());
    for row in &prepared {
        sqlx::query(
            r#"
            INSERT INTO students (
              id, first_name, last_name, patronymic, full_name,
              group_name, parent_phone, birth_date, balance, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?);
            "#,
        )
        .bind(&row.0)
        .bind(&row.1)
        .bind(&row.2)
        .bind(&row.3)
        .bind(&row.4)
        .bind(&row.5)
        .bind(&row.6)
        .bind(&row.7)
        .bind(&row.8)
        .execute(&mut *tx)
        .await?;

        if !row.5.is_empty() {
            ensure_group_row_tx(&mut tx, &row.5).await?;
            sync_group_member_tx(&mut tx, &row.0, &row.5).await?;
        }
        created_ids.push(row.0.clone());
    }

    let mut students = Vec::with_capacity(created_ids.len());
    for id in &created_ids {
        students.push(fetch_student_by_id_tx(&mut tx, id).await?);
    }
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentsAndGroupsResult { students, groups })
}

pub async fn bulk_move_students(
    pool: &SqlitePool,
    student_ids: Vec<String>,
    group_name: String,
) -> Result<StudentsAndGroupsResult, ApiError> {
    let target_group = assert_group_name_optional(&group_name)?;
    let unique_ids = dedupe_preserving_order(student_ids);

    let mut tx = pool.begin().await?;
    for id in &unique_ids {
        let _ = fetch_student_by_id_tx(&mut tx, id).await?;
    }

    if !target_group.is_empty() {
        ensure_group_row_tx(&mut tx, &target_group).await?;
    }

    for id in &unique_ids {
        sqlx::query("UPDATE students SET group_name = ? WHERE id = ?;")
            .bind(&target_group)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sync_group_member_tx(&mut tx, id, &target_group).await?;
    }

    let mut students = Vec::with_capacity(unique_ids.len());
    for id in &unique_ids {
        students.push(fetch_student_by_id_tx(&mut tx, id).await?);
    }
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentsAndGroupsResult { students, groups })
}

pub async fn bulk_archive_students(
    pool: &SqlitePool,
    student_ids: Vec<String>,
) -> Result<StudentsAndGroupsResult, ApiError> {
    let unique_ids = dedupe_preserving_order(student_ids);

    let mut tx = pool.begin().await?;
    for id in &unique_ids {
        let _ = fetch_student_by_id_tx(&mut tx, id).await?;
    }

    for id in &unique_ids {
        sqlx::query("UPDATE students SET status = 'archived' WHERE id = ?;")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    let mut students = Vec::with_capacity(unique_ids.len());
    for id in &unique_ids {
        students.push(fetch_student_by_id_tx(&mut tx, id).await?);
    }
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(StudentsAndGroupsResult { students, groups })
}

fn dedupe_preserving_order(ids: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if seen.insert(id.clone()) {
            out.push(id);
        }
    }
    out
}

pub async fn add_operation(
    pool: &SqlitePool,
    input: AddOperationInput,
) -> Result<OperationAndStudentResult, ApiError> {
    assert_op_type(&input.op_type)?;
    assert_amount(input.amount)?;
    let comment = input.comment.unwrap_or_default();
    assert_comment(&comment)?;

    let mut tx = pool.begin().await?;

    // Check idempotency key before mutating anything.
    if let Some(ref raw_key) = input.idempotency_key {
        let trimmed = raw_key.trim();
        if !trimmed.is_empty() {
            if let Some(existing) = fetch_operation_by_idempotency_tx(&mut tx, trimmed).await? {
                let student = fetch_student_by_id_tx(&mut tx, &existing.student_id).await?;
                tx.commit().await?;
                return Ok(OperationAndStudentResult {
                    operation: existing,
                    student,
                });
            }
        }
    }

    let student = fetch_student_by_id_tx(&mut tx, &input.student_id).await?;
    if student.status != "active" {
        return Err(ApiError::archived_student("student is archived"));
    }

    if let Some(reason_id) = input.reason_id {
        let reason = fetch_reason_by_id_tx(&mut tx, reason_id).await?;
        assert_reason_compatible(&reason, &input.op_type)?;
    }

    if input.op_type == "write_off" && student.balance < input.amount {
        return Err(ApiError::insufficient_balance(
            "insufficient balance for write_off",
            Some(json!({
                "insufficient": [InsufficientStudentDetail {
                    student_id: student.id.clone(),
                    full_name: student.full_name.clone(),
                    balance: student.balance,
                    required: input.amount,
                }]
            })),
        ));
    }

    let op_id = new_id();
    let idempotency_key = input
        .idempotency_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(new_id);
    let author_name = input.author_name.unwrap_or_default();
    let bulk_key = input
        .bulk_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let created_at = now_iso();
    let delta = if input.op_type == "accrual" {
        input.amount
    } else {
        -input.amount
    };

    sqlx::query(
        r#"
        INSERT INTO operations (
          id, student_id, op_type, amount, reason_id, comment, author_name,
          source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?);
        "#,
    )
    .bind(&op_id)
    .bind(&student.id)
    .bind(&input.op_type)
    .bind(input.amount)
    .bind(input.reason_id)
    .bind(&comment)
    .bind(&author_name)
    .bind(&idempotency_key)
    .bind(&bulk_key)
    .bind(&created_at)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE students SET balance = balance + ? WHERE id = ?;")
        .bind(delta)
        .bind(&student.id)
        .execute(&mut *tx)
        .await?;

    let operation = fetch_operation_by_id_tx(&mut tx, &op_id).await?;
    let updated_student = fetch_student_by_id_tx(&mut tx, &student.id).await?;
    tx.commit().await?;
    Ok(OperationAndStudentResult {
        operation,
        student: updated_student,
    })
}

async fn fetch_operation_by_id_tx(
    tx: &mut Transaction<'_, Sqlite>,
    id: &str,
) -> Result<Operation, ApiError> {
    sqlx::query_as::<_, Operation>(
        r#"
        SELECT
          id, student_id, op_type, amount, reason_id,
          COALESCE(comment, '') AS comment,
          COALESCE(author_name, '') AS author_name,
          source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
        FROM operations WHERE id = ?;
        "#,
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| ApiError::not_found(format!("unknown operation: {id}")))
}

async fn fetch_operation_by_idempotency_tx(
    tx: &mut Transaction<'_, Sqlite>,
    key: &str,
) -> Result<Option<Operation>, ApiError> {
    sqlx::query_as::<_, Operation>(
        r#"
        SELECT
          id, student_id, op_type, amount, reason_id,
          COALESCE(comment, '') AS comment,
          COALESCE(author_name, '') AS author_name,
          source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
        FROM operations WHERE idempotency_key = ?;
        "#,
    )
    .bind(key)
    .fetch_optional(&mut **tx)
    .await
    .map_err(ApiError::from)
}

pub async fn bulk_operation(
    pool: &SqlitePool,
    input: BulkOperationInput,
) -> Result<BulkOperationResult, ApiError> {
    assert_op_type(&input.op_type)?;
    if input.items.is_empty() {
        return Ok(BulkOperationResult {
            operations: vec![],
            students: vec![],
        });
    }

    let bulk_key = input
        .bulk_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let effective_keys: Vec<String> = input
        .items
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            if let Some(ref k) = item.idempotency_key {
                let t = k.trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
            if let Some(ref bk) = bulk_key {
                return format!("{bk}:{}:{idx}", item.student_id);
            }
            new_id()
        })
        .collect();

    // Check duplicate keys within the same batch first.
    let mut seen_keys = HashSet::new();
    for key in &effective_keys {
        if !seen_keys.insert(key.clone()) {
            return Err(ApiError::validation(format!(
                "duplicate idempotency_key in bulk: {key}"
            )));
        }
    }

    let mut tx = pool.begin().await?;

    // Check idempotency against DB.
    let mut existing_ops = Vec::new();
    for key in &effective_keys {
        if let Some(op) = fetch_operation_by_idempotency_tx(&mut tx, key).await? {
            existing_ops.push(op);
        }
    }
    if let Some(ref bk) = bulk_key {
        if existing_ops.len() == effective_keys.len() {
            let mut affected_ids = Vec::new();
            let mut seen_s = HashSet::new();
            for op in &existing_ops {
                if seen_s.insert(op.student_id.clone()) {
                    affected_ids.push(op.student_id.clone());
                }
            }
            let mut students = Vec::with_capacity(affected_ids.len());
            for sid in &affected_ids {
                students.push(fetch_student_by_id_tx(&mut tx, sid).await?);
            }
            tx.commit().await?;
            return Ok(BulkOperationResult {
                operations: existing_ops,
                students,
            });
        }
        if !existing_ops.is_empty() {
            return Err(ApiError::conflict(format!(
                "bulkKey \"{bk}\" partially applied: {} of {} already exist",
                existing_ops.len(),
                effective_keys.len()
            )));
        }
    } else if let Some(first_dup) = existing_ops.first() {
        return Err(ApiError::conflict(format!(
            "idempotency_key already exists: {}",
            first_dup.idempotency_key
        )));
    }

    // Load and validate all referenced students and reasons.
    let mut students_map: HashMap<String, Student> = HashMap::new();
    let mut reasons_map: HashMap<i64, ReasonTemplate> = HashMap::new();
    let mut required_by_student: HashMap<String, i64> = HashMap::new();
    let mut ordered_student_ids: Vec<String> = Vec::new();

    for item in &input.items {
        assert_amount(item.amount)?;
        let comment = item.comment.as_deref().unwrap_or("");
        assert_comment(comment)?;

        if !students_map.contains_key(&item.student_id) {
            let st = fetch_student_by_id_tx(&mut tx, &item.student_id).await?;
            if st.status != "active" {
                return Err(ApiError::archived_student(format!(
                    "student is archived: {}",
                    item.student_id
                )));
            }
            ordered_student_ids.push(st.id.clone());
            students_map.insert(st.id.clone(), st);
        }

        if let Some(rid) = item.reason_id {
            if !reasons_map.contains_key(&rid) {
                let reason = fetch_reason_by_id_tx(&mut tx, rid).await?;
                reasons_map.insert(rid, reason);
            }
            if let Some(reason) = reasons_map.get(&rid) {
                assert_reason_compatible(reason, &input.op_type)?;
            }
        }

        *required_by_student
            .entry(item.student_id.clone())
            .or_insert(0) += item.amount;
    }

    // Pre-flight balance check for write_off (atomic all-or-nothing, collecting all lacking students).
    if input.op_type == "write_off" {
        let mut insufficient: Vec<InsufficientStudentDetail> = Vec::new();
        for sid in &ordered_student_ids {
            if let Some(st) = students_map.get(sid) {
                let required = required_by_student.get(sid).copied().unwrap_or(0);
                if st.balance < required {
                    insufficient.push(InsufficientStudentDetail {
                        student_id: st.id.clone(),
                        full_name: st.full_name.clone(),
                        balance: st.balance,
                        required,
                    });
                }
            }
        }
        if !insufficient.is_empty() {
            return Err(ApiError::insufficient_balance(
                "insufficient balance for write_off",
                Some(json!({ "insufficient": insufficient })),
            ));
        }
    }

    // Apply all operations + balance updates inside the transaction.
    let mut created_op_ids = Vec::with_capacity(input.items.len());
    for (idx, item) in input.items.iter().enumerate() {
        let op_id = new_id();
        let comment = item.comment.as_deref().unwrap_or("");
        let author_name = item.author_name.as_deref().unwrap_or("");
        let created_at = now_iso();
        let delta = if input.op_type == "accrual" {
            item.amount
        } else {
            -item.amount
        };

        sqlx::query(
            r#"
            INSERT INTO operations (
              id, student_id, op_type, amount, reason_id, comment, author_name,
              source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?);
            "#,
        )
        .bind(&op_id)
        .bind(&item.student_id)
        .bind(&input.op_type)
        .bind(item.amount)
        .bind(item.reason_id)
        .bind(comment)
        .bind(author_name)
        .bind(&effective_keys[idx])
        .bind(&bulk_key)
        .bind(&created_at)
        .execute(&mut *tx)
        .await?;

        sqlx::query("UPDATE students SET balance = balance + ? WHERE id = ?;")
            .bind(delta)
            .bind(&item.student_id)
            .execute(&mut *tx)
            .await?;

        created_op_ids.push(op_id);
    }

    let mut operations = Vec::with_capacity(created_op_ids.len());
    for oid in &created_op_ids {
        operations.push(fetch_operation_by_id_tx(&mut tx, oid).await?);
    }
    let mut students = Vec::with_capacity(ordered_student_ids.len());
    for sid in &ordered_student_ids {
        students.push(fetch_student_by_id_tx(&mut tx, sid).await?);
    }

    tx.commit().await?;
    Ok(BulkOperationResult {
        operations,
        students,
    })
}

pub async fn reverse_operation(
    pool: &SqlitePool,
    operation_id: &str,
    author_name: Option<String>,
) -> Result<OperationAndStudentResult, ApiError> {
    let mut tx = pool.begin().await?;
    let target = fetch_operation_by_id_tx(&mut tx, operation_id).await?;
    if target.op_type == "reversal" {
        return Err(ApiError::validation("cannot reverse a reversal operation"));
    }

    let already: Option<String> =
        sqlx::query_scalar("SELECT id FROM operations WHERE correction_of_id = ?;")
            .bind(&target.id)
            .fetch_optional(&mut *tx)
            .await?;
    if already.is_some() {
        return Err(ApiError::already_reversed("operation was already reversed"));
    }

    let student = fetch_student_by_id_tx(&mut tx, &target.student_id).await?;
    if student.status == "archived" {
        return Err(ApiError::archived_student(
            "cannot reverse operation of an archived student",
        ));
    }

    let rev_id = new_id();
    let rev_key = new_id();
    let undo_bulk_key = format!(
        "undo:{}",
        target.bulk_key.clone().unwrap_or_else(new_id)
    );
    let comment = format!("Reversal of {}", target.id);
    let author = author_name.unwrap_or_default();
    let created_at = now_iso();
    // Negative balance is explicitly allowed when reversing an accrual.
    let delta = if target.op_type == "accrual" {
        -target.amount
    } else {
        target.amount
    };

    sqlx::query(
        r#"
        INSERT INTO operations (
          id, student_id, op_type, amount, reason_id, comment, author_name,
          source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
        ) VALUES (?, ?, 'reversal', ?, NULL, ?, ?, ?, ?, ?, ?, ?);
        "#,
    )
    .bind(&rev_id)
    .bind(&target.student_id)
    .bind(target.amount)
    .bind(&comment)
    .bind(&author)
    .bind(&target.op_type)
    .bind(&rev_key)
    .bind(&target.id)
    .bind(&undo_bulk_key)
    .bind(&created_at)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE students SET balance = balance + ? WHERE id = ?;")
        .bind(delta)
        .bind(&target.student_id)
        .execute(&mut *tx)
        .await?;

    let operation = fetch_operation_by_id_tx(&mut tx, &rev_id).await?;
    let updated_student = fetch_student_by_id_tx(&mut tx, &target.student_id).await?;
    tx.commit().await?;
    Ok(OperationAndStudentResult {
        operation,
        student: updated_student,
    })
}

pub async fn bulk_reverse(
    pool: &SqlitePool,
    operation_ids: Vec<String>,
    author_name: Option<String>,
) -> Result<BulkReverseResult, ApiError> {
    let mut tx = pool.begin().await?;
    let author = author_name.unwrap_or_default();
    let mut seen_targets = HashSet::new();
    let mut reversed_ids = Vec::new();
    let mut skipped = Vec::new();
    let mut affected_student_ids = Vec::new();
    let mut seen_student_ids = HashSet::new();

    for id in operation_ids {
        if !seen_targets.insert(id.clone()) {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("operation was already reversed: {id}"),
            });
            continue;
        }

        let target = sqlx::query_as::<_, Operation>(
            r#"
            SELECT
              id, student_id, op_type, amount, reason_id,
              COALESCE(comment, '') AS comment,
              COALESCE(author_name, '') AS author_name,
              source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
            FROM operations WHERE id = ?;
            "#,
        )
        .bind(&id)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(target) = target else {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("unknown operation: {id}"),
            });
            continue;
        };

        if target.op_type == "reversal" || target.correction_of_id.is_some() {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("cannot reverse a reversal operation: {id}"),
            });
            continue;
        }

        let already: Option<String> =
            sqlx::query_scalar("SELECT id FROM operations WHERE correction_of_id = ?;")
                .bind(&target.id)
                .fetch_optional(&mut *tx)
                .await?;
        if already.is_some() {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("operation was already reversed: {id}"),
            });
            continue;
        }

        let student = sqlx::query_as::<_, Student>(
            r#"
            SELECT
              id, COALESCE(first_name, '') AS first_name, COALESCE(last_name, '') AS last_name,
              COALESCE(patronymic, '') AS patronymic, full_name,
              COALESCE(group_name, '') AS group_name, COALESCE(parent_phone, '') AS parent_phone,
              COALESCE(birth_date, '') AS birth_date, balance, status, created_at
            FROM students WHERE id = ?;
            "#,
        )
        .bind(&target.student_id)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(student) = student else {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("unknown student_id: {}", target.student_id),
            });
            continue;
        };

        if student.status != "active" {
            skipped.push(SkippedOp {
                id: id.clone(),
                reason: format!("student is archived: {}", target.student_id),
            });
            continue;
        }

        let rev_id = new_id();
        let rev_key = new_id();
        let undo_bulk_key = format!(
            "undo:{}",
            target.bulk_key.clone().unwrap_or_else(new_id)
        );
        let comment = format!("Reversal of {}", target.id);
        let created_at = now_iso();
        let delta = if target.op_type == "accrual" {
            -target.amount
        } else {
            target.amount
        };

        sqlx::query(
            r#"
            INSERT INTO operations (
              id, student_id, op_type, amount, reason_id, comment, author_name,
              source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
            ) VALUES (?, ?, 'reversal', ?, NULL, ?, ?, ?, ?, ?, ?, ?);
            "#,
        )
        .bind(&rev_id)
        .bind(&target.student_id)
        .bind(target.amount)
        .bind(&comment)
        .bind(&author)
        .bind(&target.op_type)
        .bind(&rev_key)
        .bind(&target.id)
        .bind(&undo_bulk_key)
        .bind(&created_at)
        .execute(&mut *tx)
        .await?;

        sqlx::query("UPDATE students SET balance = balance + ? WHERE id = ?;")
            .bind(delta)
            .bind(&target.student_id)
            .execute(&mut *tx)
            .await?;

        reversed_ids.push(rev_id);
        if seen_student_ids.insert(target.student_id.clone()) {
            affected_student_ids.push(target.student_id);
        }
    }

    let mut reversed = Vec::with_capacity(reversed_ids.len());
    for rid in &reversed_ids {
        reversed.push(fetch_operation_by_id_tx(&mut tx, rid).await?);
    }
    let mut students = Vec::with_capacity(affected_student_ids.len());
    for sid in &affected_student_ids {
        students.push(fetch_student_by_id_tx(&mut tx, sid).await?);
    }

    tx.commit().await?;
    Ok(BulkReverseResult {
        reversed,
        skipped,
        students,
    })
}

pub async fn create_reason(
    pool: &SqlitePool,
    input: CreateReasonInput,
) -> Result<ReasonTemplate, ApiError> {
    let label = assert_reason_label(&input.label)?;
    assert_reason_kind(&input.kind)?;
    assert_amount(input.default_amount)?;
    let is_quick = input.is_quick.unwrap_or(false);

    let mut tx = pool.begin().await?;
    let dup: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM reason_templates WHERE LOWER(TRIM(label)) = LOWER(TRIM(?));",
    )
    .bind(&label)
    .fetch_optional(&mut *tx)
    .await?;
    if dup.is_some() {
        return Err(ApiError::conflict(format!("reason already exists: {label}")));
    }

    let res = sqlx::query(
        "INSERT INTO reason_templates (label, kind, default_amount, is_active, is_quick) VALUES (?, ?, ?, 1, ?);",
    )
    .bind(&label)
    .bind(&input.kind)
    .bind(input.default_amount)
    .bind(is_quick)
    .execute(&mut *tx)
    .await?;

    let new_id = res.last_insert_rowid();
    let created = fetch_reason_by_id_tx(&mut tx, new_id).await?;
    tx.commit().await?;
    Ok(created)
}

pub async fn update_reason(
    pool: &SqlitePool,
    id: i64,
    input: UpdateReasonInput,
) -> Result<ReasonTemplate, ApiError> {
    let label = assert_reason_label(&input.label)?;
    assert_reason_kind(&input.kind)?;
    assert_amount(input.default_amount)?;

    let mut tx = pool.begin().await?;
    let existing = fetch_reason_by_id_tx(&mut tx, id).await?;

    let dup: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM reason_templates WHERE id != ? AND LOWER(TRIM(label)) = LOWER(TRIM(?));",
    )
    .bind(id)
    .bind(&label)
    .fetch_optional(&mut *tx)
    .await?;
    if dup.is_some() {
        return Err(ApiError::conflict(format!("reason already exists: {label}")));
    }

    if input.kind != existing.kind {
        let usage: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM operations WHERE reason_id = ?;")
                .bind(id)
                .fetch_one(&mut *tx)
                .await?;
        if usage > 0 {
            return Err(ApiError::reason_in_use(
                "reason kind cannot be changed while in use: create a new reason and deactivate this one",
            ));
        }
    }

    let is_quick = input.is_quick.unwrap_or(existing.is_quick);
    sqlx::query(
        "UPDATE reason_templates SET label = ?, kind = ?, default_amount = ?, is_quick = ? WHERE id = ?;",
    )
    .bind(&label)
    .bind(&input.kind)
    .bind(input.default_amount)
    .bind(is_quick)
    .bind(id)
    .execute(&mut *tx)
    .await?;

    let updated = fetch_reason_by_id_tx(&mut tx, id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn set_reason_active(
    pool: &SqlitePool,
    id: i64,
    is_active: bool,
) -> Result<ReasonTemplate, ApiError> {
    let mut tx = pool.begin().await?;
    let _ = fetch_reason_by_id_tx(&mut tx, id).await?;
    sqlx::query("UPDATE reason_templates SET is_active = ? WHERE id = ?;")
        .bind(is_active)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let updated = fetch_reason_by_id_tx(&mut tx, id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn set_reason_quick(
    pool: &SqlitePool,
    id: i64,
    is_quick: bool,
) -> Result<ReasonTemplate, ApiError> {
    let mut tx = pool.begin().await?;
    let _ = fetch_reason_by_id_tx(&mut tx, id).await?;
    sqlx::query("UPDATE reason_templates SET is_quick = ? WHERE id = ?;")
        .bind(is_quick)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let updated = fetch_reason_by_id_tx(&mut tx, id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn delete_reason(pool: &SqlitePool, id: i64) -> Result<(), ApiError> {
    let mut tx = pool.begin().await?;
    let _ = fetch_reason_by_id_tx(&mut tx, id).await?;
    let usage: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM operations WHERE reason_id = ?;")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if usage > 0 {
        return Err(ApiError::reason_in_use(format!(
            "reason is in use: operations={usage}"
        )));
    }
    sqlx::query("DELETE FROM reason_templates WHERE id = ?;")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn create_group(
    pool: &SqlitePool,
    name: &str,
    schedule: Option<GroupScheduleInput>,
) -> Result<GroupInfo, ApiError> {
    let title = assert_group_title_required(name)?;
    let sched = assert_group_schedule(&schedule.unwrap_or_default())?;

    let mut tx = pool.begin().await?;
    let dup: Option<i64> = sqlx::query_scalar("SELECT id FROM groups WHERE name = ?;")
        .bind(&title)
        .fetch_optional(&mut *tx)
        .await?;
    if dup.is_some() {
        return Err(ApiError::conflict(format!("group already exists: {title}")));
    }

    sqlx::query("INSERT INTO groups (name, weekday, time) VALUES (?, ?, ?);")
        .bind(&title)
        .bind(&sched.0)
        .bind(&sched.1)
        .execute(&mut *tx)
        .await?;

    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    groups
        .into_iter()
        .find(|g| g.name == title)
        .ok_or_else(|| ApiError::internal("failed to load created group"))
}

pub async fn set_group_schedule(
    pool: &SqlitePool,
    name: &str,
    schedule: GroupScheduleInput,
) -> Result<GroupInfo, ApiError> {
    let title = assert_group_title_required(name)?;
    let sched = assert_group_schedule(&schedule)?;

    let mut tx = pool.begin().await?;
    ensure_group_row_tx(&mut tx, &title).await?;
    sqlx::query("UPDATE groups SET weekday = ?, time = ? WHERE name = ?;")
        .bind(&sched.0)
        .bind(&sched.1)
        .bind(&title)
        .execute(&mut *tx)
        .await?;

    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;
    groups
        .into_iter()
        .find(|g| g.name == title)
        .ok_or_else(|| ApiError::internal("failed to load updated group"))
}

pub async fn rename_group(
    pool: &SqlitePool,
    old_name: &str,
    new_name: &str,
) -> Result<GroupsAndStudentsResult, ApiError> {
    let from = old_name.trim();
    let to = assert_group_title_required(new_name)?;

    let mut tx = pool.begin().await?;
    let in_groups: Option<GroupRow> = sqlx::query_as(
        "SELECT id, name, COALESCE(weekday, '') AS weekday, COALESCE(time, '') AS time FROM groups WHERE name = ?;",
    )
    .bind(from)
    .fetch_optional(&mut *tx)
    .await?;
    let in_students: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM students WHERE group_name = ?;")
            .bind(from)
            .fetch_one(&mut *tx)
            .await?;

    if in_groups.is_none() && in_students == 0 {
        return Err(ApiError::not_found(format!("unknown group: {from}")));
    }

    if from != to {
        let target_in_groups: Option<i64> =
            sqlx::query_scalar("SELECT id FROM groups WHERE name = ?;")
                .bind(&to)
                .fetch_optional(&mut *tx)
                .await?;
        let target_in_students: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM students WHERE group_name = ?;")
                .bind(&to)
                .fetch_one(&mut *tx)
                .await?;
        if target_in_groups.is_some() || target_in_students > 0 {
            return Err(ApiError::conflict(format!("group already exists: {to}")));
        }

        let weekday = in_groups.as_ref().map(|g| g.weekday.clone()).unwrap_or_default();
        let time = in_groups.as_ref().map(|g| g.time.clone()).unwrap_or_default();

        sqlx::query("DELETE FROM groups WHERE name = ?;")
            .bind(from)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO groups (name, weekday, time) VALUES (?, ?, ?);")
            .bind(&to)
            .bind(&weekday)
            .bind(&time)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE students SET group_name = ? WHERE group_name = ?;")
            .bind(&to)
            .bind(from)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE group_members SET group_name = ? WHERE group_name = ?;")
            .bind(&to)
            .bind(from)
            .execute(&mut *tx)
            .await?;
    }

    let groups = fetch_groups_info_tx(&mut tx).await?;
    let students = fetch_students_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(GroupsAndStudentsResult { groups, students })
}

pub async fn delete_group(
    pool: &SqlitePool,
    name: &str,
) -> Result<GroupsAndStudentsResult, ApiError> {
    let title = name.trim();
    let mut tx = pool.begin().await?;
    let in_groups: Option<i64> = sqlx::query_scalar("SELECT id FROM groups WHERE name = ?;")
        .bind(title)
        .fetch_optional(&mut *tx)
        .await?;
    let in_students: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM students WHERE group_name = ?;")
            .bind(title)
            .fetch_one(&mut *tx)
            .await?;

    if in_groups.is_none() && in_students == 0 {
        return Err(ApiError::not_found(format!("unknown group: {title}")));
    }

    sqlx::query("DELETE FROM groups WHERE name = ?;")
        .bind(title)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM group_members WHERE group_name = ?;")
        .bind(title)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE students SET group_name = '' WHERE group_name = ?;")
        .bind(title)
        .execute(&mut *tx)
        .await?;

    let groups = fetch_groups_info_tx(&mut tx).await?;
    let students = fetch_students_tx(&mut tx).await?;
    tx.commit().await?;
    Ok(GroupsAndStudentsResult { groups, students })
}

pub async fn export_snapshot(pool: &SqlitePool) -> Result<DbSnapshot, ApiError> {
    let mut tx = pool.begin().await?;
    let students = fetch_students_tx(&mut tx).await?;
    let operations = fetch_operations_tx(&mut tx).await?;
    let reasons = fetch_reasons_tx(&mut tx).await?;
    let teachers = sqlx::query_as::<_, Teacher>("SELECT id, name FROM teachers ORDER BY id;")
        .fetch_all(&mut *tx)
        .await?;
    let groups = sqlx::query_as::<_, GroupRow>(
        "SELECT id, name, COALESCE(weekday, '') AS weekday, COALESCE(time, '') AS time FROM groups ORDER BY id;",
    )
    .fetch_all(&mut *tx)
    .await?;
    let group_members = sqlx::query_as::<_, GroupMember>(
        "SELECT student_id, group_name FROM group_members ORDER BY rowid;",
    )
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(DbSnapshot {
        students,
        operations,
        reasons,
        teachers,
        groups,
        group_members,
        presets: vec![],
    })
}

pub async fn export_backup_json(pool: &SqlitePool) -> Result<String, ApiError> {
    let snap = export_snapshot(pool).await?;
    serde_json::to_string_pretty(&snap).map_err(ApiError::from)
}

// ---------------------------------------------------------------------------
// JSON backup import (two-level validation + v0.1.8 preset merge + FK-safe write)
// ---------------------------------------------------------------------------

pub async fn import_backup_json(
    pool: &SqlitePool,
    json_str: &str,
) -> Result<ImportBackupResult, ApiError> {
    let parsed: Value = serde_json::from_str(json_str)
        .map_err(|_| ApiError::invalid_json("importJson: invalid JSON"))?;

    let (snapshot, repair_notes) = validate_and_normalize_snapshot(&parsed)?;

    let mut tx = pool.begin().await?;

    // Delete reversals BEFORE base operations because correction_of_id REFERENCES operations(id) without ON DELETE CASCADE.
    sqlx::query("DELETE FROM operations WHERE correction_of_id IS NOT NULL;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM operations;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM group_members;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM students;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM groups;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM reason_templates;")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM teachers;")
        .execute(&mut *tx)
        .await?;

    for t in &snapshot.teachers {
        sqlx::query("INSERT INTO teachers (id, name) VALUES (?, ?);")
            .bind(t.id)
            .bind(&t.name)
            .execute(&mut *tx)
            .await?;
    }

    for r in &snapshot.reasons {
        sqlx::query(
            "INSERT INTO reason_templates (id, label, kind, default_amount, is_active, is_quick) VALUES (?, ?, ?, ?, ?, ?);",
        )
        .bind(r.id)
        .bind(&r.label)
        .bind(&r.kind)
        .bind(r.default_amount)
        .bind(r.is_active)
        .bind(r.is_quick)
        .execute(&mut *tx)
        .await?;
    }

    for s in &snapshot.students {
        sqlx::query(
            r#"
            INSERT INTO students (
              id, first_name, last_name, patronymic, full_name,
              group_name, parent_phone, birth_date, balance, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            "#,
        )
        .bind(&s.id)
        .bind(&s.first_name)
        .bind(&s.last_name)
        .bind(&s.patronymic)
        .bind(&s.full_name)
        .bind(&s.group_name)
        .bind(&s.parent_phone)
        .bind(&s.birth_date)
        .bind(s.balance)
        .bind(&s.status)
        .bind(&s.created_at)
        .execute(&mut *tx)
        .await?;
    }

    for g in &snapshot.groups {
        sqlx::query("INSERT INTO groups (id, name, weekday, time) VALUES (?, ?, ?, ?);")
            .bind(g.id)
            .bind(&g.name)
            .bind(&g.weekday)
            .bind(&g.time)
            .execute(&mut *tx)
            .await?;
    }

    for m in &snapshot.group_members {
        sqlx::query("INSERT INTO group_members (student_id, group_name) VALUES (?, ?);")
            .bind(&m.student_id)
            .bind(&m.group_name)
            .execute(&mut *tx)
            .await?;
    }

    // Two-pass insert: base operations (correction_of_id IS NULL) BEFORE reversals.
    for op in snapshot
        .operations
        .iter()
        .filter(|o| o.correction_of_id.is_none())
    {
        insert_operation_row_tx(&mut tx, op).await?;
    }
    for op in snapshot
        .operations
        .iter()
        .filter(|o| o.correction_of_id.is_some())
    {
        insert_operation_row_tx(&mut tx, op).await?;
    }

    let students = fetch_students_tx(&mut tx).await?;
    let operations = fetch_operations_tx(&mut tx).await?;
    let reasons = fetch_reasons_tx(&mut tx).await?;
    let groups = fetch_groups_info_tx(&mut tx).await?;
    tx.commit().await?;

    Ok(ImportBackupResult {
        state: BootstrapState {
            students,
            operations,
            reasons,
            groups,
            repair_notes: vec![],
        },
        repair_notes,
    })
}

async fn insert_operation_row_tx(
    tx: &mut Transaction<'_, Sqlite>,
    op: &Operation,
) -> Result<(), ApiError> {
    sqlx::query(
        r#"
        INSERT INTO operations (
          id, student_id, op_type, amount, reason_id, comment, author_name,
          source_op_type, idempotency_key, correction_of_id, bulk_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        "#,
    )
    .bind(&op.id)
    .bind(&op.student_id)
    .bind(&op.op_type)
    .bind(op.amount)
    .bind(op.reason_id)
    .bind(&op.comment)
    .bind(&op.author_name)
    .bind(&op.source_op_type)
    .bind(&op.idempotency_key)
    .bind(&op.correction_of_id)
    .bind(&op.bulk_key)
    .bind(&op.created_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

fn validate_and_normalize_snapshot(root: &Value) -> Result<(DbSnapshot, Vec<String>), ApiError> {
    let Some(obj) = root.as_object() else {
        return Err(ApiError::validation("importJson: missing students/operations arrays"));
    };
    let Some(students_arr) = obj.get("students").and_then(|v| v.as_array()) else {
        return Err(ApiError::validation("importJson: missing students/operations arrays"));
    };
    let Some(ops_arr) = obj.get("operations").and_then(|v| v.as_array()) else {
        return Err(ApiError::validation("importJson: missing students/operations arrays"));
    };

    let reasons_arr = obj.get("reasons").and_then(|v| v.as_array());
    let presets_arr = obj.get("presets").and_then(|v| v.as_array());
    let groups_arr = obj.get("groups").and_then(|v| v.as_array());
    let members_arr = obj.get("group_members").and_then(|v| v.as_array());
    let teachers_arr = obj.get("teachers").and_then(|v| v.as_array());

    let mut errors: Vec<String> = Vec::new();

    // ---- Students ----
    let mut student_ids: HashSet<String> = HashSet::new();
    let mut norm_students: Vec<Student> = Vec::with_capacity(students_arr.len());

    for raw in students_arr {
        let st = raw.as_object();
        let id_val = st.and_then(|m| m.get("id")).and_then(|v| v.as_str());
        let id = match id_val {
            Some(s) if !s.trim().is_empty() => s.to_string(),
            _ => {
                errors.push("student id is required".to_string());
                continue;
            }
        };
        if !student_ids.insert(id.clone()) {
            errors.push(format!("duplicate student id: {id}"));
        }

        let full_name = st
            .and_then(|m| m.get("full_name"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("");
        if full_name.is_empty() {
            errors.push(format!("student {id}: full_name is required"));
        }

        let group_name = match st.and_then(|m| m.get("group_name")).and_then(|v| v.as_str()) {
            Some(g) => {
                let g_trim = g.trim();
                if g_trim.chars().count() > MAX_GROUP_LEN {
                    errors.push(format!(
                        "student {id}: group_name must be at most {MAX_GROUP_LEN} characters"
                    ));
                }
                g_trim.to_string()
            }
            None => {
                errors.push(format!("student {id}: group_name is required"));
                String::new()
            }
        };

        let status = st
            .and_then(|m| m.get("status"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if status != "active" && status != "archived" {
            errors.push(format!("student {id}: student status must be active or archived"));
        }

        let created_at = st
            .and_then(|m| m.get("created_at"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !is_valid_iso_timestamp(created_at) {
            errors.push(format!("student {id}: student created_at is invalid"));
        }

        let balance = match st.and_then(|m| m.get("balance")).and_then(|v| v.as_i64()) {
            Some(b) => b,
            None => {
                errors.push(format!("student {id}: student balance must be an integer"));
                0
            }
        };

        norm_students.push(Student {
            id,
            first_name: st
                .and_then(|m| m.get("first_name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            last_name: st
                .and_then(|m| m.get("last_name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            patronymic: st
                .and_then(|m| m.get("patronymic"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            full_name: full_name.to_string(),
            group_name,
            parent_phone: st
                .and_then(|m| m.get("parent_phone"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            birth_date: st
                .and_then(|m| m.get("birth_date"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            balance,
            status: status.to_string(),
            created_at: created_at.to_string(),
        });
    }

    // ---- Reasons (fallback to SEED_REASONS when missing/empty, e.g. robbo-test-data.json) ----
    let mut norm_reasons: Vec<ReasonTemplate> = Vec::new();
    let mut reason_by_id: HashMap<i64, ReasonTemplate> = HashMap::new();
    let mut seen_reason_labels: HashSet<String> = HashSet::new();

    if let Some(arr) = reasons_arr.filter(|a| !a.is_empty()) {
        for raw in arr {
            let r = raw.as_object();
            let rid = match r.and_then(|m| m.get("id")).and_then(|v| v.as_i64()) {
                Some(n) if n > 0 => n,
                _ => {
                    errors.push("reason id must be a positive integer".to_string());
                    continue;
                }
            };
            if reason_by_id.contains_key(&rid) {
                errors.push(format!("duplicate reason id: {rid}"));
            }

            let label = r
                .and_then(|m| m.get("label"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            if label.is_empty() {
                errors.push(format!("reason {rid}: reason label is required"));
            } else {
                if label.chars().count() > MAX_REASON_LEN {
                    errors.push(format!(
                        "reason {rid}: reason label must be at most {MAX_REASON_LEN} characters"
                    ));
                }
                let low = label.to_lowercase();
                if !seen_reason_labels.insert(low) {
                    errors.push(format!("reason already exists: {label}"));
                }
            }

            let kind = r
                .and_then(|m| m.get("kind"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if kind != "accrual" && kind != "write_off" && kind != "any" {
                errors.push(format!(
                    "reason {rid}: reason kind must be accrual, write_off or any"
                ));
            }

            let default_amount = match r
                .and_then(|m| m.get("default_amount"))
                .and_then(|v| v.as_i64())
            {
                Some(a) if (MIN_AMOUNT..=MAX_AMOUNT).contains(&a) => a,
                Some(_) => {
                    errors.push(format!(
                        "reason {rid}: amount must be between {MIN_AMOUNT} and {MAX_AMOUNT}"
                    ));
                    1
                }
                None => {
                    errors.push(format!("reason {rid}: amount must be an integer"));
                    1
                }
            };

            let is_active = match r
                .and_then(|m| m.get("is_active"))
                .and_then(|v| v.as_bool())
            {
                Some(b) => b,
                None => {
                    errors.push(format!("reason {rid}: reason is_active must be a boolean"));
                    true
                }
            };

            let is_quick = r
                .and_then(|m| m.get("is_quick"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let tmpl = ReasonTemplate {
                id: rid,
                label: label.to_string(),
                kind: kind.to_string(),
                default_amount,
                is_active,
                is_quick,
            };
            reason_by_id.entry(rid).or_insert_with(|| tmpl.clone());
            norm_reasons.push(tmpl);
        }
    } else {
        norm_reasons = default_seed_reasons();
        for r in &norm_reasons {
            reason_by_id.insert(r.id, r.clone());
            seen_reason_labels.insert(r.label.trim().to_lowercase());
        }
    }

    // ---- Legacy v0.1.8 Presets (validate Level 1, then merge into reason_templates) ----
    struct ValidPreset {
        label: String,
        amount: i64,
        reason_id: Option<i64>,
    }
    let mut valid_presets: Vec<ValidPreset> = Vec::new();
    if let Some(arr) = presets_arr {
        let mut seen_preset_ids: HashSet<String> = HashSet::new();
        let mut seen_preset_labels: HashSet<String> = HashSet::new();
        for raw in arr {
            let p = raw.as_object();
            let pid = p
                .and_then(|m| m.get("id"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty());
            let pid_str = match pid {
                Some(s) => {
                    if !seen_preset_ids.insert(s.to_string()) {
                        errors.push(format!("duplicate preset id: {s}"));
                    }
                    s
                }
                None => {
                    errors.push("preset id is required".to_string());
                    "#unknown"
                }
            };

            let label = p
                .and_then(|m| m.get("label"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            if label.is_empty() {
                errors.push(format!("preset {pid_str}: preset label is required"));
            } else {
                if label.chars().count() > MAX_REASON_LEN {
                    errors.push(format!(
                        "preset {pid_str}: preset label must be at most {MAX_REASON_LEN} characters"
                    ));
                }
                if !seen_preset_labels.insert(label.to_lowercase()) {
                    errors.push(format!("preset already exists: {label}"));
                }
            }

            let amount = match p.and_then(|m| m.get("amount")).and_then(|v| v.as_i64()) {
                Some(a) if (MIN_AMOUNT..=MAX_AMOUNT).contains(&a) => a,
                Some(_) => {
                    errors.push(format!(
                        "preset {pid_str}: amount must be between {MIN_AMOUNT} and {MAX_AMOUNT}"
                    ));
                    1
                }
                None => {
                    errors.push(format!("preset {pid_str}: amount must be an integer"));
                    1
                }
            };

            let mut preset_reason_id: Option<i64> = None;
            if let Some(rid_val) = p.and_then(|m| m.get("reason_id")).filter(|v| !v.is_null()) {
                match rid_val.as_i64() {
                    Some(rid) => match reason_by_id.get(&rid) {
                        None => {
                            errors.push(format!("preset {pid_str}: unknown reason_id: {rid}"));
                        }
                        Some(reason) => {
                            if reason.kind != "accrual" && reason.kind != "any" {
                                errors.push(format!(
                                    "preset {pid_str}: reason \"{}\" cannot be used for accrual",
                                    reason.label
                                ));
                            } else {
                                preset_reason_id = Some(rid);
                            }
                        }
                    },
                    None => {
                        errors.push(format!(
                            "preset {pid_str}: unknown reason_id: {rid_val}"
                        ));
                    }
                }
            }

            valid_presets.push(ValidPreset {
                label: label.to_string(),
                amount,
                reason_id: preset_reason_id,
            });
        }
    }

    // ---- Operations ----
    let mut op_counts: HashMap<String, usize> = HashMap::new();
    let mut op_by_id: HashMap<String, &serde_json::Map<String, Value>> = HashMap::new();
    for raw in ops_arr {
        if let Some(m) = raw.as_object() {
            if let Some(oid) = m.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                *op_counts.entry(oid.to_string()).or_insert(0) += 1;
                op_by_id.entry(oid.to_string()).or_insert(m);
            }
        }
    }

    let mut seen_idem_keys: HashSet<String> = HashSet::new();
    let mut reversal_targets: HashSet<String> = HashSet::new();
    let mut norm_ops: Vec<Operation> = Vec::with_capacity(ops_arr.len());

    for raw in ops_arr {
        let op = raw.as_object();
        let raw_id = op.and_then(|m| m.get("id")).and_then(|v| v.as_str());
        let oid = match raw_id {
            Some(s) if !s.trim().is_empty() => {
                if op_counts.get(s).copied().unwrap_or(0) > 1 {
                    errors.push(format!("duplicate operation id: {s}"));
                }
                s.to_string()
            }
            _ => {
                errors.push("operation id is required".to_string());
                "#unknown".to_string()
            }
        };

        let idem_key = match op
            .and_then(|m| m.get("idempotency_key"))
            .and_then(|v| v.as_str())
        {
            Some(k) if !k.trim().is_empty() => {
                if !seen_idem_keys.insert(k.to_string()) {
                    errors.push(format!("operation {oid}: duplicate idempotency_key: {k}"));
                }
                k.to_string()
            }
            _ => {
                errors.push(format!("operation {oid}: idempotency_key is required"));
                String::new()
            }
        };

        let amount = match op.and_then(|m| m.get("amount")).and_then(|v| v.as_i64()) {
            Some(a) if (MIN_AMOUNT..=MAX_AMOUNT).contains(&a) => a,
            Some(_) => {
                errors.push(format!(
                    "operation {oid}: amount must be between {MIN_AMOUNT} and {MAX_AMOUNT}"
                ));
                1
            }
            None => {
                errors.push(format!("operation {oid}: amount must be an integer"));
                1
            }
        };

        let op_type = op
            .and_then(|m| m.get("op_type"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if op_type != "accrual" && op_type != "write_off" && op_type != "reversal" {
            errors.push(format!(
                "operation {oid}: operation op_type must be accrual, write_off or reversal"
            ));
        }

        let student_id = match op
            .and_then(|m| m.get("student_id"))
            .and_then(|v| v.as_str())
        {
            Some(sid) if student_ids.contains(sid) => sid.to_string(),
            other => {
                errors.push(format!(
                    "operation {oid}: unknown student_id: {}",
                    other.unwrap_or("null")
                ));
                String::new()
            }
        };

        let reason_id = match op.and_then(|m| m.get("reason_id")).filter(|v| !v.is_null()) {
            None => None,
            Some(v) => match v.as_i64() {
                Some(rid) if reason_by_id.contains_key(&rid) => Some(rid),
                _ => {
                    errors.push(format!("operation {oid}: unknown reason_id: {v}"));
                    None
                }
            },
        };

        let source_op_type = op
            .and_then(|m| m.get("source_op_type"))
            .and_then(|v| v.as_str())
            .map(str::to_string);

        let correction_of_id = match op
            .and_then(|m| m.get("correction_of_id"))
            .filter(|v| !v.is_null())
        {
            None => None,
            Some(v) => match v.as_str() {
                Some(target_id) => {
                    if target_id == oid {
                        errors.push(format!(
                            "operation {oid}: cannot reverse self: {target_id}"
                        ));
                    } else if let Some(target) = op_by_id.get(target_id) {
                        let t_type = target.get("op_type").and_then(|x| x.as_str()).unwrap_or("");
                        if t_type == "reversal" {
                            errors.push(format!(
                                "operation {oid}: cannot reverse a reversal operation"
                            ));
                        }
                        if !reversal_targets.insert(target_id.to_string()) {
                            errors.push(format!(
                                "operation {oid}: operation was already reversed"
                            ));
                        }
                        if source_op_type.as_deref() != Some(t_type) {
                            errors.push(format!(
                                "operation {oid}: reversal source_op_type mismatch"
                            ));
                        }
                    } else {
                        errors.push(format!("operation {oid}: unknown operation: {target_id}"));
                    }
                    Some(target_id.to_string())
                }
                None => {
                    errors.push(format!("operation {oid}: unknown operation: {v}"));
                    None
                }
            },
        };

        let created_at = op
            .and_then(|m| m.get("created_at"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(now_iso);

        norm_ops.push(Operation {
            id: oid,
            student_id,
            op_type: op_type.to_string(),
            amount,
            reason_id,
            comment: op
                .and_then(|m| m.get("comment"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            author_name: op
                .and_then(|m| m.get("author_name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            source_op_type,
            idempotency_key: idem_key,
            correction_of_id,
            bulk_key: op
                .and_then(|m| m.get("bulk_key"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
            created_at,
        });
    }

    // ---- Groups ----
    let mut norm_groups: Vec<GroupRow> = Vec::new();
    let mut seen_group_ids: HashSet<i64> = HashSet::new();
    let mut seen_group_names: HashSet<String> = HashSet::new();
    if let Some(arr) = groups_arr {
        let mut max_gid: i64 = 0;
        for raw in arr {
            if let Some(id) = raw.as_object().and_then(|m| m.get("id")).and_then(|v| v.as_i64()) {
                if id > max_gid {
                    max_gid = id;
                }
            }
        }

        for raw in arr {
            let g = raw.as_object();
            let raw_id = g.and_then(|m| m.get("id")).and_then(|v| v.as_i64()).unwrap_or(0);
            let gid = if raw_id > 0 {
                if !seen_group_ids.insert(raw_id) {
                    errors.push(format!("duplicate group id: {raw_id}"));
                }
                raw_id
            } else {
                max_gid += 1;
                while !seen_group_ids.insert(max_gid) {
                    max_gid += 1;
                }
                max_gid
            };

            let name = g
                .and_then(|m| m.get("name"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            if name.is_empty() {
                errors.push("group_name is required".to_string());
            } else {
                if name.chars().count() > MAX_GROUP_LEN {
                    errors.push(format!(
                        "group_name must be at most {MAX_GROUP_LEN} characters"
                    ));
                }
                if !seen_group_names.insert(name.to_string()) {
                    errors.push(format!("group already exists: {name}"));
                }
            }

            let weekday = g
                .and_then(|m| m.get("weekday"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if !weekday.is_empty() && !WEEKDAYS.contains(&weekday) {
                errors.push(format!(
                    "group {}: group weekday must be one of {}",
                    if name.is_empty() {
                        gid.to_string()
                    } else {
                        name.to_string()
                    },
                    WEEKDAYS.join(", ")
                ));
            }

            let time = g
                .and_then(|m| m.get("time"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if !time.is_empty() && !is_valid_hhmm(time) {
                errors.push(format!(
                    "group {}: group time must be HH:MM",
                    if name.is_empty() {
                        gid.to_string()
                    } else {
                        name.to_string()
                    }
                ));
            }

            norm_groups.push(GroupRow {
                id: gid,
                name: name.to_string(),
                weekday: weekday.to_string(),
                time: time.to_string(),
            });
        }
    }

    if !errors.is_empty() {
        let count = errors.len();
        let shown: Vec<String> = errors.into_iter().take(20).collect();
        let tail = if count > 20 {
            format!("; and {} more", count - 20)
        } else {
            String::new()
        };
        let msg = format!("importJson: {}{}", shown.join("; "), tail);
        return Err(ApiError::validation_with_details(msg, json!(shown)));
    }

    // ---- Merge legacy presets into unified reason_templates (is_quick = true) ----
    if !valid_presets.is_empty() {
        let mut max_rid = norm_reasons.iter().map(|r| r.id).max().unwrap_or(0);
        for p in valid_presets {
            let low = p.label.trim().to_lowercase();
            let mut merged_idx: Option<usize> = None;
            if let Some(rid) = p.reason_id {
                if let Some(idx) = norm_reasons.iter().position(|r| {
                    r.id == rid
                        && r.label.trim().to_lowercase() == low
                        && r.default_amount == p.amount
                        && (r.kind == "accrual" || r.kind == "any")
                }) {
                    merged_idx = Some(idx);
                }
            }
            if merged_idx.is_none() {
                if let Some(idx) = norm_reasons.iter().position(|r| {
                    r.label.trim().to_lowercase() == low
                        && r.default_amount == p.amount
                        && (r.kind == "accrual" || r.kind == "any")
                }) {
                    merged_idx = Some(idx);
                }
            }

            if let Some(idx) = merged_idx {
                norm_reasons[idx].is_quick = true;
            } else {
                let kind = p
                    .reason_id
                    .and_then(|rid| reason_by_id.get(&rid))
                    .map(|r| r.kind.clone())
                    .unwrap_or_else(|| "accrual".to_string());
                let final_label =
                    disambiguate_preset_label(&p.label, p.amount, &mut seen_reason_labels);
                max_rid += 1;
                let inserted = ReasonTemplate {
                    id: max_rid,
                    label: final_label,
                    kind,
                    default_amount: p.amount,
                    is_active: true,
                    is_quick: true,
                };
                reason_by_id.insert(inserted.id, inserted.clone());
                norm_reasons.push(inserted);
            }
        }
    }

    // ---- Teachers ----
    let mut norm_teachers: Vec<Teacher> = Vec::new();
    if let Some(arr) = teachers_arr.filter(|a| !a.is_empty()) {
        for (i, raw) in arr.iter().enumerate() {
            if let Some(m) = raw.as_object() {
                let tid = m.get("id").and_then(|v| v.as_i64()).unwrap_or((i + 1) as i64);
                let name = m
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Учитель")
                    .to_string();
                norm_teachers.push(Teacher { id: tid, name });
            }
        }
    }
    if norm_teachers.is_empty() {
        norm_teachers = default_seed_teachers();
    }

    // ---- Group members (keep valid student references, deduplicated) ----
    let mut norm_members: Vec<GroupMember> = Vec::new();
    let mut seen_members: HashSet<(String, String)> = HashSet::new();
    if let Some(arr) = members_arr {
        for raw in arr {
            if let Some(m) = raw.as_object() {
                let sid = m.get("student_id").and_then(|v| v.as_str()).unwrap_or("");
                let gname = m
                    .get("group_name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("");
                if student_ids.contains(sid)
                    && !gname.is_empty()
                    && gname.chars().count() <= MAX_GROUP_LEN
                    && seen_members.insert((sid.to_string(), gname.to_string()))
                {
                    norm_members.push(GroupMember {
                        student_id: sid.to_string(),
                        group_name: gname.to_string(),
                    });
                }
            }
        }
    } else {
        for st in &norm_students {
            if !st.group_name.is_empty()
                && seen_members.insert((st.id.clone(), st.group_name.clone()))
            {
                norm_members.push(GroupMember {
                    student_id: st.id.clone(),
                    group_name: st.group_name.clone(),
                });
            }
        }
    }

    // ---- Level 2: Balance drift repair (NOT an error) ----
    let mut expected_map: HashMap<String, i64> = HashMap::new();
    for op in &norm_ops {
        let delta = operation_effect(&op.op_type, op.amount, op.source_op_type.as_deref());
        *expected_map.entry(op.student_id.clone()).or_insert(0) += delta;
    }

    let mut repair_notes: Vec<String> = Vec::new();
    for st in &mut norm_students {
        let expected = expected_map.get(&st.id).copied().unwrap_or(0);
        if st.balance != expected {
            repair_notes.push(format!(
                "Баланс «{}»: было {}, стало {} (пересчитан по операциям)",
                st.full_name, st.balance, expected
            ));
            st.balance = expected;
        }
    }

    Ok((
        DbSnapshot {
            students: norm_students,
            operations: norm_ops,
            reasons: norm_reasons,
            teachers: norm_teachers,
            groups: norm_groups,
            group_members: norm_members,
            presets: vec![],
        },
        repair_notes,
    ))
}

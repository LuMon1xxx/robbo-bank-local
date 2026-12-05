use crate::backup::{self, BackupState};
use crate::error::ApiError;
use crate::models::{
    AddOperationInput, BackupCreatedResponse, BackupInfoResponse, BootstrapState,
    BulkOperationInput, BulkOperationResult, BulkReverseResult, CreateReasonInput,
    CreateStudentInput, GroupInfo, GroupScheduleInput, GroupsAndStudentsResult, ImportBackupResult,
    OperationAndStudentResult, ReasonTemplate, StudentAndGroupsResult, StudentsAndGroupsResult,
    UpdateReasonInput, UpdateStudentInput,
};
use crate::repo;
use sqlx::SqlitePool;
use std::sync::Mutex;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

pub struct AppDbState {
    pub pool: SqlitePool,
    pub boot_repair_notes: Mutex<Vec<String>>,
}

#[tauri::command]
pub async fn get_bootstrap_state(
    db: State<'_, AppDbState>,
) -> Result<BootstrapState, ApiError> {
    let notes = {
        let mut guard = db
            .boot_repair_notes
            .lock()
            .map_err(|_| ApiError::internal("repair notes lock poisoned"))?;
        std::mem::take(&mut *guard)
    };
    repo::get_bootstrap_state(&db.pool, notes).await
}

#[tauri::command]
pub async fn create_student(
    db: State<'_, AppDbState>,
    input: CreateStudentInput,
) -> Result<StudentAndGroupsResult, ApiError> {
    repo::create_student(&db.pool, input).await
}

#[tauri::command]
pub async fn update_student(
    db: State<'_, AppDbState>,
    id: String,
    input: UpdateStudentInput,
) -> Result<StudentAndGroupsResult, ApiError> {
    repo::update_student(&db.pool, &id, input).await
}

#[tauri::command]
pub async fn archive_student(
    db: State<'_, AppDbState>,
    id: String,
) -> Result<StudentAndGroupsResult, ApiError> {
    repo::archive_student(&db.pool, &id).await
}

#[tauri::command]
pub async fn restore_student(
    db: State<'_, AppDbState>,
    id: String,
) -> Result<StudentAndGroupsResult, ApiError> {
    repo::restore_student(&db.pool, &id).await
}

#[tauri::command]
pub async fn bulk_create_students(
    db: State<'_, AppDbState>,
    items: Vec<CreateStudentInput>,
) -> Result<StudentsAndGroupsResult, ApiError> {
    repo::bulk_create_students(&db.pool, items).await
}

#[tauri::command]
pub async fn bulk_move_students(
    db: State<'_, AppDbState>,
    student_ids: Vec<String>,
    group_name: String,
) -> Result<StudentsAndGroupsResult, ApiError> {
    repo::bulk_move_students(&db.pool, student_ids, group_name).await
}

#[tauri::command]
pub async fn bulk_archive_students(
    db: State<'_, AppDbState>,
    student_ids: Vec<String>,
) -> Result<StudentsAndGroupsResult, ApiError> {
    repo::bulk_archive_students(&db.pool, student_ids).await
}

#[tauri::command]
pub async fn add_operation(
    db: State<'_, AppDbState>,
    input: AddOperationInput,
) -> Result<OperationAndStudentResult, ApiError> {
    repo::add_operation(&db.pool, input).await
}

#[tauri::command]
pub async fn bulk_operation(
    db: State<'_, AppDbState>,
    input: BulkOperationInput,
) -> Result<BulkOperationResult, ApiError> {
    repo::bulk_operation(&db.pool, input).await
}

#[tauri::command]
pub async fn reverse_operation(
    db: State<'_, AppDbState>,
    operation_id: String,
    author_name: Option<String>,
) -> Result<OperationAndStudentResult, ApiError> {
    repo::reverse_operation(&db.pool, &operation_id, author_name).await
}

#[tauri::command]
pub async fn bulk_reverse(
    db: State<'_, AppDbState>,
    operation_ids: Vec<String>,
    author_name: Option<String>,
) -> Result<BulkReverseResult, ApiError> {
    repo::bulk_reverse(&db.pool, operation_ids, author_name).await
}

#[tauri::command]
pub async fn create_reason(
    db: State<'_, AppDbState>,
    input: CreateReasonInput,
) -> Result<ReasonTemplate, ApiError> {
    repo::create_reason(&db.pool, input).await
}

#[tauri::command]
pub async fn update_reason(
    db: State<'_, AppDbState>,
    id: i64,
    input: UpdateReasonInput,
) -> Result<ReasonTemplate, ApiError> {
    repo::update_reason(&db.pool, id, input).await
}

#[tauri::command]
pub async fn set_reason_active(
    db: State<'_, AppDbState>,
    id: i64,
    is_active: bool,
) -> Result<ReasonTemplate, ApiError> {
    repo::set_reason_active(&db.pool, id, is_active).await
}

#[tauri::command]
pub async fn set_reason_quick(
    db: State<'_, AppDbState>,
    id: i64,
    is_quick: bool,
) -> Result<ReasonTemplate, ApiError> {
    repo::set_reason_quick(&db.pool, id, is_quick).await
}

#[tauri::command]
pub async fn delete_reason(db: State<'_, AppDbState>, id: i64) -> Result<(), ApiError> {
    repo::delete_reason(&db.pool, id).await
}

#[tauri::command]
pub async fn create_group(
    db: State<'_, AppDbState>,
    name: String,
    schedule: Option<GroupScheduleInput>,
) -> Result<GroupInfo, ApiError> {
    repo::create_group(&db.pool, &name, schedule).await
}

#[tauri::command]
pub async fn set_group_schedule(
    db: State<'_, AppDbState>,
    name: String,
    schedule: GroupScheduleInput,
) -> Result<GroupInfo, ApiError> {
    repo::set_group_schedule(&db.pool, &name, schedule).await
}

#[tauri::command]
pub async fn rename_group(
    db: State<'_, AppDbState>,
    old_name: String,
    new_name: String,
) -> Result<GroupsAndStudentsResult, ApiError> {
    repo::rename_group(&db.pool, &old_name, &new_name).await
}

#[tauri::command]
pub async fn delete_group(
    db: State<'_, AppDbState>,
    name: String,
) -> Result<GroupsAndStudentsResult, ApiError> {
    repo::delete_group(&db.pool, &name).await
}

#[tauri::command]
pub async fn export_backup_json(db: State<'_, AppDbState>) -> Result<String, ApiError> {
    repo::export_backup_json(&db.pool).await
}

#[tauri::command]
pub async fn import_backup_json(
    db: State<'_, AppDbState>,
    json: String,
) -> Result<ImportBackupResult, ApiError> {
    repo::import_backup_json(&db.pool, &json).await
}

#[tauri::command]
pub async fn open_backups_folder(
    app: AppHandle,
    backup_state: State<'_, BackupState>,
) -> Result<(), ApiError> {
    tokio::fs::create_dir_all(&backup_state.backups_dir)
        .await
        .map_err(|e| ApiError::internal(format!("failed to create backups dir: {e}")))?;
    app.opener()
        .open_path(
            backup_state.backups_dir.to_string_lossy().as_ref(),
            None::<&str>,
        )
        .map_err(|e| ApiError::internal(format!("failed to open backups folder: {e}")))
}

#[tauri::command]
pub async fn get_backup_info(
    backup_state: State<'_, BackupState>,
) -> Result<BackupInfoResponse, ApiError> {
    backup::get_backup_info(&backup_state).await
}

#[tauri::command]
pub async fn create_backup_now(
    db: State<'_, AppDbState>,
    backup_state: State<'_, BackupState>,
) -> Result<BackupCreatedResponse, ApiError> {
    backup::write_auto_backup(&db.pool, &backup_state).await
}

use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct Student {
    pub id: String,
    pub first_name: String,
    pub last_name: String,
    pub patronymic: String,
    pub full_name: String,
    pub group_name: String,
    pub parent_phone: String,
    pub birth_date: String,
    pub balance: i64,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct Operation {
    pub id: String,
    pub student_id: String,
    pub op_type: String,
    pub amount: i64,
    pub reason_id: Option<i64>,
    pub comment: String,
    pub author_name: String,
    pub source_op_type: Option<String>,
    pub idempotency_key: String,
    pub correction_of_id: Option<String>,
    pub bulk_key: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct ReasonTemplate {
    pub id: i64,
    pub label: String,
    pub kind: String,
    pub default_amount: i64,
    pub is_active: bool,
    pub is_quick: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct Teacher {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct GroupRow {
    pub id: i64,
    pub name: String,
    pub weekday: String,
    pub time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow, PartialEq, Eq)]
pub struct GroupMember {
    pub student_id: String,
    pub group_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GroupInfo {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    pub name: String,
    pub count: i64,
    pub weekday: String,
    pub time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BootstrapState {
    pub students: Vec<Student>,
    pub operations: Vec<Operation>,
    pub reasons: Vec<ReasonTemplate>,
    pub groups: Vec<GroupInfo>,
    pub repair_notes: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateStudentInput {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub patronymic: Option<String>,
    pub full_name: String,
    pub group_name: Option<String>,
    pub parent_phone: Option<String>,
    pub birth_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateStudentInput {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub patronymic: Option<String>,
    pub full_name: Option<String>,
    pub group_name: Option<String>,
    pub parent_phone: Option<String>,
    pub birth_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddOperationInput {
    pub student_id: String,
    pub op_type: String,
    pub amount: i64,
    pub reason_id: Option<i64>,
    pub comment: Option<String>,
    pub author_name: Option<String>,
    pub idempotency_key: Option<String>,
    pub bulk_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BulkOperationItem {
    pub student_id: String,
    pub amount: i64,
    pub reason_id: Option<i64>,
    pub comment: Option<String>,
    pub author_name: Option<String>,
    pub idempotency_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BulkOperationInput {
    pub op_type: String,
    pub items: Vec<BulkOperationItem>,
    pub bulk_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateReasonInput {
    pub label: String,
    pub kind: String,
    pub default_amount: i64,
    pub is_quick: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateReasonInput {
    pub label: String,
    pub kind: String,
    pub default_amount: i64,
    pub is_quick: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct GroupScheduleInput {
    pub weekday: Option<String>,
    pub time: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StudentAndGroupsResult {
    pub student: Student,
    pub groups: Vec<GroupInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StudentsAndGroupsResult {
    pub students: Vec<Student>,
    pub groups: Vec<GroupInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GroupsAndStudentsResult {
    pub groups: Vec<GroupInfo>,
    pub students: Vec<Student>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OperationAndStudentResult {
    pub operation: Operation,
    pub student: Student,
}

#[derive(Debug, Clone, Serialize)]
pub struct BulkOperationResult {
    pub operations: Vec<Operation>,
    pub students: Vec<Student>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SkippedOp {
    pub id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BulkReverseResult {
    pub reversed: Vec<Operation>,
    pub skipped: Vec<SkippedOp>,
    pub students: Vec<Student>,
}

#[derive(Debug, Clone, Serialize)]
pub struct InsufficientStudentDetail {
    pub student_id: String,
    pub full_name: String,
    pub balance: i64,
    pub required: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportBackupResult {
    pub state: BootstrapState,
    pub repair_notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupFileInfo {
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupInfoResponse {
    pub backups_dir: String,
    pub files: Vec<BackupFileInfo>,
    pub last_backup_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupCreatedResponse {
    pub file_name: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LegacyPreset {
    pub id: String,
    pub label: String,
    pub amount: i64,
    pub reason_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbSnapshot {
    pub students: Vec<Student>,
    pub operations: Vec<Operation>,
    pub reasons: Vec<ReasonTemplate>,
    pub teachers: Vec<Teacher>,
    pub groups: Vec<GroupRow>,
    pub group_members: Vec<GroupMember>,
    pub presets: Vec<LegacyPreset>,
}

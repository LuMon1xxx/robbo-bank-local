use crate::error::ApiError;
use crate::models::{BackupCreatedResponse, BackupFileInfo, BackupInfoResponse};
use crate::repo;
use chrono::{DateTime, Local, SecondsFormat, Utc};
use sqlx::SqlitePool;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use tokio::io::AsyncWriteExt;

pub const BACKUP_DIR_NAME: &str = "backups";
pub const BACKUP_PREFIX: &str = "robbo-autobackup-";
pub const MAX_BACKUPS: usize = 10;

pub struct BackupState {
    pub backups_dir: PathBuf,
    pub last_backup_at: Mutex<Option<String>>,
    pub is_closing: AtomicBool,
}

pub fn backup_file_name(now: DateTime<Local>) -> String {
    format!("{BACKUP_PREFIX}{}.json", now.format("%Y-%m-%d-%H%M"))
}

pub fn is_valid_backup_file_name(name: &str) -> bool {
    name.starts_with(BACKUP_PREFIX) && name.ends_with(".json") && !name.ends_with(".tmp")
}

/// Pure rotation helper: lexicographically sort valid backup names and keep the newest MAX_BACKUPS.
pub fn select_backups_to_keep(files: &[String]) -> Vec<String> {
    let mut valid: Vec<String> = files
        .iter()
        .filter(|n| is_valid_backup_file_name(n))
        .cloned()
        .collect();
    valid.sort();
    if valid.len() <= MAX_BACKUPS {
        return valid;
    }
    valid.split_off(valid.len() - MAX_BACKUPS)
}

pub async fn write_auto_backup(
    pool: &SqlitePool,
    state: &BackupState,
) -> Result<BackupCreatedResponse, ApiError> {
    let json = repo::export_backup_json(pool).await?;
    tokio::fs::create_dir_all(&state.backups_dir)
        .await
        .map_err(|e| ApiError::internal(format!("failed to create backups dir: {e}")))?;

    let file_name = backup_file_name(Local::now());
    let final_path = state.backups_dir.join(&file_name);
    let tmp_path = state.backups_dir.join(format!("{file_name}.tmp"));

    {
        let mut file = tokio::fs::File::create(&tmp_path)
            .await
            .map_err(|e| ApiError::internal(format!("failed to create temp backup: {e}")))?;
        file.write_all(json.as_bytes())
            .await
            .map_err(|e| ApiError::internal(format!("failed to write temp backup: {e}")))?;
        file.flush()
            .await
            .map_err(|e| ApiError::internal(format!("failed to flush temp backup: {e}")))?;
        file.sync_all()
            .await
            .map_err(|e| ApiError::internal(format!("failed to sync temp backup: {e}")))?;
    }

    tokio::fs::rename(&tmp_path, &final_path)
        .await
        .map_err(|e| ApiError::internal(format!("failed to finalize backup file: {e}")))?;

    // Best-effort rotation keeping the latest MAX_BACKUPS valid .json backups (ignoring .tmp).
    if let Ok(mut entries) = tokio::fs::read_dir(&state.backups_dir).await {
        let mut names = Vec::new();
        while let Ok(Some(entry)) = entries.next_entry().await {
            if let Ok(ft) = entry.file_type().await {
                if ft.is_file() {
                    if let Some(name) = entry.file_name().to_str() {
                        if is_valid_backup_file_name(name) {
                            names.push(name.to_string());
                        }
                    }
                }
            }
        }
        let keep: std::collections::HashSet<String> =
            select_backups_to_keep(&names).into_iter().collect();
        for name in names {
            if !keep.contains(&name) {
                let _ = tokio::fs::remove_file(state.backups_dir.join(&name)).await;
            }
        }
    }

    let created_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    if let Ok(mut guard) = state.last_backup_at.lock() {
        *guard = Some(created_at.clone());
    }

    Ok(BackupCreatedResponse {
        file_name,
        created_at,
    })
}

pub async fn get_backup_info(state: &BackupState) -> Result<BackupInfoResponse, ApiError> {
    let mut files: Vec<BackupFileInfo> = Vec::new();
    if tokio::fs::try_exists(&state.backups_dir)
        .await
        .unwrap_or(false)
    {
        let mut entries = tokio::fs::read_dir(&state.backups_dir)
            .await
            .map_err(|e| ApiError::internal(format!("failed to read backups dir: {e}")))?;
        while let Ok(Some(entry)) = entries.next_entry().await {
            if let Ok(meta) = entry.metadata().await {
                if meta.is_file() {
                    if let Some(name) = entry.file_name().to_str() {
                        if is_valid_backup_file_name(name) {
                            let modified_at = meta
                                .modified()
                                .ok()
                                .map(|st| {
                                    let dt: DateTime<Utc> = st.into();
                                    dt.to_rfc3339_opts(SecondsFormat::Millis, true)
                                })
                                .unwrap_or_default();
                            files.push(BackupFileInfo {
                                name: name.to_string(),
                                size_bytes: meta.len(),
                                modified_at,
                            });
                        }
                    }
                }
            }
        }
    }

    files.sort_by(|a, b| b.name.cmp(&a.name));
    let last_backup_at = state
        .last_backup_at
        .lock()
        .ok()
        .and_then(|g| g.clone());

    Ok(BackupInfoResponse {
        backups_dir: state.backups_dir.to_string_lossy().to_string(),
        files,
        last_backup_at,
    })
}

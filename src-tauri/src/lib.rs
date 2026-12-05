mod backup;
mod commands;
mod db;
mod error;
mod models;
mod repo;
#[cfg(test)]
mod tests;

use backup::{BackupState, BACKUP_DIR_NAME};
use commands::AppDbState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let app_data_dir = app.path().app_data_dir()?;
            let db_path = app_data_dir.join("robbo.db");
            let backups_dir = app_data_dir.join(BACKUP_DIR_NAME);

            let (pool, repair_notes) = tauri::async_runtime::block_on(async {
                let pool = db::init_pool(&db_path).await?;
                let notes = db::run_migrations_and_heal(&pool).await?;
                Ok::<_, error::ApiError>((pool, notes))
            })
            .map_err(|e| std::io::Error::other(e.to_string()))?;

            app.manage(AppDbState {
                pool,
                boot_repair_notes: Mutex::new(repair_notes),
            });
            app.manage(BackupState {
                backups_dir,
                last_backup_at: Mutex::new(None),
                is_closing: AtomicBool::new(false),
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app_handle = window.app_handle().clone();
                let backup_state = app_handle.state::<BackupState>();
                if backup_state.is_closing.swap(true, Ordering::SeqCst) {
                    let _ = window.destroy();
                    return;
                }
                let win = window.clone();
                tauri::async_runtime::spawn(async move {
                    let db_state = app_handle.state::<AppDbState>();
                    let backup_state = app_handle.state::<BackupState>();
                    let _ = tokio::time::timeout(
                        Duration::from_secs(2),
                        backup::write_auto_backup(&db_state.pool, &backup_state),
                    )
                    .await;
                    let _ = win.destroy();
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap_state,
            commands::create_student,
            commands::update_student,
            commands::archive_student,
            commands::restore_student,
            commands::bulk_create_students,
            commands::bulk_move_students,
            commands::bulk_archive_students,
            commands::add_operation,
            commands::bulk_operation,
            commands::reverse_operation,
            commands::bulk_reverse,
            commands::create_reason,
            commands::update_reason,
            commands::set_reason_active,
            commands::set_reason_quick,
            commands::delete_reason,
            commands::create_group,
            commands::set_group_schedule,
            commands::rename_group,
            commands::delete_group,
            commands::export_backup_json,
            commands::import_backup_json,
            commands::open_backups_folder,
            commands::get_backup_info,
            commands::create_backup_now,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

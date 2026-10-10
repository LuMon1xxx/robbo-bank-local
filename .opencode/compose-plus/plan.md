# План пакетов v0.1.8

| Пакет | Что | Файлы | Критерий приёмки |
|---|---|---|---|
| P1 | Данные-ядро: freshness-merge + карантин + геттер-флашер + lastFlushError; validateSnapshot (reject/repair); kind-guard; rowNum | localRepo.ts, sqliteSync.ts, tauriBootstrap.ts, importStudents.ts, тесты | старые 150 зелёные; новые тесты merge/validate/kind/rowNum зелёные |
| P2 | Bulk-данные: bulk_key + ALTER-миграция + идемпотентный повтор; bulkReverse skip-report; lastBulk.ts; autoBackup 3-try + supported-by-import; CSV-формулы; лимит комментария в repo | localRepo.ts, schema.sql, sqliteSync.ts, lastBulk.ts (нов), autoBackup.ts, reports.ts, тесты | миграционный тест на старой базе; тесты bulk-undo/lastBulk/backup зелёные |
| P3 | UI-подтверждения и группа: ConfirmDialog (общий); RestoreConfirm (2 места) + 'Восстановить…'; confirm'ы удаления шаблона/причины с именами пресетов; F1 кнопка + prefill; причины без useMemo[] + fallback; pre-check массовых переносов/архива | ConfirmDialog.tsx (нов), BackupButtons.tsx, ReportsPage.tsx, OperationPresetsCard.tsx, ReasonsPage.tsx, GroupsPage.tsx, BulkAccrualBar.tsx, StudentsPage.tsx | window.confirm исчез (grep); тексты RU; selection не сбрасывается (тест/руками) |
| P4 | Фичи UI: F2 секция дублей в import-Modal; F3 bulk-undo тост (Toast opIds + lastBulk.save); F4 кнопка+модалка повтора; F5 CommandMenu; F6 print-div + @media print | ImportStudentsDialog.tsx, importStudents.ts (preview), Toast.tsx, App.tsx, GroupsPage.tsx, CommandMenu.tsx (нов), index.css | сценарии кликаются; кап 50; Esc/Ctrl+K; print помечен непроверенным |
| P5 | Версия 0.1.8: 3 места + CHANGELOG + тесты версии + START-HERE цифры | tauri.conf.json, Cargo.toml (+lock), updater.ts, updater.test.ts, START-HERE.md | grep 0.1.7 в коде кроме истории; тесты зелёные |
| P6 | Приёмка: полный прогон, tsc, build, red-team, regression gate | — | S11-отчёт |

Зависимости: P1 → P2 (bulk_key поверх merge/validate); P1+P2 → P3+P4 (UI поверх API);
P5 после всех (CHANGELOG описывает итог). Порядок: P1, P2, P3, P4, P5, P6.
Тесты + tsc после каждого пакета. User-gate не нужен (всё обратимо в git,
платных/стековых решений нет). Регресс-контроль: guard удалений, сторно-в-минус,
чекбоксы, 150 старых тестов.

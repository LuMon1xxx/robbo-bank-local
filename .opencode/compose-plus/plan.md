# План пакетов

| Пакет | Что | Файлы | Критерий приёмки |
|---|---|---|---|
| P1 | Причины в localRepo: createReason/updateReason/setReasonActive/deleteReason(guard: операции+пресеты), id=max+1, персистентность как у остального state; unit-тесты (CRUD, guard, все-деактивированы, id после удаления) | src/lib/localRepo.ts, src/lib/reasons.*.test.ts (новый или в presets.test) | тесты зелёные; сиды нетронуты; пустой список → откат на сиды как раньше |
| P2 | Единый OperationDialog (табы, чипсы, причины-кнопки, сумма, раскрывашка комментария, валидация из полного); удалить QuickOperationDialog; App/StudentsPage/StudentCard → onOperate | OperationDialog.tsx (rewrite), delete Quick*, App.tsx, StudentsPage.tsx, StudentCard.tsx | быстрый сценарий = 2 клика; пресеты/комментарий/списания работают; tsc чисто |
| P3 | Ученики: Avatar-компонент, кнопка «Начислить», сортировка, полоса итогов, hover, красный баланс | ui/avatar.tsx (нов.), StudentsPage.tsx | должники сверху выбираются; итоги сходятся с фильтром; архивные без кнопки |
| P4 | Группы: карточки + «Без группы»-фильтр, убрать верхний селект, подтверждение «Убрать», убрать ↻ из BulkBar, hover | GroupsPage.tsx, BulkAccrualBar.tsx | состав/перенос/bulk как раньше; тестid обновлены, тесты зелёные |
| P5 | Раздел Причины: ReasonsPage + пункт меню; CRUD UI; скрытие чипсов с неактивной причиной в диалоге | ReasonsPage.tsx, App.tsx, OperationDialog.tsx (фильтр чипсов) | выкл причина пропадает из диалога; история старых операций цела |
| P6 | Импорт-шаблон .xlsx; autofocus модалок; Enter где нет | ImportStudentsDialog.tsx, Modal.tsx (autofocus opt), мелкие | шаблон скачивается (клик пользователя); фокус в первом поле |
| P7 | Сборка exe, замена RobboBank.exe, финальный прогон | — | exe запускается, вкладки живые |

Зависимости: P1 → P5; P2 → P3 (строка зовёт диалог); остальное независимо.
Порядок: P1, P2, P3, P4, P5, P6, P7. Тесты после каждого пакета (существующие +
новые), tsc после каждого.

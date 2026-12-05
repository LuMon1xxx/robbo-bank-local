import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { clearLastBulk, loadLastBulk } from '../domain/lastBulk';
import { appStore } from '../store/appStore';
import { GroupsPage } from './GroupsPage';

const WEEKDAY_BY_GET_DAY = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;

beforeEach(async () => {
  localStorage.clear();
  clearLastBulk();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('GroupsPage (v0.2.0)', () => {
  it('выделяет сегодняшнюю группу и автовыбирает её при старте', async () => {
    const today = WEEKDAY_BY_GET_DAY[new Date().getDay()] ?? 'Пн';
    const other = today === 'Пн' ? 'Вт' : 'Пн';
    await appStore.createGroup('А-1', { weekday: other, time: '16:00' });
    await appStore.createGroup('Р-2', { weekday: today, time: '18:00' });
    await appStore.createStudent({ full_name: 'Иванов Иван', group_name: 'Р-2' });
    await appStore.createStudent({ full_name: 'Петров Пётр', group_name: 'А-1' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    const todaySec = screen.getByTestId('today-groups-section');
    expect(within(todaySec).getByText('Р-2')).toBeTruthy();
    expect(within(todaySec).queryByText('А-1')).toBeNull();
    // Сегодняшняя группа не дублируется во втором списке
    expect(screen.getAllByTestId('group-show-Р-2')).toHaveLength(1);
    expect(screen.getByTestId('lesson-roster-title').textContent).toContain('Р-2');
    expect(screen.getByText('Иванов Иван')).toBeTruthy();
    expect(screen.queryByText('Петров Пётр')).toBeNull();
  });

  it('1-клик «Выбрать всю группу», снятие отсутствующего, массовое начисление и списание со снятием должников', async () => {
    const user = userEvent.setup();
    const today = WEEKDAY_BY_GET_DAY[new Date().getDay()] ?? 'Пн';
    await appStore.createGroup('Г-1', { weekday: today, time: '17:00' });
    const s1 = await appStore.createStudent({ full_name: 'Алиса', group_name: 'Г-1' });
    const s2 = await appStore.createStudent({ full_name: 'Боб', group_name: 'Г-1' });
    const s3 = await appStore.createStudent({ full_name: 'Вика', group_name: 'Г-1' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    await user.click(screen.getByTestId('group-select-all'));
    // Снимаем отсутствующую Вику
    await user.click(screen.getByLabelText('Выбрать Вика'));

    // Начисляем выбранным (Алиса + Боб) по умолчанию «За занятие» (+4)
    await user.click(screen.getByTestId('bulk-confirm'));

    await vi.waitFor(() => {
      const st = appStore.getState().students;
      expect(st.find((s) => s.id === s1.id)?.balance).toBe(4);
      expect(st.find((s) => s.id === s2.id)?.balance).toBe(4);
      expect(st.find((s) => s.id === s3.id)?.balance).toBe(0);
    });

    // Включаем режим «Повторить» (прошлое занятие — начисление +4 для Алисы и Боба)
    expect(screen.getByTestId('group-repeat-last')).toBeTruthy();
    await user.click(screen.getByTestId('group-repeat-last'));
    // Сегодня уже начисляли — виден янтарный гард
    expect(screen.getByTestId('repeat-today-warning')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Повторить начисление' }));
    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(8);
    });

    // Теперь выбираем всех троих и пробуем массовое списание (у Вики 0 монет, у Алисы и Боба 8)
    await user.click(screen.getByTestId('group-select-all'));
    await user.click(screen.getByTestId('bulk-mode-write_off'));

    expect(screen.getByTestId('bulk-insufficient-banner').textContent).toContain('Вика');
    expect((screen.getByTestId('bulk-confirm') as HTMLButtonElement).disabled).toBe(true);

    // 1-клик снятия отметки с тех, у кого не хватает
    await user.click(screen.getByTestId('bulk-deselect-lacking'));
    expect((screen.getByTestId('bulk-confirm') as HTMLButtonElement).disabled).toBe(false);

    await user.click(screen.getByTestId('bulk-confirm'));
    await vi.waitFor(() => {
      const st = appStore.getState().students;
      expect(st.find((s) => s.id === s1.id)?.balance).toBe(3);
      expect(st.find((s) => s.id === s2.id)?.balance).toBe(3);
      expect(st.find((s) => s.id === s3.id)?.balance).toBe(0);
    });
    expect(loadLastBulk()?.op_type).toBe('write_off');
  });

  it('сбрасывает selectedIds при переключении группы (регресс бага v0.1.8)', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');
    await appStore.createGroup('Б-2');
    await appStore.createStudent({ full_name: 'Иван', group_name: 'А-1' });
    await appStore.createStudent({ full_name: 'Мария', group_name: 'Б-2' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    await user.click(screen.getByTestId('group-show-А-1'));
    await user.click(screen.getByLabelText('Выбрать Иван'));
    expect(screen.getByTestId('bulk-operation-bar')).toBeTruthy();

    await user.click(screen.getByTestId('group-show-Б-2'));
    expect(screen.queryByTestId('bulk-operation-bar')).toBeNull();
  });

  it('сохраняет ввод и оставляет модалку открытой при ошибке создания дубля группы (регресс v0.1.8)', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    await user.click(screen.getByTestId('group-new-btn'));
    const input = screen.getByTestId('group-new-name') as HTMLInputElement;
    await user.type(input, 'А-1');
    await user.click(screen.getByTestId('group-create-submit'));

    const err = await screen.findByTestId('group-create-error');
    expect(err.textContent).toContain('уже есть');
    expect((screen.getByTestId('group-new-name') as HTMLInputElement).value).toBe('А-1');
  });

  it('inline + / - кнопки и печать списка группы (4 колонки с Отметкой)', async () => {
    const user = userEvent.setup();
    const onOperate = vi.fn();
    await appStore.createGroup('А-1');
    const st = await appStore.createStudent({ full_name: 'Иван', group_name: 'А-1' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={onOperate} />);

    // Выбираем группу А-1, т.к. кнопка печати в шапке активного урока
    await user.click(screen.getByTestId('group-show-А-1'));

    const woBtn = screen.getByTestId(`group-student-writeoff-${st.id}`) as HTMLButtonElement;
    expect(woBtn.disabled).toBe(true);
    expect(woBtn.title).toContain('Нельзя списать');

    await user.click(screen.getByTestId(`group-student-accrue-${st.id}`));
    expect(onOperate).toHaveBeenCalledWith(expect.objectContaining({ id: st.id }), 'accrual');

    await user.click(screen.getByTestId('group-print-А-1'));
    const printEl = document.querySelector('.print-only');
    expect(printEl?.textContent).toContain('Группа «А-1»');
    expect(printEl?.textContent).toContain('Иван');
    expect(printEl?.textContent).toContain('Отметка');
    // .print-only НЕ находится внутри .print-hide
    expect(printEl?.closest('.print-hide')).toBeNull();
  });

  it('повторный клик по выбранной группе не снимает фильтр и выбор сохраняется в appStore', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');
    await appStore.createGroup('Б-2');
    await appStore.createStudent({ full_name: 'Иван', group_name: 'А-1' });
    await appStore.createStudent({ full_name: 'Мария', group_name: 'Б-2' });

    const { unmount } = render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    await user.click(screen.getByTestId('group-show-А-1'));
    expect(screen.getByTestId('lesson-roster-title').textContent).toBe('А-1');

    // Повторный клик по А-1 оставляет А-1 выбранной
    await user.click(screen.getByTestId('group-show-А-1'));
    expect(screen.getByTestId('lesson-roster-title').textContent).toBe('А-1');
    expect(appStore.getState().selectedGroup).toBe('А-1');

    // После перемонтирования (переключение вкладок) группа остаётся А-1
    unmount();
    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);
    expect(screen.getByTestId('lesson-roster-title').textContent).toBe('А-1');
  });

  it('быстрая кнопка +N⚡ начисляет в 1 клик с защитой от дабл-тапа и сохраняет выбор причины', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');
    const st = await appStore.createStudent({ full_name: 'Кирилл', group_name: 'А-1' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);
    await user.click(screen.getByTestId('group-show-А-1'));

    // По умолчанию выбрана «Активность +5» (пропуская «За занятие +4»)
    const quickBtn = screen.getByTestId(`group-student-quick-${st.id}`) as HTMLButtonElement;
    expect(quickBtn.textContent).toContain('+5');

    // Быстрый двойной клик — второй заблокирован 400ms гардом
    await user.click(quickBtn);
    await user.click(quickBtn);

    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === st.id)?.balance).toBe(5);
    });
    expect(screen.getByTestId(`lesson-today-delta-${st.id}`).textContent).toContain('сегодня +5');

    // Можно скрыть быструю кнопку через селектор ⚡ Быстро
    await user.click(screen.getByTestId('quick-reward-picker'));
    await user.click(screen.getByTestId('quick-reward-hide'));
    expect(screen.queryByTestId(`group-student-quick-${st.id}`)).toBeNull();
    expect(localStorage.getItem('robbo.quickRewardReasonId')).toBe('none');
  });

  it('«Последние (N)» раскрывает батч для отмены 1 ученика и сохраняет «Выбрать те же K уч.» после Undo', async () => {
    const user = userEvent.setup();
    const today = WEEKDAY_BY_GET_DAY[new Date().getDay()] ?? 'Пн';
    await appStore.createGroup('Олимп-1', { weekday: today, time: '12:00' });
    const s1 = await appStore.createStudent({ full_name: 'Алиса', group_name: 'Олимп-1' });
    const s2 = await appStore.createStudent({ full_name: 'Боб', group_name: 'Олимп-1' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);

    // Начисляем обоим +4
    await user.click(screen.getByTestId('group-select-all'));
    await user.click(screen.getByTestId('bulk-confirm'));
    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(4);
      expect(appStore.getState().students.find((s) => s.id === s2.id)?.balance).toBe(4);
    });

    // Открываем «Последние (1)», раскрываем батч и отменяем только Боба
    await user.click(screen.getByTestId('lesson-history-btn'));
    const popover = screen.getByTestId('lesson-history-popover');
    const ops = appStore.getState().operations;
    const bulkKey = ops[0].bulk_key!;
    const bobOp = ops.find((o) => o.student_id === s2.id)!;

    await user.click(within(popover).getByTestId(`history-expand-${bulkKey}`));
    await user.click(within(popover).getByTestId(`history-undo-op-${bobOp.id}`));

    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(4);
      expect(appStore.getState().students.find((s) => s.id === s2.id)?.balance).toBe(0);
    });
    expect(popover.textContent).toContain('Отменено 1 из 2');

    // Отменяем оставшегося ученика (Алису)
    await user.click(within(popover).getByTestId(`history-undo-batch-${bulkKey}`));
    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(0);
    });
    expect(popover.textContent).toContain('Отменён');

    // Закрываем поповер и проверяем, что «Выбрать те же 2 уч.» доступна даже после Undo!
    await user.keyboard('{Escape}');
    const selectSame = screen.getByTestId('group-select-same');
    expect(selectSame.textContent).toContain('Выбрать те же 2 уч.');
    await user.click(selectSame);
    expect(screen.getByTestId('bulk-operation-bar')).toBeTruthy();
    expect(screen.getByTestId('lesson-selected-count').textContent).toContain('2');
  });

  it('BulkOperationBar сбрасывает липкую сумму при смене причины/режима, показывает живой прогноз и глобальный фолбэк поиска', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');
    await appStore.createGroup('Б-2');
    const s1 = await appStore.createStudent({ full_name: 'Иван Петров', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Мария Сидорова', group_name: 'Б-2' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);
    await user.click(screen.getByTestId('group-show-А-1'));

    // Глобальный фолбэк поиска (S5): ищем Марию, находясь в группе А-1
    await user.type(screen.getByTestId('groups-search'), 'Мария');
    const fallback = screen.getByTestId('other-groups-search-fallback');
    expect(fallback.textContent).toContain('В других группах (1)');
    expect(fallback.textContent).toContain(s2.full_name);

    // Очищаем поиск и тестируем BulkOperationBar
    await user.clear(screen.getByTestId('groups-search'));
    await user.click(screen.getByLabelText(`Выбрать ${s1.full_name}`));

    // Живой прогноз в строке ученика: 0 → 4
    expect(screen.getByTestId(`lesson-forecast-${s1.id}`).textContent).toContain('→ 4');

    // Вводим кастомную сумму 15, затем кликаем чип «Активность +5» → сумма должна очиститься
    const amountInput = screen.getByLabelText('Сумма операции каждому ученику') as HTMLInputElement;
    await user.type(amountInput, '15');
    expect(amountInput.value).toBe('15');
    expect(screen.getByTestId(`lesson-forecast-${s1.id}`).textContent).toContain('→ 15');

    await user.click(screen.getByTestId('bulk-quick-reason-2'));
    expect(amountInput.value).toBe('');
    expect(screen.getByTestId(`lesson-forecast-${s1.id}`).textContent).toContain('→ 5');

    // Снова вводим 20, переключаем режим на Списать → сумма снова сбрасывается и виден «мало»
    await user.type(amountInput, '20');
    await user.click(screen.getByTestId('bulk-mode-write_off'));
    expect(amountInput.value).toBe('');
    expect(screen.getByTestId(`lesson-forecast-lacking-${s1.id}`).textContent).toContain('мало');
  });

  it('per-group Повтор изолирован по группам и поддерживает «Загрузить выбор в урок»', async () => {
    const user = userEvent.setup();
    await appStore.createGroup('А-1');
    await appStore.createGroup('Б-2');
    const s1 = await appStore.createStudent({ full_name: 'Алиса', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Боб', group_name: 'А-1' });
    await appStore.createStudent({ full_name: 'Глеб', group_name: 'Б-2' });

    render(<GroupsPage onOpenCard={vi.fn()} onOperate={vi.fn()} />);
    await user.click(screen.getByTestId('group-show-А-1'));

    // Начисляем только Алисе в А-1
    await user.click(screen.getByLabelText('Выбрать Алиса'));
    await user.click(screen.getByTestId('bulk-confirm'));
    await vi.waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(4);
    });

    // В группе А-1 кнопка Повтор есть
    expect(screen.getByTestId('group-repeat-last')).toBeTruthy();

    // В группе Б-2 кнопки Повтор от группы А-1 НЕТ!
    await user.click(screen.getByTestId('group-show-Б-2'));
    expect(screen.queryByTestId('group-repeat-last')).toBeNull();

    // Возвращаемся в А-1, открываем Повтор, отмечаем ещё и Боба, и нажимаем «Загрузить выбор в урок»
    await user.click(screen.getByTestId('group-show-А-1'));
    await user.click(screen.getByTestId('group-repeat-last'));
    await user.click(screen.getByLabelText(`Повторить для ${s2.full_name}`));
    await user.click(screen.getByTestId('repeat-load-selection'));

    // Оба ученика выбраны в ростере без немедленного проведения
    expect(screen.getByTestId('lesson-selected-count').textContent).toContain('2');
    expect(appStore.getState().students.find((s) => s.id === s2.id)?.balance).toBe(0);
  });
});

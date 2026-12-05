import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { memoryBackend } from '../api/memoryBackend';
import { clearLastBulk } from '../domain/lastBulk';
import { appStore } from '../store/appStore';
import { initThemeStore } from '../store/themeStore';

beforeEach(async () => {
  localStorage.clear();
  clearLastBulk();
  initThemeStore();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('App shell, CommandMenu, StudentDrawer & OperationDialog regressions', () => {
  it('стартует с вкладки «Группы» и показывает ровно 5 разделов навигации', async () => {
    const user = userEvent.setup();
    render(<App />);

    for (const label of ['Группы', 'Ученики', 'Причины', 'Отчёты', 'Настройки']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: 'Версии' })).toBeNull();
    expect(screen.getByTestId('today-groups-section')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Настройки' }));
    expect(screen.getByTestId('settings-card-appearance')).toBeTruthy();
  });

  it('OperationDialog: Enter при невалидной своей сумме НЕ падает в default_amount и НЕ отправляет операцию (регресс v0.1.8)', async () => {
    const user = userEvent.setup();
    const st = await appStore.createStudent({ full_name: 'Иванов Иван', group_name: 'А-1' });

    render(<App />);

    await user.click(screen.getByTestId(`group-student-accrue-${st.id}`));
    const customInput = await screen.findByLabelText('Своя сумма операции');
    await user.type(customInput, '0');
    await user.keyboard('{Enter}');

    // Ошибка валидации показана, баланс остался 0, диалог остался открыт
    expect(screen.getByText(/от 1 до 100 000/i)).toBeTruthy();
    expect(appStore.getState().students.find((s) => s.id === st.id)?.balance).toBe(0);
    expect(screen.getByTestId('op-submit')).toBeTruthy();
  });

  it('Ctrl+K CommandMenu -> Карточка -> StudentDrawer -> OperationDialog -> Esc закрывает только верхний слой', async () => {
    const user = userEvent.setup();
    await appStore.createStudent({ full_name: 'Сидоров Семён', group_name: 'А-1' });

    render(<App />);

    // Ctrl+K открывает CommandMenu
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByTestId('command-search')).toBeTruthy();

    // Открываем карточку (StudentDrawer) из CommandMenu
    await user.click(screen.getByRole('button', { name: 'Карточка Сидоров Семён' }));
    expect(await screen.findByTestId('drawer-accrual')).toBeTruthy();

    // Из StudentDrawer открываем OperationDialog поверх
    await user.click(screen.getByTestId('drawer-accrual'));
    expect(await screen.findByTestId('op-submit')).toBeTruthy();

    // Первый Esc закрывает только OperationDialog, StudentDrawer остаётся открыт
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('op-submit')).toBeNull();
    });
    expect(screen.getByTestId('drawer-accrual')).toBeTruthy();

    // Второй Esc закрывает StudentDrawer
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('drawer-accrual')).toBeNull();
    });
  });

  it('OperationDialog: смена причины или режима сбрасывает введённую свою сумму', async () => {
    const user = userEvent.setup();
    const st = await appStore.createStudent({ full_name: 'Орлов Максим', group_name: 'А-1' });
    await appStore.addOperation({
      student_id: st.id,
      op_type: 'accrual',
      amount: 30,
      reason_id: 1,
    });

    render(<App />);

    await user.click(screen.getByTestId(`group-student-accrue-${st.id}`));
    const customInput = (await screen.findByLabelText('Своя сумма операции')) as HTMLInputElement;
    await user.type(customInput, '77');
    expect(customInput.value).toBe('77');

    // Клик по другой причине очищает customAmount
    await user.click(screen.getByRole('radio', { name: /Активность/i }));
    expect(customInput.value).toBe('');

    // Повторно вводим сумму и переключаем режим «Списание» — тоже очищает customAmount
    await user.type(customInput, '15');
    expect(customInput.value).toBe('15');
    await user.click(screen.getByRole('button', { name: 'Списание' }));
    expect(customInput.value).toBe('');
  });

  it('StudentDrawer: при переключении ученика сбрасываются поиск, фильтр типа и страница', async () => {
    const user = userEvent.setup();
    const s1 = await appStore.createStudent({ full_name: 'Алексеев Борис', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Борисова Елена', group_name: 'А-1' });
    await appStore.addOperation({
      student_id: s1.id,
      op_type: 'accrual',
      amount: 10,
      reason_id: 1,
      comment: 'первый',
    });
    await appStore.addOperation({
      student_id: s2.id,
      op_type: 'accrual',
      amount: 20,
      reason_id: 2,
      comment: 'второй',
    });

    render(<App />);

    // Открываем карточку первого ученика и вводим фильтр
    await user.click(screen.getByRole('button', { name: 'Алексеев Борис' }));
    const historySearch = (await screen.findByLabelText('Поиск по истории операций')) as HTMLInputElement;
    await user.type(historySearch, 'несуществующий');
    expect(screen.getByText('Ничего не найдено')).toBeTruthy();

    // Через Ctrl+K переключаемся на второго ученика — фильтр должен сброситься
    await user.keyboard('{Control>}k{/Control}');
    const cmdSearch = await screen.findByTestId('command-search');
    await user.type(cmdSearch, 'Борисова');
    await user.keyboard('{Enter}');

    const nextHistorySearch = (await screen.findByLabelText(
      'Поиск по истории операций',
    )) as HTMLInputElement;
    expect(nextHistorySearch.value).toBe('');
    expect(screen.getByText(/второй/)).toBeTruthy();
  });

  it('Ctrl+M открывает Кассу призов, а CommandMenu поддерживает Ctrl+Enter / группы / архив', async () => {
    const user = userEvent.setup();
    const s1 = await appStore.createStudent({ full_name: 'Кузнецов Илья', group_name: 'П-2' });
    const sArch = await appStore.createStudent({ full_name: 'Архипов Лев', group_name: 'П-2' });
    await appStore.archiveStudent(sArch.id);

    render(<App />);

    // Ctrl+M открывает PrizeShopDrawer
    await user.keyboard('{Control>}m{/Control}');
    expect(await screen.findByTestId('prize-shop-drawer')).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('prize-shop-drawer')).toBeNull();
    });

    // Ctrl+K -> поиск архивного ученика показывает секцию «В архиве»
    await user.keyboard('{Control>}k{/Control}');
    const cmdSearch = await screen.findByTestId('command-search');
    await user.type(cmdSearch, 'Архипов');
    expect(screen.getByText('В архиве')).toBeTruthy();

    // Очищаем поиск, ищем активного и жмём Ctrl+Enter -> OperationDialog начисление
    await user.clear(cmdSearch);
    await user.type(cmdSearch, 'Кузнецов');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByTestId('op-submit')).toBeTruthy();
    expect(screen.getByTestId('op-submit').textContent).toContain('+ Начислить');
    expect(appStore.getState().students.find((s) => s.id === s1.id)).toBeTruthy();
  });
});

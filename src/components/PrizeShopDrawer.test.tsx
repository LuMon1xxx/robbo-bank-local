import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { appStore } from '../store/appStore';
import { PrizeShopDrawer } from './PrizeShopDrawer';

beforeEach(async () => {
  localStorage.clear();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('PrizeShopDrawer (Касса / Магазин призов)', () => {
  it('не выбирает Штраф по умолчанию и показывает подсказку при отсутствии призов', async () => {
    const user = userEvent.setup();
    const st = await appStore.createStudent({ full_name: 'Иванов Кирилл', group_name: 'Олимп-1' });
    await appStore.addOperation({
      student_id: st.id,
      op_type: 'accrual',
      amount: 38,
      reason_id: 1,
    });

    render(<PrizeShopDrawer open onClose={vi.fn()} activeGroupName="Олимп-1" />);

    // Выбираем ученика из горизонтального ряда чипов группы
    await user.click(screen.getByTestId(`shop-student-chip-${st.id}`));

    expect(screen.getByTestId('shop-student-balance').textContent).toContain('38');
    expect(screen.getByTestId('shop-no-prizes-hint')).toBeTruthy();

    // По умолчанию выбрано «Прочее» (id 3), а не «Штраф» (id 7)
    expect(screen.getByTestId('shop-reason-3').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('shop-reason-7').getAttribute('aria-checked')).toBe('false');
  });

  it('инлайн «+ Новый приз» создаёт приз, сразу выбирает его и блокирует при нехватке RC', async () => {
    const user = userEvent.setup();
    const st = await appStore.createStudent({ full_name: 'Петрова Анна', group_name: 'Олимп-1' });
    await appStore.addOperation({
      student_id: st.id,
      op_type: 'accrual',
      amount: 38,
      reason_id: 1,
    });

    render(<PrizeShopDrawer open onClose={vi.fn()} activeGroupName="Олимп-1" />);
    await user.click(screen.getByTestId(`shop-student-chip-${st.id}`));

    await user.click(screen.getByTestId('shop-new-prize-toggle'));
    await user.type(screen.getByTestId('shop-new-prize-label'), 'Брелок');
    await user.type(screen.getByTestId('shop-new-prize-amount'), '50');
    await user.click(screen.getByTestId('shop-new-prize-submit'));

    const createdReason = await waitFor(() => {
      const found = appStore.getState().reasons.find((r) => r.label === 'Брелок');
      expect(found).toBeTruthy();
      return found!;
    });

    expect(createdReason.kind).toBe('write_off');
    expect(createdReason.default_amount).toBe(50);
    expect(createdReason.is_quick).toBe(true);

    // Новый приз сразу выбран, но стоит 50 > 38: на плитке «не хватает 12 RC», кнопка списания заблокирована
    const prizeTile = screen.getByTestId(`shop-reason-${createdReason.id}`);
    expect(prizeTile.getAttribute('aria-checked')).toBe('true');
    expect(prizeTile.textContent).toContain('не хватает 12 RC');
    expect(screen.getByTestId('shop-forecast').textContent).toContain('Не хватает 12 RC');
    expect((screen.getByTestId('shop-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('непрерывный поток выдачи: остаётся на ученике, даёт отменить из ленты и перейти к следующему', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const s1 = await appStore.createStudent({ full_name: 'Смирнов Олег', group_name: 'Олимп-1' });
    const s2 = await appStore.createStudent({ full_name: 'Волкова Дарья', group_name: 'Олимп-1' });
    await appStore.addOperation({
      student_id: s1.id,
      op_type: 'accrual',
      amount: 38,
      reason_id: 1,
    });
    await appStore.createReason({
      label: 'Наклейка',
      kind: 'write_off',
      default_amount: 10,
      is_quick: true,
    });

    render(<PrizeShopDrawer open onClose={onClose} activeGroupName="Олимп-1" />);

    await user.click(screen.getByTestId(`shop-student-chip-${s1.id}`));
    await user.click(screen.getByTestId('shop-submit'));

    // Подтверждение показано, касса открыта, ученик остался выбран, баланс стал 28
    expect(await screen.findByTestId('shop-confirmation')).toBeTruthy();
    expect(screen.getByTestId('shop-confirmation').textContent).toContain('Выдано −10 RC');
    expect(screen.getByTestId('shop-confirmation').textContent).toContain('Осталось 28 RC');
    expect(onClose).not.toHaveBeenCalled();

    // Вторая покупка сразу же ("Хочу ещё наклейку!")
    await user.click(screen.getByTestId('shop-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('shop-confirmation').textContent).toContain('Осталось 18 RC');
    });

    // В ленте сессии 2 операции на −20 RC; отменяем первую (нижнюю) из ленты
    const tape = screen.getByTestId('shop-session-tape');
    expect(tape.textContent).toContain('Выдано в этой сессии (2) · −20 RC');

    const tapeUndoButtons = within(tape).getAllByRole('button', { name: 'Отменить' });
    await user.click(tapeUndoButtons[1]);

    await waitFor(() => {
      expect(appStore.getState().students.find((s) => s.id === s1.id)?.balance).toBe(28);
    });
    expect(screen.getByTestId('shop-session-tape').textContent).toContain('Выдано в этой сессии (1) · −10 RC');

    // Переход к следующему ученику сбрасывает выбор и переводит фокус в поиск
    await user.click(screen.getByTestId('shop-next-student'));
    expect(screen.queryByTestId('shop-student-balance')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId('shop-student-search'));
    });

    // У второго ученика 0 RC — кнопка заблокирована, показано предупреждение
    await user.click(screen.getByTestId(`shop-student-chip-${s2.id}`));
    expect(screen.getByTestId('shop-zero-balance')).toBeTruthy();
    expect((screen.getByTestId('shop-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('фильтрует чипы для __UNGROUPED__ и не перехватывает Enter на кнопках подтверждения', async () => {
    const user = userEvent.setup();
    const ungrouped = await appStore.createStudent({ full_name: 'Безгруппный Денис' });
    const grouped = await appStore.createStudent({ full_name: 'Групповой Игорь', group_name: 'А-1' });
    await appStore.addOperation({
      student_id: ungrouped.id,
      op_type: 'accrual',
      amount: 30,
      reason_id: 1,
    });

    render(<PrizeShopDrawer open onClose={vi.fn()} activeGroupName="__UNGROUPED__" />);

    const chips = screen.getByTestId('shop-group-chips');
    expect(within(chips).queryByTestId(`shop-student-chip-${grouped.id}`)).toBeNull();
    await user.click(within(chips).getByTestId(`shop-student-chip-${ungrouped.id}`));

    // Enter из поля Сумма списывает 5 RC (Прочее)
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId('shop-confirmation')).toBeTruthy();
    expect(appStore.getState().students.find((s) => s.id === ungrouped.id)?.balance).toBe(25);

    // Enter на кнопке «Следующий ученик →» переходит к следующему, а НЕ списывает повторно
    screen.getByTestId('shop-next-student').focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('shop-student-balance')).toBeNull();
    expect(appStore.getState().students.find((s) => s.id === ungrouped.id)?.balance).toBe(25);
  });
});

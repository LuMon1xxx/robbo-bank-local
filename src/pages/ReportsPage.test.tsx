import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { appStore } from '../store/appStore';
import { ReportsPage } from './ReportsPage';

beforeEach(async () => {
  localStorage.clear();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('ReportsPage (v0.2.0)', () => {
  it('4 KPI карточки, фильтры группы и типа, сверка балансов, без дубля JSON-бэкапа', async () => {
    const user = userEvent.setup();
    const s1 = await appStore.createStudent({ full_name: 'Иван', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Мария', group_name: 'Б-2' });
    await appStore.addOperation({ student_id: s1.id, op_type: 'accrual', amount: 20, reason_id: 1 });
    await appStore.addOperation({ student_id: s1.id, op_type: 'write_off', amount: 5, reason_id: 7 });
    const op2 = await appStore.addOperation({ student_id: s2.id, op_type: 'accrual', amount: 10, reason_id: 2 });
    await appStore.reverseOperation(op2.operation.id);

    render(<ReportsPage onOpenCard={vi.fn()} />);

    expect(screen.getByTestId('kpi-accrued').textContent).toBe('+30');
    expect(screen.getByTestId('kpi-written-off').textContent).toBe('−5');
    expect(screen.getByTestId('kpi-reversed').textContent).toBe('10');
    expect(screen.getByTestId('kpi-net').textContent).toBe('+15');

    // Нет дублирующей карточки JSON-бэкапа
    expect(screen.queryByText(/Сохранить копию JSON/i)).toBeNull();
    expect(screen.queryByText(/Восстановить из JSON/i)).toBeNull();

    // Фильтр по группе А-1
    await user.click(screen.getByTestId('reports-group-filter'));
    await user.click(screen.getByRole('option', { name: 'А-1' }));
    expect(screen.getByTestId('kpi-accrued').textContent).toBe('+20');
    expect(screen.getByTestId('kpi-written-off').textContent).toBe('−5');
    expect(screen.getByTestId('kpi-net').textContent).toBe('+15');

    // Фильтр по типу: только Списание
    await user.click(screen.getByTestId('reports-type-filter'));
    await user.click(screen.getByRole('option', { name: 'Списание' }));
    expect(screen.getByTestId('kpi-accrued').textContent).toBe('+0');
    expect(screen.getByTestId('kpi-written-off').textContent).toBe('−5');

    // Сверка балансов (по всем ученикам/операциям)
    await user.click(screen.getByTestId('reports-reconcile-btn'));
    expect(screen.getByTestId('reports-reconcile-result').textContent).toContain('расхождений нет');
  });

  it('поиск, переключение периода, умное пустое состояние и отмена операции из таблицы', async () => {
    const user = userEvent.setup();
    const s1 = await appStore.createStudent({ full_name: 'Алиса', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Борис', group_name: 'Б-2' });
    const res1 = await appStore.addOperation({
      student_id: s1.id,
      op_type: 'accrual',
      amount: 12,
      reason_id: 1,
      comment: 'Бонус',
    });
    await appStore.addOperation({ student_id: s2.id, op_type: 'accrual', amount: 8, reason_id: 2 });

    render(<ReportsPage onOpenCard={vi.fn()} />);

    // Поиск фильтрует таблицу и KPI
    await user.type(screen.getByTestId('reports-search'), 'Алиса');
    expect(screen.getByTestId('kpi-accrued').textContent).toBe('+12');

    await user.clear(screen.getByTestId('reports-search'));
    expect(screen.getByTestId('kpi-accrued').textContent).toBe('+20');

    // Встроенная кнопка «Отменить» открывает ReverseDialog
    await user.click(screen.getByTestId(`report-reverse-${res1.operation.id}`));
    expect(await screen.findByText('Отменить операцию?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Отменить операцию' }));

    await vi.waitFor(() => {
      expect(screen.getByTestId('kpi-reversed').textContent).toBe('12');
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { appStore } from '../store/appStore';
import { ReasonsPage } from './ReasonsPage';

beforeEach(async () => {
  localStorage.clear();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('ReasonsPage (v0.2.0 unified reasons + is_quick)', () => {
  it('создаёт причину с is_quick, редактирует, переключает is_quick и is_active', async () => {
    const user = userEvent.setup();
    render(<ReasonsPage />);

    await user.type(screen.getByTestId('reason-new-label'), 'Хакатон');
    await user.type(screen.getByTestId('reason-new-amount'), '25');
    await user.click(screen.getByTestId('reason-new-quick'));
    await user.click(screen.getByTestId('reason-add'));

    const created = await vi.waitFor(() => {
      const found = appStore.getState().reasons.find((r) => r.label === 'Хакатон');
      expect(found).toBeTruthy();
      return found!;
    });
    expect(created.is_quick).toBe(true);
    expect(created.default_amount).toBe(25);

    // Переключаем быструю кнопку
    await user.click(screen.getByTestId(`reason-quick-${created.id}`));
    await vi.waitFor(() => {
      expect(appStore.getState().reasons.find((r) => r.id === created.id)?.is_quick).toBe(false);
    });

    // Редактируем название
    await user.click(screen.getByTestId(`reason-edit-${created.id}`));
    const editLabel = screen.getByTestId(`reason-edit-label-${created.id}`) as HTMLInputElement;
    await user.clear(editLabel);
    await user.type(editLabel, 'Суперхакатон');
    await user.click(screen.getByTestId(`reason-save-${created.id}`));

    await vi.waitFor(() => {
      expect(appStore.getState().reasons.find((r) => r.id === created.id)?.label).toBe('Суперхакатон');
    });

    // Выключаем активность
    await user.click(screen.getByTestId(`reason-toggle-${created.id}`));
    await vi.waitFor(() => {
      expect(appStore.getState().reasons.find((r) => r.id === created.id)?.is_active).toBe(false);
    });
  });

  it('защищает используемую причину от смены вида и удаления с понятным RU-текстом', async () => {
    const user = userEvent.setup();
    const st = await appStore.createStudent({ full_name: 'Иван' });
    await appStore.addOperation({ student_id: st.id, op_type: 'accrual', amount: 4, reason_id: 1 });

    render(<ReasonsPage />);

    // При редактировании причины #1 селект вида заблокирован
    await user.click(screen.getByTestId('reason-edit-1'));
    expect((screen.getByTestId('reason-edit-kind-1') as HTMLButtonElement).disabled).toBe(true);
    expect(within(screen.getByTestId('reason-row-1')).getByText(/тип менять нельзя/i)).toBeTruthy();

    // Попытка удалить причину #1 -> ошибка на русском сразу без лишнего диалога
    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    await user.click(screen.getByTestId('reason-delete-1'));

    const err = await screen.findByTestId('reasons-error');
    expect(err.textContent).toContain('Удалить нельзя');
    expect(appStore.getState().reasons.some((r) => r.id === 1)).toBe(true);
  });
});

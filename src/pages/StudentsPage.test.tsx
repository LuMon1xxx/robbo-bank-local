import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { appStore } from '../store/appStore';
import { StudentsPage } from './StudentsPage';

beforeEach(async () => {
  localStorage.clear();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

function noopProps() {
  return {
    onOpenCard: vi.fn(),
    onOperate: vi.fn(),
    onEdit: vi.fn(),
    onArchive: vi.fn(),
    onCreate: vi.fn(),
    onImport: vi.fn(),
  };
}

describe('StudentsPage (v0.2.0)', () => {
  it('поиск, фильтр «Только должники», статус и статистика', async () => {
    const user = userEvent.setup();
    const a = await appStore.createStudent({ full_name: 'Иванов Иван', group_name: 'А-1' });
    const b = await appStore.createStudent({ full_name: 'Петров Пётр', group_name: 'Б-2' });
    const op = await appStore.addOperation({ student_id: b.id, op_type: 'accrual', amount: 10 });
    await appStore.addOperation({ student_id: b.id, op_type: 'write_off', amount: 10 });
    // Отмена accrual уводит Петрова в -10 (долг)
    await appStore.reverseOperation(op.operation.id);

    render(<StudentsPage {...noopProps()} />);

    expect(screen.getByTestId('students-stats').textContent).toContain('Учеников: 2');
    expect(screen.getByTestId('students-stats').textContent).toContain('В долге: 1');

    // Только должники
    await user.click(screen.getByTestId('students-debtors-only'));
    expect(screen.queryByText(a.full_name)).toBeNull();
    expect(screen.getByText(b.full_name)).toBeTruthy();

    await user.click(screen.getByTestId('students-reset'));
    expect(screen.getByText(a.full_name)).toBeTruthy();

    await user.type(screen.getByTestId('students-search'), 'Иванов');
    expect(screen.getByText(a.full_name)).toBeTruthy();
    expect(screen.queryByText(b.full_name)).toBeNull();
  });

  it('пагинация по 50 учеников на страницу', async () => {
    const user = userEvent.setup();
    await appStore.bulkCreateStudents(
      Array.from({ length: 55 }, (_, i) => ({
        full_name: `Ученик ${String(i + 1).padStart(2, '0')}`,
        group_name: 'А-1',
      })),
    );

    render(<StudentsPage {...noopProps()} />);
    expect(screen.getByTestId('students-pagination-info').textContent).toContain('1–50 из 55');

    await user.click(screen.getByTestId('students-next-page'));
    expect(screen.getByTestId('students-pagination-info').textContent).toContain('51–55 из 55');

    await user.click(screen.getByTestId('students-prev-page'));
    expect(screen.getByTestId('students-pagination-info').textContent).toContain('1–50 из 55');
  });

  it('массовый перенос и массовый архив + клик по имени открывает карточку', async () => {
    const user = userEvent.setup();
    const props = noopProps();
    const s1 = await appStore.createStudent({ full_name: 'Алиса', group_name: 'А-1' });
    const s2 = await appStore.createStudent({ full_name: 'Боб', group_name: 'А-1' });
    await appStore.createGroup('Б-2');

    render(<StudentsPage {...props} />);

    // Клик по имени -> onOpenCard
    await user.click(screen.getByTestId(`student-open-${s1.id}`));
    expect(props.onOpenCard).toHaveBeenCalledWith(expect.objectContaining({ id: s1.id }));

    // Выбираем обоих и переносим в Б-2
    await user.click(screen.getByTestId('students-select-page'));
    await user.click(screen.getByTestId('students-bulk-move'));
    await user.click(screen.getByTestId('students-move-select'));
    await user.click(screen.getByRole('option', { name: 'Б-2' }));
    await user.click(screen.getByTestId('students-move-submit'));

    await vi.waitFor(() => {
      const list = appStore.getState().students;
      expect(list.find((s) => s.id === s1.id)?.group_name).toBe('Б-2');
      expect(list.find((s) => s.id === s2.id)?.group_name).toBe('Б-2');
    });

    // Снова выбираем и отправляем в архив
    await user.click(screen.getByTestId('students-select-page'));
    await user.click(screen.getByTestId('students-bulk-archive'));
    await user.click(screen.getByRole('button', { name: 'В архив' }));

    await vi.waitFor(() => {
      expect(appStore.getState().students.every((s) => s.status === 'archived')).toBe(true);
    });
  });
});

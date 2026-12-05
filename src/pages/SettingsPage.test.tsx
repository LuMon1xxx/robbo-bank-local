import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { memoryBackend } from '../api/memoryBackend';
import { appStore } from '../store/appStore';
import { initThemeStore } from '../store/themeStore';
import { SettingsPage } from './SettingsPage';

beforeEach(async () => {
  localStorage.clear();
  delete document.documentElement.dataset.palette;
  document.documentElement.classList.remove('dark');
  initThemeStore();
  memoryBackend.reset();
  appStore.reset();
  await appStore.hydrate();
});

describe('SettingsPage (v0.2.0 — 3 clean cards)', () => {
  it('рендерит ровно 3 карточки: Оформление (Light/Dark/System + 6 палитр), Бэкапы и Обновления', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    expect(screen.getByTestId('settings-card-appearance')).toBeTruthy();
    expect(screen.getByTestId('settings-card-backups')).toBeTruthy();
    expect(screen.getByTestId('settings-card-updates')).toBeTruthy();

    // Убраны лишние настройки v0.1.8
    expect(screen.queryByText(/Скругления углов/i)).toBeNull();
    expect(screen.queryByText(/Свой акцентный цвет/i)).toBeNull();
    expect(screen.queryByText(/Шаблоны операций/i)).toBeNull();

    // Переключатель темы и палитр синхронизирован с DOM
    await user.click(screen.getByTestId('settings-theme-dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await user.click(screen.getByTestId('settings-palette-ocean'));
    expect(document.documentElement.dataset.palette).toBe('ocean');

    // Создаём автокопию сейчас и проверяем обновление backup-info-box
    await user.click(screen.getByTestId('backup-create-now'));
    await waitFor(() => {
      expect(screen.getByTestId('backup-info-box').textContent).toContain('Автокопий в папке: 1');
    });

    // Восстановление из JSON через RestoreConfirmDialog
    const st = await appStore.createStudent({ full_name: 'До восстановления' });
    const dump = await memoryBackend.exportBackupJson();
    await appStore.createStudent({ full_name: 'Лишний ученик' });
    expect(appStore.getState().students).toHaveLength(2);

    const file = new File([dump], 'robbo-backup.json', { type: 'application/json' });
    const fileInput = screen.getByTestId('backup-file-input') as HTMLInputElement;
    // jsdom File.text() polyfill fallback if needed
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', { value: async () => dump });
    }
    await user.upload(fileInput, file);

    expect(await screen.findByText('Восстановить копию?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Восстановить' }));

    await waitFor(() => {
      expect(appStore.getState().students).toHaveLength(1);
      expect(appStore.getState().students[0].id).toBe(st.id);
    });

    // Версия и changelog
    await waitFor(() => {
      expect(screen.getByTestId('settings-app-version').textContent).toBe('v0.2.0');
    });
    await user.click(screen.getByTestId('version-expand-0.2.0'));
    expect(screen.getByTestId('version-row-0.2.0').textContent).toContain('нативный SQLite');
  });

  it('переключатель автоскачивания обновлений сохраняет настройку', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    const toggle = screen.getByTestId('auto-download-toggle');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await user.click(toggle);
    await vi.waitFor(() => {
      expect(toggle.getAttribute('aria-checked')).toBe('false');
    });
  });
});

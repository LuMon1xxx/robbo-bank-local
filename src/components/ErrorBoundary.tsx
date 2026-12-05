import { Component, type ErrorInfo, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import { Button } from './ui/button';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('RobboBank UI ErrorBoundary:', error, info);
  }

  private async handleEmergencyExport() {
    try {
      const json = await apiClient.exportBackupJson();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `robbo-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg)] p-6 text-[var(--color-fg)]">
        <div className="w-full max-w-md rounded-[var(--radius-xl)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-6 shadow-[var(--shadow-hover)]">
          <h1 className="text-lg font-bold text-[var(--color-fg)]">Произошла ошибка интерфейса</h1>
          <p className="mt-2 text-sm text-[var(--color-muted-fg)]">
            Данные в базе не затронуты. Перезагрузите окно или сохраните резервную копию.
          </p>
          <p className="mt-3 rounded-[var(--radius-s)] border border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] p-2.5 text-xs text-[var(--color-debit-text)]">
            {this.state.error.message}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" onClick={() => window.location.reload()}>
              Перезагрузить
            </Button>
            <Button type="button" variant="outline" onClick={() => void this.handleEmergencyExport()}>
              Скачать копию JSON
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

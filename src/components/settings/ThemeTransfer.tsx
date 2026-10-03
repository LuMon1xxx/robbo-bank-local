import { Download, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { applyPalette, getPalette } from '../../lib/palette';
import {
  applyAppearance,
  DEFAULT_APPEARANCE,
  loadAppearance,
  type AppearanceSettings,
} from '../../lib/appearance';
import { downloadJson } from './themeHelpers';

export function ThemeTransfer({ onChanged }: { onChanged: () => void }) {
  function exportTheme() {
    downloadJson(
      { version: 1, palette: getPalette(), appearance: loadAppearance() },
      'robbo-theme.json',
    );
    toast.success('Файл темы сохранён в загрузки');
  }

  async function importTheme(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as {
        palette?: string;
        appearance?: AppearanceSettings;
      };
      if (typeof parsed.palette === 'string') applyPalette(parsed.palette as never);
      if (parsed.appearance && typeof parsed.appearance === 'object') {
        const clean = { ...DEFAULT_APPEARANCE, ...parsed.appearance };
        applyAppearance(clean);
        toast.success('Тема применена');
        onChanged();
        setTimeout(() => window.location.reload(), 600);
      } else {
        toast.error('В файле нет настроек внешнего вида');
      }
    } catch {
      toast.error('Не удалось прочитать файл темы');
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={exportTheme} data-testid="theme-export">
        <Download className="size-3.5" aria-hidden="true" />
        Экспорт темы
      </Button>
      <label>
        <input
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importTheme(f);
            e.target.value = '';
          }}
          data-testid="theme-import-input"
        />
        <span
          className="group/button inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-[var(--btn-radius,var(--radius-m))] border border-[var(--color-border-color)] bg-transparent px-3 text-sm font-medium transition-all hover:bg-[var(--color-muted-fg)/10]"
          data-testid="theme-import-button"
        >
          <Upload className="size-3.5" aria-hidden="true" />
          Импорт темы
        </span>
      </label>
    </div>
  );
}

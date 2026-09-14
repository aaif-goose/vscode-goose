import { useEffect, useMemo, useState } from 'react';
import { SessionSettingOption, SessionSettings } from '../../../shared/sessionSettings';

interface SessionSettingsBarProps {
  readonly settings: SessionSettings | null;
  readonly disabled: boolean;
  readonly onModelChange: (modelId: string) => void;
  readonly onThinkingChange: (value: string) => void;
  readonly onModeChange: (modeId: string) => void;
}

function currentName(option: SessionSettingOption): string {
  return (
    option.options.find(choice => choice.value === option.currentValue)?.name ?? option.currentValue
  );
}

export function SessionSettingsBar({
  settings,
  disabled,
  onModelChange,
  onThinkingChange,
  onModeChange,
}: SessionSettingsBarProps) {
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const models = useMemo(() => {
    const query = modelQuery.trim().toLowerCase();
    return settings?.model?.options.filter(option => {
      return (
        !query ||
        option.name.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query)
      );
    });
  }, [modelQuery, settings?.model?.options]);

  useEffect(() => {
    if (disabled || !settings?.model) {
      setIsModelMenuOpen(false);
      setModelQuery('');
    }
  }, [disabled, settings?.model]);

  if (!settings?.model && !settings?.thinking && !settings?.mode) return null;

  const selectClass =
    'max-w-40 truncate rounded-md border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] px-2 py-1 text-xs text-[var(--vscode-input-foreground)] focus:outline-none focus:border-[var(--vscode-focusBorder)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2" aria-label="Goose session settings">
      {settings.model && (
        <div className="relative">
          <button
            type="button"
            className={`${selectClass} inline-flex items-center gap-1`}
            disabled={disabled}
            aria-expanded={isModelMenuOpen}
            aria-haspopup="listbox"
            title={settings.model.name}
            onClick={() => {
              setIsModelMenuOpen(open => !open);
              setModelQuery('');
            }}
          >
            <span className="truncate">{currentName(settings.model)}</span>
            <span aria-hidden="true">▾</span>
          </button>
          {isModelMenuOpen && !disabled && (
            <div className="absolute bottom-full left-0 z-10 mb-1 w-64 rounded-md border border-[var(--vscode-menu-border)] bg-[var(--vscode-menu-background)] p-1 shadow-lg">
              <input
                autoFocus
                value={modelQuery}
                onChange={event => setModelQuery(event.target.value)}
                placeholder="Search models..."
                className="mb-1 w-full rounded border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] px-2 py-1 text-xs text-[var(--vscode-input-foreground)] focus:outline-none focus:border-[var(--vscode-focusBorder)]"
                aria-label="Search models"
              />
              <div
                className="max-h-48 overflow-y-auto"
                role="listbox"
                aria-label={settings.model.name}
              >
                {models?.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === settings.model?.currentValue}
                    className="block w-full truncate rounded px-2 py-1 text-left text-xs text-[var(--vscode-menu-foreground)] hover:bg-[var(--vscode-menu-selectionBackground)] hover:text-[var(--vscode-menu-selectionForeground)]"
                    title={option.description}
                    onClick={() => {
                      onModelChange(option.value);
                      setIsModelMenuOpen(false);
                    }}
                  >
                    {option.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {settings.thinking && (
        <select
          className={selectClass}
          disabled={disabled}
          value={settings.thinking.currentValue}
          title={settings.thinking.description ?? settings.thinking.name}
          aria-label={settings.thinking.name}
          onChange={event => onThinkingChange(event.target.value)}
        >
          {settings.thinking.options.map(option => (
            <option key={option.value} value={option.value} title={option.description}>
              {option.name}
            </option>
          ))}
        </select>
      )}
      {settings.mode && (
        <select
          className={selectClass}
          disabled={disabled}
          value={settings.mode.currentModeId}
          aria-label="Session mode"
          onChange={event => onModeChange(event.target.value)}
        >
          {settings.mode.availableModes.map(mode => (
            <option key={mode.id} value={mode.id} title={mode.description}>
              {mode.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

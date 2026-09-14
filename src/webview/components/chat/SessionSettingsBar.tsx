import { useEffect, useMemo, useState } from 'react';
import { SessionSettingOption, SessionSettings } from '../../../shared/sessionSettings';

interface SessionSettingsBarProps {
  readonly settings: SessionSettings | null;
  readonly disabled: boolean;
  readonly onProviderChange: (providerId: string) => void;
  readonly onModelChange: (modelId: string) => void;
  readonly onThinkingChange: (value: string) => void;
  readonly onModeChange: (modeId: string) => void;
}

interface SearchableSettingSelectProps {
  readonly setting: SessionSettingOption;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
  readonly placeholder: string;
  readonly label?: string;
}

function currentName(option: SessionSettingOption): string {
  return (
    option.options.find(choice => choice.value === option.currentValue)?.name ?? option.currentValue
  );
}

function SearchableSettingSelect({
  setting,
  disabled,
  onChange,
  placeholder,
  label,
}: SearchableSettingSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const choices = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return setting.options.filter(option => {
      return (
        !normalizedQuery ||
        option.name.toLowerCase().includes(normalizedQuery) ||
        option.value.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [query, setting.options]);

  useEffect(() => {
    if (disabled) {
      setIsOpen(false);
      setQuery('');
    }
  }, [disabled]);

  const selectClass =
    'max-w-40 truncate rounded-md border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] px-2 py-1 text-xs text-[var(--vscode-input-foreground)] focus:outline-none focus:border-[var(--vscode-focusBorder)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="relative">
      <button
        type="button"
        className={`${selectClass} ${label ? 'max-w-52 font-medium' : ''} inline-flex items-center gap-1`}
        disabled={disabled}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        title={setting.description ?? setting.name}
        onClick={() => {
          setIsOpen(open => !open);
          setQuery('');
        }}
      >
        {label && <span className="shrink-0">{label}</span>}
        <span className="truncate">{currentName(setting)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {isOpen && !disabled && (
        <div className="absolute bottom-full left-0 z-10 mb-1 w-64 rounded-md border border-[var(--vscode-menu-border)] bg-[var(--vscode-menu-background)] p-1 shadow-lg">
          <input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={placeholder}
            className="mb-1 w-full rounded border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] px-2 py-1 text-xs text-[var(--vscode-input-foreground)] focus:outline-none focus:border-[var(--vscode-focusBorder)]"
            aria-label={placeholder}
          />
          <div className="max-h-48 overflow-y-auto" role="listbox" aria-label={setting.name}>
            {choices.map(option => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === setting.currentValue}
                className="block w-full truncate rounded px-2 py-1 text-left text-xs text-[var(--vscode-menu-foreground)] hover:bg-[var(--vscode-menu-selectionBackground)] hover:text-[var(--vscode-menu-selectionForeground)]"
                title={option.description}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
              >
                {option.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SessionSettingsBar({
  settings,
  disabled,
  onProviderChange,
  onModelChange,
  onThinkingChange,
  onModeChange,
}: SessionSettingsBarProps) {
  if (!settings?.provider && !settings?.model && !settings?.thinking && !settings?.mode)
    return null;

  const selectClass =
    'max-w-40 truncate rounded-md border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] px-2 py-1 text-xs text-[var(--vscode-input-foreground)] focus:outline-none focus:border-[var(--vscode-focusBorder)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2" aria-label="Goose session settings">
      {settings.provider && (
        <SearchableSettingSelect
          setting={settings.provider}
          disabled={disabled}
          onChange={onProviderChange}
          placeholder="Search providers..."
          label="Provider"
        />
      )}
      {settings.model && (
        <SearchableSettingSelect
          setting={settings.model}
          disabled={disabled}
          onChange={onModelChange}
          placeholder="Search models..."
        />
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

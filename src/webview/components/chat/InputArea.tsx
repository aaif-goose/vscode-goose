import { KeyboardEvent, useCallback, useEffect, useRef } from 'react';
import type { ContextChip, FileSearchResult } from '../../../shared/contextTypes';
import { isFocusChatInputMessage } from '../../../shared/messages';
import { SessionSettings } from '../../../shared/sessionSettings';
import { onMessage } from '../../bridge';
import { useFilePicker } from '../../hooks/useFilePicker';
import { FilePicker } from '../picker/FilePicker';
import { ChipStack } from './ChipStack';
import { SendButton } from './SendButton';
import { SessionSettingsBar } from './SessionSettingsBar';
import { StopButton } from './StopButton';

interface InputAreaProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (chips?: readonly ContextChip[]) => void;
  onStop: () => void;
  isGenerating: boolean;
  disabled: boolean;
  chips?: readonly ContextChip[];
  onRemoveChip?: (chipId: string) => void;
  chipFocusedIndex?: number | null;
  onChipFocusChange?: (index: number | null) => void;
  onClearChips?: () => void;
  onAddFileChip?: (result: FileSearchResult) => void;
  chipAnnouncement?: string | null;
  sessionSettings?: SessionSettings | null;
  settingsDisabled?: boolean;
  onProviderChange?: (providerId: string) => void;
  onModelChange?: (modelId: string) => void;
  onThinkingChange?: (value: string) => void;
  onModeChange?: (modeId: string) => void;
}

const MAX_HEIGHT = 200;
const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
const PLACEHOLDER = `Message Goose... (${isMac ? '⌘' : 'Ctrl'}+↑/↓ to navigate)`;

export function InputArea({
  value,
  onChange,
  onSend,
  onStop,
  isGenerating,
  disabled,
  chips = [],
  onRemoveChip,
  chipFocusedIndex = null,
  onChipFocusChange,
  onClearChips,
  onAddFileChip,
  chipAnnouncement = null,
  sessionSettings = null,
  settingsDisabled = false,
  onProviderChange,
  onModelChange,
  onThinkingChange,
  onModeChange,
}: InputAreaProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Initialize file picker hook
  // biome-ignore lint/suspicious/noEmptyBlockStatements: intentional noop
  const noopAddChip = useCallback(() => {}, []);
  const filePicker = useFilePicker(onAddFileChip ?? noopAddChip, textareaRef, onChange);

  // biome-ignore lint/correctness/useExhaustiveDependencies: value triggers textarea resize
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = 'auto';
    const newHeight = Math.min(textarea.scrollHeight, MAX_HEIGHT);
    textarea.style.height = `${newHeight}px`;
  }, [value]);

  // Click outside handler to close file picker
  useEffect(() => {
    if (!filePicker.isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        filePicker.close();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when isOpen or close changes, not entire filePicker object
  }, [filePicker.isOpen, filePicker.close]);

  // Subscribe to FOCUS_CHAT_INPUT message from extension
  useEffect(() => {
    const unsubscribe = onMessage(message => {
      if (isFocusChatInputMessage(message)) {
        textareaRef.current?.focus();
      }
    });
    return unsubscribe;
  }, []);

  const handleSend = useCallback(() => {
    if (disabled || isGenerating) return;

    const userInput = value.trim();
    const hasChips = chips.length > 0;

    if (!userInput && !hasChips) return;

    // Pass chips to onSend - extension will handle formatting
    onSend(hasChips ? chips : undefined);
    onChange('');
    onClearChips?.();
  }, [value, disabled, isGenerating, chips, onChange, onSend, onClearChips]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Pass keyboard events to file picker first
    if (filePicker.handleKeyDown(e)) {
      return;
    }

    const textarea = textareaRef.current;
    const cursorAtStart = textarea?.selectionStart === 0 && textarea?.selectionEnd === 0;

    // Handle keyboard navigation to chips
    if (chips.length > 0 && onChipFocusChange) {
      // Backspace at empty input or cursor at position 0 focuses last chip
      if (e.key === 'Backspace' && (value === '' || cursorAtStart)) {
        e.preventDefault();
        onChipFocusChange(chips.length - 1);
        return;
      }

      // Arrow left at input start moves focus to chip area
      if (e.key === 'ArrowLeft' && cursorAtStart) {
        e.preventDefault();
        onChipFocusChange(chips.length - 1);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Can send if there's user input OR if there are chips (context to send)
  const canSend = !disabled && !isGenerating && (value.trim().length > 0 || chips.length > 0);

  // Focus input when chip focus is cleared (e.g., after ArrowRight from last chip or Tab)
  useEffect(() => {
    if (chipFocusedIndex === null && chips.length > 0) {
      // Only refocus if we had chips (indicating navigation occurred)
      // This is handled by the ChipStack component setting focusedIndex to null
    }
  }, [chipFocusedIndex, chips.length]);

  const handleRemoveChip = useCallback(
    (chipId: string) => {
      onRemoveChip?.(chipId);
    },
    [onRemoveChip]
  );

  const handleChipFocusChange = useCallback(
    (index: number | null) => {
      onChipFocusChange?.(index);
      // If focus is moving out of chips (index is null), focus the textarea
      if (index === null) {
        textareaRef.current?.focus();
      }
    },
    [onChipFocusChange]
  );

  // Handle input change - update value and trigger @ detection
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value;
      const cursorPosition = e.target.selectionStart ?? 0;

      onChange(newValue);
      filePicker.handleInput(newValue, cursorPosition);
    },
    [onChange, filePicker]
  );

  // File picker navigation handlers
  const handleFilePickerNavigate = useCallback(
    (direction: 'up' | 'down') => {
      const e = {
        key: direction === 'up' ? 'ArrowUp' : 'ArrowDown',
        // biome-ignore lint/suspicious/noEmptyBlockStatements: mock event handler
        preventDefault: () => {},
      } as React.KeyboardEvent;
      filePicker.handleKeyDown(e);
    },
    [filePicker]
  );

  return (
    <div className="shrink-0 border-t border-[var(--vscode-panel-border)] bg-[var(--vscode-editor-background)] p-4">
      {/* Render ChipStack above the input area when chips exist, or show announcements */}
      {(chips.length > 0 || chipAnnouncement) && onRemoveChip && onChipFocusChange && (
        <ChipStack
          chips={chips}
          focusedIndex={chipFocusedIndex}
          onRemove={handleRemoveChip}
          onFocusChange={handleChipFocusChange}
          announcement={chipAnnouncement}
        />
      )}
      {onProviderChange && onModelChange && onThinkingChange && onModeChange && (
        <SessionSettingsBar
          settings={sessionSettings}
          disabled={settingsDisabled}
          onProviderChange={onProviderChange}
          onModelChange={onModelChange}
          onThinkingChange={onThinkingChange}
          onModeChange={onModeChange}
        />
      )}
      <div className="flex items-start gap-2">
        <div ref={containerRef} className="flex-1 relative">
          {/* File picker dropdown */}
          <FilePicker
            isOpen={filePicker.isOpen}
            query={filePicker.query}
            results={filePicker.results}
            selectedIndex={filePicker.selectedIndex}
            onSelect={filePicker.selectResult}
            onClose={filePicker.close}
            onNavigate={handleFilePickerNavigate}
          />
          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={PLACEHOLDER}
            disabled={disabled}
            rows={1}
            className="w-full resize-none bg-[var(--vscode-input-background)] text-[var(--vscode-input-foreground)] border border-[var(--vscode-input-border)] rounded-lg px-3 py-2 focus:outline-none focus:border-[var(--vscode-focusBorder)] placeholder:text-[var(--vscode-input-placeholderForeground)]"
            style={{ maxHeight: `${MAX_HEIGHT}px` }}
            aria-label="Message input"
          />
        </div>
        {isGenerating ? (
          <StopButton onClick={onStop} />
        ) : (
          <SendButton onClick={handleSend} disabled={!canSend} />
        )}
      </div>
    </div>
  );
}

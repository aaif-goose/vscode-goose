import { useEffect } from 'react';
import type { PermissionRequestPayload } from '../../shared/messages';

interface PermissionPromptProps {
  readonly request: PermissionRequestPayload;
  readonly onSelect: (optionId: string) => void;
  readonly onDismiss: () => void;
}

function labelFor(option: { readonly name: string; readonly kind: string }): string {
  const source = option.name || option.kind;
  return source.replace(/[_-]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

export function PermissionPrompt({ request, onSelect, onDismiss }: PermissionPromptProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onDismiss]);

  return (
    <div
      className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-title"
        className="w-full max-w-lg rounded-lg border border-[var(--vscode-panel-border)] bg-[var(--vscode-editor-background)] p-4 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-[var(--vscode-descriptionForeground)]">
              Goose needs permission
            </p>
            <h2 id="permission-title" className="mt-1 text-base font-semibold">
              {request.toolTitle || 'Run a Goose tool'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="text-sm text-[var(--vscode-descriptionForeground)] hover:text-[var(--vscode-foreground)]"
            aria-label="Dismiss permission prompt"
          >
            Cancel
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {request.toolKind && (
            <>
              <dt className="text-[var(--vscode-descriptionForeground)]">Tool</dt>
              <dd>{request.toolKind}</dd>
            </>
          )}
          {request.sessionId && (
            <>
              <dt className="text-[var(--vscode-descriptionForeground)]">Session</dt>
              <dd className="truncate">{request.sessionId}</dd>
            </>
          )}
        </dl>

        {request.rawInputSummary && (
          <pre className="mt-3 max-h-40 overflow-auto rounded border border-[var(--vscode-input-border)] bg-[var(--vscode-input-background)] p-2 text-xs whitespace-pre-wrap break-words">
            {request.rawInputSummary}
          </pre>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {request.options.map(option => (
            <button
              key={option.optionId}
              type="button"
              onClick={() => onSelect(option.optionId)}
              className={
                option.kind.startsWith('allow')
                  ? 'rounded px-3 py-2 text-sm text-[var(--vscode-button-foreground)] bg-[var(--vscode-button-background)] hover:bg-[var(--vscode-button-hoverBackground)]'
                  : 'rounded px-3 py-2 text-sm text-[var(--vscode-button-secondaryForeground)] bg-[var(--vscode-button-secondaryBackground)] hover:bg-[var(--vscode-button-secondaryHoverBackground)]'
              }
            >
              {labelFor(option)}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

import type { LineRange } from '../shared/contextTypes';

export function selectedLines(selection: {
  readonly isEmpty: boolean;
  readonly start: { readonly line: number };
  readonly end: { readonly line: number; readonly character: number };
}): LineRange | undefined {
  if (selection.isEmpty) return undefined;
  const { start, end } = selection;
  // VS Code excludes the end position, but the context chip uses inclusive lines.
  return { startLine: start.line + 1, endLine: end.character === 0 ? end.line : end.line + 1 };
}

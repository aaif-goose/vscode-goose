import { expect, test } from 'bun:test';
import { selectedLines } from './selectedLines';

test('a selection ending at the next line start excludes that line', () => {
  expect(
    selectedLines({ isEmpty: false, start: { line: 3 }, end: { line: 5, character: 0 } })
  ).toEqual({
    startLine: 4,
    endLine: 5,
  });
});

test('a partially selected final line is included', () => {
  expect(
    selectedLines({ isEmpty: false, start: { line: 0 }, end: { line: 1, character: 1 } })
  ).toEqual({
    startLine: 1,
    endLine: 2,
  });
});

test('an empty selection still attaches the whole file', () => {
  expect(
    selectedLines({ isEmpty: true, start: { line: 4 }, end: { line: 4, character: 0 } })
  ).toBeUndefined();
});

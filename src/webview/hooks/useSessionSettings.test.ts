import { describe, expect, test } from 'bun:test';
import { SessionSettings } from '../../shared/sessionSettings';
import { canStartSettingsMutation, completesSettingsMutation } from './useSessionSettings';

const settings: SessionSettings = {
  sessionId: 'session',
  provider: {
    configId: 'provider',
    name: 'Provider',
    currentValue: 'chatgpt_codex',
    options: [{ value: 'chatgpt_codex', name: 'ChatGPT Codex' }],
  },
};

describe('session settings mutation locking', () => {
  test('keeps every control locked after a provider mutation until completion', () => {
    expect(canStartSettingsMutation(settings, null)).toBe(true);
    expect(canStartSettingsMutation(settings, settings.sessionId)).toBe(false);
    expect(completesSettingsMutation(settings.sessionId, settings, false)).toBe(false);
    expect(completesSettingsMutation(settings.sessionId, settings, true)).toBe(true);
  });

  test('unlocks when an active session changes or settings disappear', () => {
    expect(completesSettingsMutation('session', { ...settings, sessionId: 'other' }, false)).toBe(
      true
    );
    expect(completesSettingsMutation('session', null, false)).toBe(true);
  });
});

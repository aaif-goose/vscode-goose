import { describe, expect, test } from 'bun:test';
import {
  normalizeSessionSettings,
  replaceSessionConfigOptions,
  updateSessionMode,
} from './sessionSettings';

const modes = {
  currentModeId: 'smart_approve',
  availableModes: [
    { id: 'auto', name: 'Auto' },
    { id: 'smart_approve', name: 'Smart Approve' },
  ],
};

const configOptions = [
  {
    id: 'provider',
    name: 'Provider',
    type: 'select',
    currentValue: 'chatgpt_codex',
    options: [
      { value: 'chatgpt_codex', name: 'ChatGPT Codex' },
      { value: 'claude-acp', name: 'Claude ACP' },
    ],
  },
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: 'terra',
    options: [
      { value: 'terra', name: 'Terra' },
      { value: 'sol', name: 'Sol' },
    ],
  },
  {
    id: 'thinking_effort',
    name: 'Thinking effort',
    category: 'thought_level',
    type: 'select',
    currentValue: 'medium',
    options: [
      { value: 'low', name: 'Low' },
      { value: 'medium', name: 'Medium' },
    ],
  },
];

describe('session settings', () => {
  test('normalizes session/new settings from advertised ACP state', () => {
    const settings = normalizeSessionSettings('new-session', { modes, configOptions });

    expect(settings).toMatchObject({
      sessionId: 'new-session',
      provider: { configId: 'provider', currentValue: 'chatgpt_codex' },
      model: { configId: 'model', currentValue: 'terra' },
      thinking: { configId: 'thinking_effort', currentValue: 'medium' },
      mode: { currentModeId: 'smart_approve' },
    });
  });

  test('normalizes session/load settings independently of prior session state', () => {
    const settings = normalizeSessionSettings('loaded-session', {
      modes: { ...modes, currentModeId: 'auto' },
      configOptions: configOptions.map(option =>
        option.category === 'model' ? { ...option, currentValue: 'sol' } : option
      ),
    });

    expect(settings.sessionId).toBe('loaded-session');
    expect(settings.provider?.currentValue).toBe('chatgpt_codex');
    expect(settings.model?.currentValue).toBe('sol');
    expect(settings.mode?.currentModeId).toBe('auto');
  });

  test('replaces config settings and hides controls that are no longer advertised', () => {
    const initial = normalizeSessionSettings('session', { modes, configOptions });
    const updated = replaceSessionConfigOptions(initial, [configOptions[2]]);

    expect(updated.model).toBeUndefined();
    expect(updated.provider).toBeUndefined();
    expect(updated.thinking?.currentValue).toBe('medium');
    expect(updated.mode).toBeUndefined();
  });

  test('applies a live current_mode_update without inventing modes', () => {
    const initial = normalizeSessionSettings('session', { modes, configOptions });
    expect(updateSessionMode(initial, 'auto').mode?.currentModeId).toBe('auto');
  });

  test('does not expose unsupported controls', () => {
    const settings = normalizeSessionSettings('session', {
      configOptions: [{ id: 'model', category: 'model', type: 'text', currentValue: 'x' }],
    });

    expect(settings.model).toBeUndefined();
    expect(settings.provider).toBeUndefined();
    expect(settings.thinking).toBeUndefined();
    expect(settings.mode).toBeUndefined();
  });

  test('recognizes an equivalent provider category when the provider id differs', () => {
    const settings = normalizeSessionSettings('session', {
      configOptions: [
        {
          id: 'runtime-provider',
          name: 'Provider',
          category: 'provider',
          type: 'select',
          currentValue: 'opaque-id',
          options: [{ value: 'opaque-id', name: 'Opaque Provider' }],
        },
      ],
    });

    expect(settings.provider).toEqual({
      configId: 'runtime-provider',
      name: 'Provider',
      currentValue: 'opaque-id',
      options: [{ value: 'opaque-id', name: 'Opaque Provider' }],
    });
  });
});

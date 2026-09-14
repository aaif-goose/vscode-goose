import { describe, expect, test } from 'bun:test';
import * as E from 'fp-ts/Either';
import * as TE from 'fp-ts/TaskEither';
import { createJsonRpcError } from '../shared/errors';
import { DEFAULT_CAPABILITIES, SessionEntry } from '../shared/sessionTypes';
import { JsonRpcNotification } from '../shared/types';
import { JsonRpcClient } from './jsonRpcClient';
import { Logger } from './logger';
import { createSessionManager } from './sessionManager';
import { SessionStorage } from './sessionStorage';

const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => logger,
  setLevel: () => undefined,
};

function settings(
  model = 'terra',
  thinking = 'medium',
  mode = 'smart_approve',
  provider = 'chatgpt_codex'
) {
  return {
    modes: {
      currentModeId: mode,
      availableModes: [
        { id: 'auto', name: 'Auto' },
        { id: 'smart_approve', name: 'Smart Approve' },
      ],
    },
    configOptions: [
      {
        id: 'provider',
        name: 'Provider',
        type: 'select',
        currentValue: provider,
        options: [
          { value: 'chatgpt_codex', name: 'ChatGPT Codex' },
          { value: 'claude-acp', name: 'Claude ACP' },
          { value: 'openrouter', name: 'OpenRouter' },
        ],
      },
      {
        id: 'mode',
        name: 'Mode',
        category: 'mode',
        type: 'select',
        currentValue: mode,
        options: [
          { value: 'auto', name: 'Auto' },
          { value: 'smart_approve', name: 'Smart Approve' },
        ],
      },
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: model,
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
        currentValue: thinking,
        options: [
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' },
        ],
      },
    ],
  };
}

function createStorage(entries: readonly SessionEntry[] = []): SessionStorage {
  let sessions = [...entries];
  let activeSessionId: string | null = null;
  return {
    getSessions: () => sessions,
    getSession: sessionId => sessions.find(session => session.sessionId === sessionId),
    getActiveSessionId: () => activeSessionId,
    addSession: async session => {
      sessions = [session, ...sessions.filter(item => item.sessionId !== session.sessionId)];
    },
    updateSessionTitle: async (sessionId, title) => {
      sessions = sessions.map(session =>
        session.sessionId === sessionId ? { ...session, title } : session
      );
    },
    setActiveSession: async sessionId => {
      activeSessionId = sessionId;
    },
    removeSession: async () => undefined,
    clearAll: async () => undefined,
  };
}

interface RequestRecord {
  readonly method: string;
  readonly params: unknown;
}

function createClient(
  records: RequestRecord[],
  loadResponses: Record<string, unknown>
): JsonRpcClient {
  let model = 'terra';
  let thinking = 'medium';
  let provider = 'chatgpt_codex';
  return {
    request: <T>(method: string, params?: unknown) => {
      records.push({ method, params });
      const sessionId = (params as { sessionId?: string } | undefined)?.sessionId;
      const result =
        method === 'session/new'
          ? { sessionId: 'new-session', ...settings() }
          : method === 'session/load'
            ? loadResponses[sessionId ?? '']
            : method === 'session/set_config_option'
              ? (() => {
                  const config = params as { configId: string; value: string };
                  if (config.configId === 'model') model = config.value;
                  if (config.configId === 'thinking_effort') thinking = config.value;
                  if (config.configId === 'provider') {
                    provider = config.value;
                    model = provider === 'claude-acp' ? 'current' : 'terra';
                    thinking = provider === 'claude-acp' ? 'default' : 'medium';
                  }
                  return {
                    configOptions: settings(model, thinking, 'smart_approve', provider)
                      .configOptions,
                  };
                })()
              : {};
      return TE.right(result as T);
    },
    notify: () => E.right(undefined),
    onNotification: () => undefined,
    onRequest: () => undefined,
    dispose: () => undefined,
  };
}

function entry(sessionId: string): SessionEntry {
  return { sessionId, title: sessionId, cwd: '/workspace', createdAt: '2026-01-01T00:00:00.000Z' };
}

describe('SessionManager session settings', () => {
  test('initializes settings from session/new', async () => {
    const records: RequestRecord[] = [];
    const manager = createSessionManager(createStorage(), logger);
    manager.initialize(createClient(records, {}), DEFAULT_CAPABILITIES, '/workspace');

    const result = await manager.createSession()();

    expect(E.isRight(result)).toBe(true);
    expect(manager.getSessionSettings()).toMatchObject({
      sessionId: 'new-session',
      model: { currentValue: 'terra' },
      provider: { currentValue: 'chatgpt_codex' },
      thinking: { currentValue: 'medium' },
      mode: { currentModeId: 'smart_approve' },
    });
  });

  test('restores settings from session/load when switching between sessions', async () => {
    const records: RequestRecord[] = [];
    const manager = createSessionManager(createStorage([entry('first'), entry('second')]), logger);
    manager.initialize(
      createClient(records, {
        first: settings('terra', 'medium', 'smart_approve', 'chatgpt_codex'),
        second: settings('sol', 'high', 'auto', 'claude-acp'),
      }),
      DEFAULT_CAPABILITIES,
      '/workspace'
    );

    await manager.loadSession('first')();
    await manager.loadSession('second')();

    expect(manager.getSessionSettings()).toMatchObject({
      sessionId: 'second',
      model: { currentValue: 'sol' },
      provider: { currentValue: 'claude-acp' },
      thinking: { currentValue: 'high' },
      mode: { currentModeId: 'auto' },
    });

    await manager.loadSession('first')();
    expect(manager.getSessionSettings()).toMatchObject({
      sessionId: 'first',
      model: { currentValue: 'terra' },
      provider: { currentValue: 'chatgpt_codex' },
      thinking: { currentValue: 'medium' },
      mode: { currentModeId: 'smart_approve' },
    });
  });

  test('accepts live current_mode_update and config_option_update for the active session', async () => {
    const records: RequestRecord[] = [];
    const manager = createSessionManager(createStorage(), logger);
    manager.initialize(createClient(records, {}), DEFAULT_CAPABILITIES, '/workspace');
    await manager.createSession()();

    manager.updateSettingsFromSessionUpdate({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'new-session',
        update: { sessionUpdate: 'current_mode_update', currentModeId: 'auto' },
      },
    } as JsonRpcNotification);
    manager.updateSettingsFromSessionUpdate({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'new-session',
        update: {
          sessionUpdate: 'config_option_update',
          configOptions: settings('sol', 'high', 'auto', 'claude-acp').configOptions,
        },
      },
    } as JsonRpcNotification);

    expect(manager.getSessionSettings()).toMatchObject({
      model: { currentValue: 'sol' },
      provider: { currentValue: 'claude-acp' },
      thinking: { currentValue: 'high' },
      mode: { currentModeId: 'auto' },
    });
  });

  test('mutates provider, model, thinking effort, and mode on the current session without creating another', async () => {
    const records: RequestRecord[] = [];
    const manager = createSessionManager(createStorage(), logger);
    manager.initialize(createClient(records, {}), DEFAULT_CAPABILITIES, '/workspace');
    await manager.createSession()();

    await manager.setProvider('claude-acp')();
    expect(manager.getSessionSettings()).toMatchObject({
      provider: { currentValue: 'claude-acp' },
      model: { currentValue: 'current' },
      thinking: { currentValue: 'default' },
    });
    await manager.setModel('sol')();
    await manager.setThinking('high')();
    await manager.setMode('auto')();

    expect(records.filter(request => request.method === 'session/new')).toHaveLength(1);
    expect(records.slice(1)).toEqual([
      {
        method: 'session/set_config_option',
        params: { sessionId: 'new-session', configId: 'provider', value: 'claude-acp' },
      },
      {
        method: 'session/set_config_option',
        params: { sessionId: 'new-session', configId: 'model', value: 'sol' },
      },
      {
        method: 'session/set_config_option',
        params: { sessionId: 'new-session', configId: 'thinking_effort', value: 'high' },
      },
      { method: 'session/set_mode', params: { sessionId: 'new-session', modeId: 'auto' } },
    ]);
    expect(manager.getSessionSettings()).toMatchObject({
      provider: { currentValue: 'claude-acp' },
      model: { currentValue: 'sol' },
      thinking: { currentValue: 'high' },
      mode: { currentModeId: 'auto' },
    });
  });

  test('keeps the advertised selection when a settings mutation fails', async () => {
    const records: RequestRecord[] = [];
    const successfulClient = createClient(records, {});
    const client: JsonRpcClient = {
      ...successfulClient,
      request: <T>(method, params, options) =>
        method === 'session/set_config_option' || method === 'session/set_mode'
          ? TE.left(createJsonRpcError(-32000, 'Mutation rejected'))
          : successfulClient.request<T>(method, params, options),
    };
    const manager = createSessionManager(createStorage(), logger);
    manager.initialize(client, DEFAULT_CAPABILITIES, '/workspace');
    await manager.createSession()();

    const providerResult = await manager.setProvider('claude-acp')();
    const modelResult = await manager.setModel('sol')();
    const thinkingResult = await manager.setThinking('high')();
    const modeResult = await manager.setMode('auto')();

    expect(E.isLeft(providerResult)).toBe(true);
    expect(E.isLeft(modelResult)).toBe(true);
    expect(E.isLeft(thinkingResult)).toBe(true);
    expect(E.isLeft(modeResult)).toBe(true);
    expect(manager.getSessionSettings()).toMatchObject({
      provider: { currentValue: 'chatgpt_codex' },
      model: { currentValue: 'terra' },
      thinking: { currentValue: 'medium' },
      mode: { currentModeId: 'smart_approve' },
    });
    expect(records.filter(request => request.method === 'session/new')).toHaveLength(1);
  });

  test('does not let a stale provider response overwrite a newer live provider state', async () => {
    const records: RequestRecord[] = [];
    let resolveProviderResponse: (() => void) | undefined;
    const manager = createSessionManager(createStorage(), logger);
    const client: JsonRpcClient = {
      request: <T>(method, params) => {
        records.push({ method, params });
        if (method === 'session/new')
          return TE.right({ sessionId: 'new-session', ...settings() } as T);
        if (method === 'session/set_config_option') {
          return () =>
            new Promise(resolve => {
              resolveProviderResponse = () =>
                resolve(
                  E.right({
                    configOptions: settings('current', 'high', 'auto', 'claude-acp').configOptions,
                  } as T)
                );
            });
        }
        return TE.right({} as T);
      },
      notify: () => E.right(undefined),
      onNotification: () => undefined,
      onRequest: () => undefined,
      dispose: () => undefined,
    };
    manager.initialize(client, DEFAULT_CAPABILITIES, '/workspace');
    await manager.createSession()();

    const mutation = manager.setProvider('claude-acp')();
    await Promise.resolve();
    manager.updateSettingsFromSessionUpdate({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'new-session',
        update: {
          sessionUpdate: 'config_option_update',
          configOptions: settings('openrouter-model', 'medium', 'auto', 'openrouter').configOptions,
        },
      },
    } as JsonRpcNotification);
    resolveProviderResponse?.();
    await mutation;

    expect(manager.getSessionSettings()).toMatchObject({
      provider: { currentValue: 'openrouter' },
      model: { currentValue: 'openrouter-model' },
      thinking: { currentValue: 'medium' },
    });
    expect(records.filter(request => request.method === 'session/new')).toHaveLength(1);
  });
});

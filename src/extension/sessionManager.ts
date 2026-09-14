/**
 * Session manager for orchestrating session operations.
 * Coordinates between ACP client, session storage, and webview.
 */

import { pipe } from 'fp-ts/function';
import * as TE from 'fp-ts/TaskEither';
import { createJsonRpcError, GooseError } from '../shared/errors';
import {
  AcpSessionSettingsResponse,
  normalizeSessionSettings,
  replaceSessionConfigOptions,
  SessionSettings,
  updateSessionMode,
} from '../shared/sessionSettings';
import {
  AgentCapabilities,
  DEFAULT_CAPABILITIES,
  GroupedSessions,
  generateSessionTitle,
  groupSessionsByDate,
  SessionEntry,
} from '../shared/sessionTypes';
import { ChatMessage, JsonRpcNotification, MessageRole, MessageStatus } from '../shared/types';
import { JsonRpcClient } from './jsonRpcClient';
import { Logger } from './logger';
import { SessionStorage } from './sessionStorage';

interface AcpSessionNewResponse extends AcpSessionSettingsResponse {
  readonly sessionId: string;
}

interface AcpSessionLoadResponse extends AcpSessionSettingsResponse {}

interface AcpSetConfigOptionResponse {
  readonly configOptions?: unknown;
}

/** ContentBlock types from ACP */
interface AcpTextContent {
  readonly type: 'text';
  readonly text: string;
}

interface AcpResourceLinkContent {
  readonly type: 'resource_link';
  readonly uri: string;
  readonly name: string;
  readonly mimeType?: string;
}

interface AcpEmbeddedResourceContent {
  readonly type: 'resource';
  readonly resource: {
    readonly uri: string;
    readonly text?: string;
    readonly blob?: string;
    readonly mimeType?: string;
  };
}

type AcpContentBlock = AcpTextContent | AcpResourceLinkContent | AcpEmbeddedResourceContent;

interface AcpSessionUpdateParams {
  readonly sessionId: string;
  readonly update: {
    readonly sessionUpdate: string;
    readonly content?: AcpContentBlock;
    readonly currentModeId?: string;
    readonly configOptions?: unknown;
  };
}

export interface SessionManager {
  initialize(
    client: JsonRpcClient,
    capabilities: AgentCapabilities,
    workingDirectory: string
  ): void;
  createSession(): TE.TaskEither<GooseError, SessionEntry>;
  loadSession(sessionId: string): TE.TaskEither<GooseError, void>;
  getGroupedSessions(): GroupedSessions[];
  getSessions(): readonly SessionEntry[];
  getActiveSession(): SessionEntry | null;
  getActiveSessionId(): string | null;
  getSessionSettings(): SessionSettings | null;
  updateSessionTitle(sessionId: string, title: string): Promise<void>;
  setProvider(providerId: string): TE.TaskEither<GooseError, void>;
  setModel(modelId: string): TE.TaskEither<GooseError, void>;
  setThinking(value: string): TE.TaskEither<GooseError, void>;
  setMode(modeId: string): TE.TaskEither<GooseError, void>;
  updateSettingsFromSessionUpdate(notification: JsonRpcNotification): void;
  onSettingsChange(callback: (settings: SessionSettings | null) => void): () => void;
  hasLoadSessionCapability(): boolean;
  hasEmbeddedContextCapability(): boolean;
  onHistoryMessage(callback: (message: ChatMessage) => void): () => void;
  onHistoryComplete(callback: (sessionId: string, messageCount: number) => void): () => void;
  dispose(): void;
}

export function createSessionManager(storage: SessionStorage, logger: Logger): SessionManager {
  let client: JsonRpcClient | null = null;
  let capabilities: AgentCapabilities = DEFAULT_CAPABILITIES;
  let workingDirectory = '';
  const historyMessageCallbacks: ((message: ChatMessage) => void)[] = [];
  const historyCompleteCallbacks: ((sessionId: string, messageCount: number) => void)[] = [];
  const settingsCallbacks: ((settings: SessionSettings | null) => void)[] = [];
  let sessionSettings: SessionSettings | null = null;
  let settingsRevision = 0;

  const setSessionSettings = (settings: SessionSettings | null): void => {
    settingsRevision++;
    sessionSettings = settings;
    settingsCallbacks.forEach(callback => callback(settings));
  };

  const generateId = (): string => {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  };

  const initialize = (
    rpcClient: JsonRpcClient,
    agentCapabilities: AgentCapabilities,
    cwd: string
  ): void => {
    client = rpcClient;
    capabilities = agentCapabilities;
    workingDirectory = cwd;
    logger.info('SessionManager initialized');
  };

  const createSession = (): TE.TaskEither<GooseError, SessionEntry> => {
    if (!client) {
      return TE.left(createJsonRpcError(-32000, 'Client not initialized'));
    }

    const rpcClient = client;

    return pipe(
      rpcClient.request<AcpSessionNewResponse>('session/new', {
        cwd: workingDirectory,
        mcpServers: [],
      }),
      TE.map(response => {
        const session: SessionEntry = {
          sessionId: response.sessionId,
          title: 'New Session',
          cwd: workingDirectory,
          createdAt: new Date().toISOString(),
        };

        storage.addSession(session);
        storage.setActiveSession(session.sessionId);
        setSessionSettings(normalizeSessionSettings(session.sessionId, response));

        logger.info(`Created session: ${session.sessionId}`);
        return session;
      })
    );
  };

  const loadSession = (sessionId: string): TE.TaskEither<GooseError, void> => {
    if (!client) {
      return TE.left(createJsonRpcError(-32000, 'Client not initialized'));
    }

    const session = storage.getSession(sessionId);
    if (!session) {
      return TE.left(createJsonRpcError(-32001, `Session not found: ${sessionId}`));
    }

    if (!capabilities.loadSession) {
      logger.info('loadSession capability not available, switching without history');
      storage.setActiveSession(sessionId);
      setSessionSettings(null);
      return TE.right(undefined);
    }

    const rpcClient = client;
    let messageCount = 0;
    let isLoadingSession = true;
    setSessionSettings(null);

    rpcClient.onNotification((notification: JsonRpcNotification) => {
      if (!isLoadingSession) return;
      if (notification.method !== 'session/update') return;

      const params = notification.params as AcpSessionUpdateParams | undefined;
      if (!params?.update) return;

      const { sessionUpdate, content } = params.update;
      if (!content) return;

      const role =
        sessionUpdate === 'user_message_chunk'
          ? MessageRole.USER
          : sessionUpdate === 'agent_message_chunk'
            ? MessageRole.ASSISTANT
            : null;

      if (!role) return;

      // Handle different content types
      if (content.type === 'text') {
        const msg: ChatMessage = {
          id: generateId(),
          role,
          content: content.text,
          timestamp: undefined,
          status: MessageStatus.COMPLETE,
        };
        historyMessageCallbacks.forEach(cb => cb(msg));
        messageCount++;
      } else if (content.type === 'resource_link') {
        // Resource link - reference without content
        const fileName = content.name || content.uri.split('/').pop() || 'file';
        const filePath = content.uri.replace(/^file:\/\//, '');
        const msg: ChatMessage = {
          id: generateId(),
          role,
          content: '', // No text content
          timestamp: undefined,
          status: MessageStatus.COMPLETE,
          context: [
            {
              filePath,
              fileName,
            },
          ],
        };
        historyMessageCallbacks.forEach(cb => cb(msg));
        messageCount++;
      } else if (content.type === 'resource') {
        // Embedded resource - has actual content
        const uri = content.resource.uri;
        const filePath = uri.replace(/^file:\/\//, '').split('#')[0];
        const fileName = filePath.split('/').pop() || 'file';
        const fileContent = content.resource.text || '';
        const msg: ChatMessage = {
          id: generateId(),
          role,
          content: '', // No text content, it's in context
          timestamp: undefined,
          status: MessageStatus.COMPLETE,
          context: [
            {
              filePath,
              fileName,
              content: fileContent,
            },
          ],
        };
        historyMessageCallbacks.forEach(cb => cb(msg));
        messageCount++;
      }
    });

    return pipe(
      rpcClient.request<AcpSessionLoadResponse>('session/load', {
        sessionId,
        cwd: session.cwd,
        mcpServers: [],
      }),
      TE.map(response => {
        isLoadingSession = false;
        storage.setActiveSession(sessionId);
        setSessionSettings(normalizeSessionSettings(sessionId, response));
        historyCompleteCallbacks.forEach(cb => cb(sessionId, messageCount));
        logger.info(`Loaded session: ${sessionId} with ${messageCount} messages`);
      }),
      TE.mapLeft(error => {
        isLoadingSession = false;
        logger.error('Failed to load session:', error);
        return error;
      })
    );
  };

  const getGroupedSessions = (): GroupedSessions[] => {
    const sessions = storage.getSessions();
    return groupSessionsByDate(sessions);
  };

  const getSessions = (): readonly SessionEntry[] => {
    return storage.getSessions();
  };

  const getActiveSession = (): SessionEntry | null => {
    const activeId = storage.getActiveSessionId();
    if (!activeId) return null;
    return storage.getSession(activeId) ?? null;
  };

  const getActiveSessionId = (): string | null => {
    return storage.getActiveSessionId();
  };

  const getSessionSettings = (): SessionSettings | null => sessionSettings;

  const updateSessionTitle = async (sessionId: string, title: string): Promise<void> => {
    const generatedTitle = generateSessionTitle(title);
    await storage.updateSessionTitle(sessionId, generatedTitle);
    logger.debug(`Updated session title: ${sessionId} -> ${generatedTitle}`);
  };

  const setConfigOption = (
    setting: 'provider' | 'model' | 'thinking',
    value: string
  ): TE.TaskEither<GooseError, void> => {
    const sessionId = sessionSettings?.sessionId;
    const option = sessionSettings?.[setting];
    if (!client || !sessionId || !option) {
      return TE.left(
        createJsonRpcError(-32002, `${setting} setting is not available for this session`)
      );
    }
    if (!option.options.some(choice => choice.value === value)) {
      return TE.left(createJsonRpcError(-32602, `Unsupported ${setting} value: ${value}`));
    }
    const requestRevision = settingsRevision;

    return pipe(
      client.request<AcpSetConfigOptionResponse>('session/set_config_option', {
        sessionId,
        configId: option.configId,
        value,
      }),
      TE.map(response => {
        if (
          sessionSettings?.sessionId === sessionId &&
          settingsRevision === requestRevision &&
          response.configOptions !== undefined
        ) {
          setSessionSettings(replaceSessionConfigOptions(sessionSettings, response.configOptions));
        }
      })
    );
  };

  const setProvider = (providerId: string): TE.TaskEither<GooseError, void> =>
    setConfigOption('provider', providerId);

  const setModel = (modelId: string): TE.TaskEither<GooseError, void> =>
    setConfigOption('model', modelId);

  const setThinking = (value: string): TE.TaskEither<GooseError, void> =>
    setConfigOption('thinking', value);

  const setMode = (modeId: string): TE.TaskEither<GooseError, void> => {
    const sessionId = sessionSettings?.sessionId;
    if (
      !client ||
      !sessionId ||
      !sessionSettings.mode?.availableModes.some(mode => mode.id === modeId)
    ) {
      return TE.left(
        createJsonRpcError(-32002, `Mode is not available for this session: ${modeId}`)
      );
    }
    const requestRevision = settingsRevision;

    return pipe(
      client.request('session/set_mode', { sessionId, modeId }),
      TE.map(() => {
        if (sessionSettings?.sessionId === sessionId && settingsRevision === requestRevision) {
          setSessionSettings(updateSessionMode(sessionSettings, modeId));
        }
      })
    );
  };

  const updateSettingsFromSessionUpdate = (notification: JsonRpcNotification): void => {
    if (notification.method !== 'session/update') return;
    const params = notification.params as AcpSessionUpdateParams | undefined;
    if (!params?.sessionId || !params.update || sessionSettings?.sessionId !== params.sessionId)
      return;

    if (params.update.sessionUpdate === 'current_mode_update' && params.update.currentModeId) {
      setSessionSettings(updateSessionMode(sessionSettings, params.update.currentModeId));
    }
    if (params.update.sessionUpdate === 'config_option_update') {
      setSessionSettings(replaceSessionConfigOptions(sessionSettings, params.update.configOptions));
    }
  };

  const hasLoadSessionCapability = (): boolean => {
    return capabilities.loadSession;
  };

  const hasEmbeddedContextCapability = (): boolean => {
    return capabilities.promptCapabilities.embeddedContext;
  };

  const onHistoryMessage = (callback: (message: ChatMessage) => void): (() => void) => {
    historyMessageCallbacks.push(callback);
    return () => {
      const index = historyMessageCallbacks.indexOf(callback);
      if (index > -1) {
        historyMessageCallbacks.splice(index, 1);
      }
    };
  };

  const onHistoryComplete = (
    callback: (sessionId: string, messageCount: number) => void
  ): (() => void) => {
    historyCompleteCallbacks.push(callback);
    return () => {
      const index = historyCompleteCallbacks.indexOf(callback);
      if (index > -1) {
        historyCompleteCallbacks.splice(index, 1);
      }
    };
  };

  const onSettingsChange = (callback: (settings: SessionSettings | null) => void): (() => void) => {
    settingsCallbacks.push(callback);
    return () => {
      const index = settingsCallbacks.indexOf(callback);
      if (index > -1) settingsCallbacks.splice(index, 1);
    };
  };

  const dispose = (): void => {
    client = null;
    historyMessageCallbacks.length = 0;
    historyCompleteCallbacks.length = 0;
    settingsCallbacks.length = 0;
    sessionSettings = null;
    logger.debug('SessionManager disposed');
  };

  return {
    initialize,
    createSession,
    loadSession,
    getGroupedSessions,
    getSessions,
    getActiveSession,
    getActiveSessionId,
    getSessionSettings,
    updateSessionTitle,
    setProvider,
    setModel,
    setThinking,
    setMode,
    updateSettingsFromSessionUpdate,
    onSettingsChange,
    hasLoadSessionCapability,
    hasEmbeddedContextCapability,
    onHistoryMessage,
    onHistoryComplete,
    dispose,
  };
}

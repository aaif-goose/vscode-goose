import { describe, expect, test } from 'bun:test';
import type { AnyWebviewMessage, PermissionOption, WebviewMessage } from '../shared/messages';
import { createPermissionResponseMessage, WebviewMessageType } from '../shared/messages';
import { createMockStreams } from '../test/mocks/streams';
import { createJsonRpcClient } from './jsonRpcClient';
import type { Logger } from './logger';
import {
  createPermissionRequestController,
  PermissionRequestController,
} from './permissionRequestController';
import type { WebviewProvider } from './webviewProvider';

const noop = (): void => undefined;
const logger: Logger = {
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
  child: () => logger,
  setLevel: noop,
};

const options: readonly PermissionOption[] = [
  { optionId: 'allow_once-id', name: 'allow_once', kind: 'allow_once' },
  { optionId: 'allow_always-id', name: 'allow_always', kind: 'allow_always' },
  { optionId: 'reject_once-id', name: 'reject_once', kind: 'reject_once' },
  { optionId: 'reject_always-id', name: 'reject_always', kind: 'reject_always' },
];

function createFakeProvider(ready = true): {
  readonly provider: WebviewProvider;
  readonly posted: AnyWebviewMessage[];
  readonly receive: (message: AnyWebviewMessage) => void;
  readonly disposeView: () => void;
} {
  const posted: AnyWebviewMessage[] = [];
  const messageCallbacks: ((message: AnyWebviewMessage) => void)[] = [];
  const disposeCallbacks: (() => void)[] = [];
  const provider = {
    postMessage: (message: AnyWebviewMessage) => posted.push(message),
    onMessage: (callback: (message: AnyWebviewMessage) => void) => {
      messageCallbacks.push(callback);
      return { dispose: () => messageCallbacks.splice(messageCallbacks.indexOf(callback), 1) };
    },
    onDidDispose: (callback: () => void) => {
      disposeCallbacks.push(callback);
      return { dispose: () => disposeCallbacks.splice(disposeCallbacks.indexOf(callback), 1) };
    },
    waitForReady: async () => ready,
  } as unknown as WebviewProvider;

  return {
    provider,
    posted,
    receive: message => messageCallbacks.forEach(callback => callback(message)),
    disposeView: () => disposeCallbacks.forEach(callback => callback()),
  };
}

async function nextTick(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
}

async function expectOutboundPermissionResponse(optionId?: string): Promise<void> {
  const fake = createFakeProvider();
  const controller = createPermissionRequestController(fake.provider, logger);
  const streams = createMockStreams();
  const client = createJsonRpcClient({
    stdin: streams.stdin,
    stdout: streams.stdout,
    logger,
  });
  const requestId = `goose-request-${optionId ?? 'cancelled'}`;
  const wireOptions: readonly PermissionOption[] = [
    { optionId: 'allow_once', name: 'allow_once', kind: 'allow_once' },
    { optionId: 'allow_always', name: 'allow_always', kind: 'allow_always' },
    { optionId: 'reject_once', name: 'reject_once', kind: 'reject_once' },
    { optionId: 'reject_always', name: 'reject_always', kind: 'reject_always' },
  ];

  client.onRequest(() =>
    controller.requestPermission({
      sessionId: 'session-1',
      toolCallId: 'tool-1',
      toolTitle: 'Run command',
      toolKind: 'shell',
      options: wireOptions,
    })
  );
  streams.pushResponse(
    JSON.stringify({
      jsonrpc: '2.0',
      id: requestId,
      method: 'session/request_permission',
      params: { sessionId: 'session-1', toolCall: { toolCallId: 'tool-1' }, options: wireOptions },
    })
  );
  await nextTick();

  const prompt = fake.posted[0] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
  fake.receive(createPermissionResponseMessage(prompt.payload.requestId, optionId));
  await nextTick();

  expect(JSON.parse(streams.written[0].trim())).toEqual({
    jsonrpc: '2.0',
    id: requestId,
    result: optionId
      ? { outcome: { outcome: 'selected', optionId } }
      : { outcome: { outcome: 'cancelled' } },
  });
}

function request(controller: PermissionRequestController) {
  return controller.requestPermission({
    sessionId: 'session-1',
    toolCallId: 'tool-1',
    toolTitle: 'Run command',
    toolKind: 'shell',
    rawInputSummary: '{"command":"pwd"}',
    options,
  });
}

describe('permission request controller', () => {
  for (const option of options) {
    test(`returns ${option.kind} with Goose's option ID`, async () => {
      const fake = createFakeProvider();
      const controller = createPermissionRequestController(fake.provider, logger);
      const result = request(controller);
      await nextTick();

      const prompt = fake.posted[0] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
      expect(prompt.type).toBe(WebviewMessageType.PERMISSION_REQUEST);
      fake.receive(createPermissionResponseMessage(prompt.payload.requestId, option.optionId));

      expect(await result).toEqual({ outcome: { outcome: 'selected', optionId: option.optionId } });
    });
  }

  test('cancels a dismissed prompt', async () => {
    const fake = createFakeProvider();
    const controller = createPermissionRequestController(fake.provider, logger);
    const result = request(controller);
    await nextTick();

    const prompt = fake.posted[0] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
    fake.receive(createPermissionResponseMessage(prompt.payload.requestId));
    expect(await result).toEqual({ outcome: { outcome: 'cancelled' } });
  });

  test('logs only permission response correlation and outcome fields', async () => {
    const logged: string[] = [];
    const diagnosticLogger: Logger = { ...logger, info: message => logged.push(message) };
    const fake = createFakeProvider();
    const controller = createPermissionRequestController(fake.provider, diagnosticLogger);
    const result = request(controller);
    await nextTick();

    const prompt = fake.posted[0] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
    fake.receive(createPermissionResponseMessage(prompt.payload.requestId, 'reject_once-id'));
    await result;

    expect(logged).toEqual([
      `Permission response requestId=${prompt.payload.requestId} optionId=reject_once-id optionKind=reject_once outcome=selected`,
    ]);
  });

  for (const optionId of ['allow_once', 'allow_always', 'reject_once', 'reject_always']) {
    test(`returns the full ACP result for ${optionId} with the original request ID`, async () => {
      await expectOutboundPermissionResponse(optionId);
    });
  }

  test('returns the full cancelled ACP result for a dismissed prompt with the original request ID', async () => {
    await expectOutboundPermissionResponse();
  });

  test('never auto-approves a displayed prompt', async () => {
    const fake = createFakeProvider();
    const controller = createPermissionRequestController(fake.provider, logger);
    let settled = false;
    const result = request(controller).then(value => {
      settled = true;
      return value;
    });
    await nextTick();

    expect(fake.posted).toHaveLength(1);
    expect(settled).toBe(false);
    controller.cancelPending();
    expect(await result).toEqual({ outcome: { outcome: 'cancelled' } });
  });

  test('serializes multiple requests and ignores a stale response', async () => {
    const fake = createFakeProvider();
    const controller = createPermissionRequestController(fake.provider, logger);
    const first = request(controller);
    const second = request(controller);
    await nextTick();

    expect(fake.posted).toHaveLength(1);
    const firstPrompt = fake.posted[0] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
    const firstRequestId = firstPrompt.payload.requestId;
    fake.receive(createPermissionResponseMessage('not-the-active-request', options[0].optionId));
    expect(fake.posted).toHaveLength(1);

    fake.receive(createPermissionResponseMessage(firstRequestId, options[0].optionId));
    expect(await first).toEqual({
      outcome: { outcome: 'selected', optionId: options[0].optionId },
    });
    await nextTick();

    expect(fake.posted).toHaveLength(2);
    const secondPrompt = fake.posted[1] as WebviewMessage<WebviewMessageType.PERMISSION_REQUEST>;
    const secondRequestId = secondPrompt.payload.requestId;
    fake.receive(createPermissionResponseMessage(secondRequestId, options[2].optionId));
    expect(await second).toEqual({
      outcome: { outcome: 'selected', optionId: options[2].optionId },
    });
  });

  test('fails closed when the webview is unavailable', async () => {
    const fake = createFakeProvider(false);
    const controller = createPermissionRequestController(fake.provider, logger, {
      webviewReadyTimeoutMs: 0,
    });

    expect(await request(controller)).toEqual({ outcome: { outcome: 'cancelled' } });
    expect(fake.posted).toHaveLength(0);
  });

  test('cancels an active prompt when the webview closes', async () => {
    const fake = createFakeProvider();
    const controller = createPermissionRequestController(fake.provider, logger);
    const result = request(controller);
    await nextTick();

    fake.disposeView();
    expect(await result).toEqual({ outcome: { outcome: 'cancelled' } });
  });
});

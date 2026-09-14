import { describe, expect, test } from 'bun:test';
import {
  buildErrorBlockContent,
  createSessionSettingsMessage,
  createSetSessionModelMessage,
  createSetSessionProviderMessage,
  createVersionStatusMessage,
  isSendMessageMessage,
  isSessionSettingsMessage,
  isSetSessionProviderMessage,
  isStatusUpdateMessage,
  isVersionStatusMessage,
  isWebviewMessage,
  WebviewMessageType,
} from './messages';

describe('isWebviewMessage', () => {
  test('returns true for valid message with matching type', () => {
    const msg = { type: WebviewMessageType.STATUS_UPDATE, payload: { status: 'running' } };
    expect(isWebviewMessage(msg, WebviewMessageType.STATUS_UPDATE)).toBe(true);
  });

  test('returns false for message with different type', () => {
    const msg = { type: WebviewMessageType.GET_STATUS, payload: {} };
    expect(isWebviewMessage(msg, WebviewMessageType.STATUS_UPDATE)).toBe(false);
  });

  test('returns false for object missing type field', () => {
    const msg = { payload: { status: 'running' } };
    expect(isWebviewMessage(msg, WebviewMessageType.STATUS_UPDATE)).toBe(false);
  });

  test('returns false for null', () => {
    expect(isWebviewMessage(null, WebviewMessageType.STATUS_UPDATE)).toBe(false);
  });

  test('returns false for undefined', () => {
    expect(isWebviewMessage(undefined, WebviewMessageType.STATUS_UPDATE)).toBe(false);
  });

  test('returns false for non-object primitives', () => {
    expect(isWebviewMessage('string', WebviewMessageType.STATUS_UPDATE)).toBe(false);
    expect(isWebviewMessage(123, WebviewMessageType.STATUS_UPDATE)).toBe(false);
    expect(isWebviewMessage(true, WebviewMessageType.STATUS_UPDATE)).toBe(false);
  });

  test('returns false for array', () => {
    expect(isWebviewMessage([], WebviewMessageType.STATUS_UPDATE)).toBe(false);
    expect(
      isWebviewMessage(
        [{ type: WebviewMessageType.STATUS_UPDATE }],
        WebviewMessageType.STATUS_UPDATE
      )
    ).toBe(false);
  });
});

describe('isStatusUpdateMessage', () => {
  test('returns true for valid STATUS_UPDATE message', () => {
    const validMsg = { type: WebviewMessageType.STATUS_UPDATE, payload: { status: 'running' } };
    expect(isStatusUpdateMessage(validMsg)).toBe(true);
  });

  test('returns false for different message type', () => {
    const invalidMsg = { type: WebviewMessageType.GET_STATUS, payload: {} };
    expect(isStatusUpdateMessage(invalidMsg)).toBe(false);
  });

  test('returns false for null', () => {
    expect(isStatusUpdateMessage(null)).toBe(false);
  });
});

describe('isSendMessageMessage', () => {
  test('returns true for valid SEND_MESSAGE message', () => {
    const validMsg = {
      type: WebviewMessageType.SEND_MESSAGE,
      payload: { content: 'hello', messageId: '1', responseId: '2' },
    };
    expect(isSendMessageMessage(validMsg)).toBe(true);
  });

  test('returns false for different message type', () => {
    const invalidMsg = { type: WebviewMessageType.STATUS_UPDATE, payload: { status: 'running' } };
    expect(isSendMessageMessage(invalidMsg)).toBe(false);
  });

  test('returns false for undefined', () => {
    expect(isSendMessageMessage(undefined)).toBe(false);
  });
});

describe('createVersionStatusMessage', () => {
  test('carries configuredPath in blocked_missing payload when provided', () => {
    const msg = createVersionStatusMessage('blocked_missing', '1.16.0', {
      installUrl: 'https://example.com/install',
      configuredPath: '/bad/path/goose',
    });
    expect(msg.type).toBe(WebviewMessageType.VERSION_STATUS);
    expect(msg.payload.status).toBe('blocked_missing');
    expect(msg.payload.configuredPath).toBe('/bad/path/goose');
  });
});

describe('session settings messages', () => {
  test('preserves the agent-advertised settings and selection values', () => {
    const settings = {
      sessionId: 'session-1',
      model: {
        configId: 'model',
        name: 'Model',
        currentValue: 'terra',
        options: [{ value: 'terra', name: 'Terra' }],
      },
    };
    const state = createSessionSettingsMessage(settings);
    const selection = createSetSessionModelMessage('terra');
    const providerSelection = createSetSessionProviderMessage('claude-acp');

    expect(isSessionSettingsMessage(state)).toBe(true);
    expect(state.payload.settings).toEqual(settings);
    expect(selection.payload.modelId).toBe('terra');
    expect(providerSelection.payload.providerId).toBe('claude-acp');
    expect(isSetSessionProviderMessage(providerSelection)).toBe(true);
  });

  test('marks only completed mutations so live updates do not unlock controls early', () => {
    expect(createSessionSettingsMessage(null).payload.mutationComplete).toBeUndefined();
    expect(createSessionSettingsMessage(null, true).payload.mutationComplete).toBe(true);
  });
});

describe('createVersionStatusMessage', () => {
  test('carries configuredPath in blocked_missing payload when provided', () => {
    const msg = createVersionStatusMessage('blocked_missing', '1.16.0', {
      installUrl: 'https://example.com/install',
      configuredPath: '/bad/path/goose',
    });
    expect(msg.type).toBe(WebviewMessageType.VERSION_STATUS);
    expect(msg.payload.status).toBe('blocked_missing');
    expect(msg.payload.configuredPath).toBe('/bad/path/goose');
  });
});

describe('isVersionStatusMessage', () => {
  test('returns true for valid VERSION_STATUS message', () => {
    const validMsg = {
      type: WebviewMessageType.VERSION_STATUS,
      payload: { status: 'compatible', minimumVersion: '1.16.0' },
    };
    expect(isVersionStatusMessage(validMsg)).toBe(true);
  });

  test('returns false for different message type', () => {
    const invalidMsg = {
      type: WebviewMessageType.ERROR,
      payload: { title: 'Error', message: 'oops' },
    };
    expect(isVersionStatusMessage(invalidMsg)).toBe(false);
  });

  test('returns false for malformed object', () => {
    expect(isVersionStatusMessage({ wrongField: 'value' })).toBe(false);
  });
});

describe('buildErrorBlockContent', () => {
  test('joins title and message with a colon', () => {
    const content = buildErrorBlockContent({
      title: 'Message Send Failed',
      message: 'Failed to send message: Internal error — Missing provider',
    });

    expect(content).toBe(
      'Message Send Failed: Failed to send message: Internal error — Missing provider'
    );
  });

  test('returns title when message is empty', () => {
    expect(buildErrorBlockContent({ title: 'Message Send Failed', message: '' })).toBe(
      'Message Send Failed'
    );
  });

  test('returns title when message is whitespace', () => {
    expect(buildErrorBlockContent({ title: 'Message Send Failed', message: '   ' })).toBe(
      'Message Send Failed'
    );
  });

  test('returns message when title is empty', () => {
    expect(buildErrorBlockContent({ title: '', message: 'Something failed' })).toBe(
      'Something failed'
    );
  });

  test('returns static fallback when both title and message are blank', () => {
    expect(buildErrorBlockContent({ title: '', message: '' })).toBe(
      'Something went wrong. Check the Goose output log for details.'
    );
    expect(buildErrorBlockContent({ title: '  ', message: ' ' })).toBe(
      'Something went wrong. Check the Goose output log for details.'
    );
  });
});

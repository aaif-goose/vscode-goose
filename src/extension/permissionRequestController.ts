/**
 * Serializes ACP permission requests while a user chooses in the webview.
 */

import {
  createPermissionRequestMessage,
  isPermissionResponseMessage,
  PermissionRequestPayload,
} from '../shared/messages';
import { Logger } from './logger';
import { WebviewProvider } from './webviewProvider';

const DEFAULT_WEBVIEW_READY_TIMEOUT_MS = 5_000;

export type PermissionResult =
  | { readonly outcome: { readonly outcome: 'selected'; readonly optionId: string } }
  | { readonly outcome: { readonly outcome: 'cancelled' } };

interface PendingPermission {
  readonly request: PermissionRequestPayload;
  readonly resolve: (result: PermissionResult) => void;
}

export interface PermissionRequestController {
  readonly requestPermission: (
    request: Omit<PermissionRequestPayload, 'requestId'>
  ) => Promise<PermissionResult>;
  readonly cancelPending: () => void;
  readonly dispose: () => void;
}

export interface PermissionRequestControllerOptions {
  readonly webviewReadyTimeoutMs?: number;
}

const cancelled = (): PermissionResult => ({ outcome: { outcome: 'cancelled' } });

export function createPermissionRequestController(
  provider: WebviewProvider,
  logger: Logger,
  options: PermissionRequestControllerOptions = {}
): PermissionRequestController {
  const webviewReadyTimeoutMs = options.webviewReadyTimeoutMs ?? DEFAULT_WEBVIEW_READY_TIMEOUT_MS;
  const queue: PendingPermission[] = [];
  let active: PendingPermission | null = null;
  let nextRequestId = 1;
  let disposed = false;

  const completeActive = (result: PermissionResult): void => {
    const current = active;
    if (!current) return;
    active = null;
    current.resolve(result);
    void showNext();
  };

  const showNext = async (): Promise<void> => {
    if (disposed || active || queue.length === 0) return;

    const next = queue.shift();
    if (!next) return;
    active = next;

    if (next.request.options.length === 0) {
      logger.warn(`Permission request ${next.request.requestId} had no options; declining it`);
      completeActive(cancelled());
      return;
    }

    const ready = await provider.waitForReady(webviewReadyTimeoutMs);
    if (active !== next) return;

    if (!ready) {
      logger.warn(`Permission request ${next.request.requestId} timed out waiting for the webview`);
      completeActive(cancelled());
      return;
    }

    provider.postMessage(createPermissionRequestMessage(next.request));
  };

  const messageSubscription = provider.onMessage(message => {
    if (!isPermissionResponseMessage(message) || !active) return;

    const { requestId, optionId } = message.payload;
    if (requestId !== active.request.requestId) {
      logger.warn(`Ignoring permission response for stale request ${requestId}`);
      return;
    }

    const option = active.request.options.find(candidate => candidate.optionId === optionId);
    const result = option
      ? { outcome: { outcome: 'selected', optionId: option.optionId } }
      : cancelled();
    logger.info(
      `Permission response requestId=${requestId} optionId=${option?.optionId ?? 'dismissed'} optionKind=${option?.kind ?? 'none'} outcome=${result.outcome.outcome}`
    );
    completeActive(result);
  });

  const disposeSubscription = provider.onDidDispose(() => {
    completeActive(cancelled());
  });

  const requestPermission = (
    request: Omit<PermissionRequestPayload, 'requestId'>
  ): Promise<PermissionResult> =>
    new Promise(resolve => {
      if (disposed) {
        resolve(cancelled());
        return;
      }

      queue.push({
        request: { ...request, requestId: `permission-${nextRequestId++}` },
        resolve,
      });
      void showNext();
    });

  const cancelPending = (): void => {
    completeActive(cancelled());
    while (queue.length > 0) queue.shift()?.resolve(cancelled());
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    messageSubscription.dispose();
    disposeSubscription.dispose();
    cancelPending();
  };

  return { requestPermission, cancelPending, dispose };
}

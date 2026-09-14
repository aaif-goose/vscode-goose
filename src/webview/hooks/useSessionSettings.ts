import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createSetSessionModelMessage,
  createSetSessionModeMessage,
  createSetSessionProviderMessage,
  createSetSessionThinkingMessage,
  isSessionSettingsMessage,
} from '../../shared/messages';
import { SessionSettings } from '../../shared/sessionSettings';
import { onMessage, postMessage } from '../bridge';

export interface UseSessionSettingsReturn {
  settings: SessionSettings | null;
  isUpdating: boolean;
  setProvider: (providerId: string) => void;
  setModel: (modelId: string) => void;
  setThinking: (value: string) => void;
  setMode: (modeId: string) => void;
}

export function canStartSettingsMutation(
  settings: SessionSettings | null,
  pendingSessionId: string | null
): boolean {
  return Boolean(settings && !pendingSessionId);
}

export function completesSettingsMutation(
  pendingSessionId: string | null,
  nextSettings: SessionSettings | null,
  mutationComplete: boolean
): boolean {
  return Boolean(
    pendingSessionId &&
      (mutationComplete || !nextSettings || pendingSessionId !== nextSettings.sessionId)
  );
}

export function useSessionSettings(): UseSessionSettingsReturn {
  const [settings, setSettings] = useState<SessionSettings | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const pendingSessionId = useRef<string | null>(null);

  useEffect(() => {
    return onMessage(message => {
      if (isSessionSettingsMessage(message)) {
        const nextSettings = message.payload.settings;
        setSettings(nextSettings);
        if (
          completesSettingsMutation(
            pendingSessionId.current,
            nextSettings,
            message.payload.mutationComplete === true
          )
        ) {
          pendingSessionId.current = null;
          setIsUpdating(false);
        }
      }
    });
  }, []);

  const beginMutation = useCallback(
    (message: () => void) => {
      if (!settings || !canStartSettingsMutation(settings, pendingSessionId.current)) return;
      pendingSessionId.current = settings.sessionId;
      setIsUpdating(true);
      message();
    },
    [settings]
  );

  const setModel = useCallback(
    (modelId: string) => beginMutation(() => postMessage(createSetSessionModelMessage(modelId))),
    [beginMutation]
  );

  const setProvider = useCallback(
    (providerId: string) =>
      beginMutation(() => postMessage(createSetSessionProviderMessage(providerId))),
    [beginMutation]
  );

  const setThinking = useCallback(
    (value: string) => beginMutation(() => postMessage(createSetSessionThinkingMessage(value))),
    [beginMutation]
  );

  const setMode = useCallback(
    (modeId: string) => beginMutation(() => postMessage(createSetSessionModeMessage(modeId))),
    [beginMutation]
  );

  return { settings, isUpdating, setProvider, setModel, setThinking, setMode };
}

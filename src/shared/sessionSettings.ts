/**
 * Runtime session settings advertised by an ACP agent.
 * These are deliberately transient: Goose owns their values and persistence.
 */

export interface SessionSettingChoice {
  readonly value: string;
  readonly name: string;
  readonly description?: string;
}

export interface SessionSettingOption {
  readonly configId: string;
  readonly name: string;
  readonly description?: string;
  readonly currentValue: string;
  readonly options: readonly SessionSettingChoice[];
}

export interface SessionMode {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

export interface SessionSettings {
  readonly sessionId: string;
  readonly provider?: SessionSettingOption;
  readonly model?: SessionSettingOption;
  readonly thinking?: SessionSettingOption;
  readonly mode?: {
    readonly currentModeId: string;
    readonly availableModes: readonly SessionMode[];
  };
}

interface AcpConfigOption {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly description?: unknown;
  readonly category?: unknown;
  readonly type?: unknown;
  readonly currentValue?: unknown;
  readonly options?: unknown;
}

interface AcpModes {
  readonly currentModeId?: unknown;
  readonly availableModes?: unknown;
}

export interface AcpSessionSettingsResponse {
  readonly modes?: AcpModes;
  readonly configOptions?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function parseChoices(value: unknown): readonly SessionSettingChoice[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap(option => {
    const record = asRecord(option);
    if (!record || typeof record.value !== 'string' || typeof record.name !== 'string') return [];
    return [
      {
        value: record.value,
        name: record.name,
        ...(typeof record.description === 'string' && { description: record.description }),
      },
    ];
  });
}

function parseSettingOption(
  value: unknown,
  matches: (option: AcpConfigOption) => boolean
): SessionSettingOption | undefined {
  const option = value as AcpConfigOption;
  if (
    !matches(option) ||
    option.type !== 'select' ||
    typeof option.id !== 'string' ||
    typeof option.name !== 'string' ||
    typeof option.currentValue !== 'string'
  ) {
    return undefined;
  }

  const options = parseChoices(option.options);
  if (options.length === 0) return undefined;

  return {
    configId: option.id,
    name: option.name,
    ...(typeof option.description === 'string' && { description: option.description }),
    currentValue: option.currentValue,
    options,
  };
}

function parseMode(value: unknown): SessionSettings['mode'] {
  const modes = value as AcpModes | undefined;
  if (!modes || typeof modes.currentModeId !== 'string' || !Array.isArray(modes.availableModes)) {
    return undefined;
  }

  const availableModes = modes.availableModes.flatMap(mode => {
    const record = asRecord(mode);
    if (!record || typeof record.id !== 'string' || typeof record.name !== 'string') return [];
    return [
      {
        id: record.id,
        name: record.name,
        ...(typeof record.description === 'string' && { description: record.description }),
      },
    ];
  });

  return availableModes.length > 0
    ? { currentModeId: modes.currentModeId, availableModes }
    : undefined;
}

function configOptions(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function settingFor(
  options: readonly unknown[],
  matches: (option: AcpConfigOption) => boolean
): SessionSettingOption | undefined {
  return options.map(option => parseSettingOption(option, matches)).find(Boolean);
}

function settingForCategory(
  options: readonly unknown[],
  category: string
): SessionSettingOption | undefined {
  return settingFor(options, option => option.category === category);
}

function providerSetting(options: readonly unknown[]): SessionSettingOption | undefined {
  return settingFor(options, option => option.id === 'provider' || option.category === 'provider');
}

/** Normalize the settings payload returned from ACP session/new or session/load. */
export function normalizeSessionSettings(
  sessionId: string,
  response: AcpSessionSettingsResponse
): SessionSettings {
  const options = configOptions(response.configOptions);
  const provider = providerSetting(options);
  const model = settingForCategory(options, 'model');
  const thinking = settingForCategory(options, 'thought_level');
  const mode = parseMode(response.modes);
  return {
    sessionId,
    ...(provider && { provider }),
    ...(model && { model }),
    ...(thinking && { thinking }),
    ...(mode && { mode }),
  };
}

/** Replace config-option state after Goose sends an authoritative config_option_update. */
export function replaceSessionConfigOptions(
  settings: SessionSettings,
  updatedOptions: unknown
): SessionSettings {
  const options = configOptions(updatedOptions);
  const provider = providerSetting(options);
  const model = settingForCategory(options, 'model');
  const thinking = settingForCategory(options, 'thought_level');
  const modeOption = settingForCategory(options, 'mode');

  return {
    sessionId: settings.sessionId,
    ...(provider && { provider }),
    ...(model && { model }),
    ...(thinking && { thinking }),
    ...(settings.mode && modeOption && { mode: settings.mode }),
  };
}

/** Apply an agent-pushed current_mode_update to the known advertised modes. */
export function updateSessionMode(
  settings: SessionSettings,
  currentModeId: string
): SessionSettings {
  return settings.mode ? { ...settings, mode: { ...settings.mode, currentModeId } } : settings;
}

import {
  AppSettings,
  DEFAULT_PROVIDER_ID,
  DEFAULT_PROVIDERS,
  DEFAULT_SETTINGS,
  ProviderConfig,
  ThinkingMode,
} from '../types';
import { t } from './i18n';

const SETTINGS_KEY = 'safedownload_settings_v1';

interface LegacySettingsShape {
  baseUrl?: string;
  model?: string;
  thinkingMode?: ThinkingMode;
  customExtraJson?: string;
  useJsonResponseFormat?: boolean;
  timeoutMs?: number;
}

export async function getSettings(): Promise<AppSettings> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  const raw = result[SETTINGS_KEY] as (Partial<AppSettings> & LegacySettingsShape) | undefined;

  if (!raw) {
    return {
      ...DEFAULT_SETTINGS,
      providers: DEFAULT_PROVIDERS.map((p) => ({ ...p })),
    };
  }

  // 平滑迁移旧版单 Provider 配置
  let providers: ProviderConfig[] = Array.isArray(raw.providers) && raw.providers.length > 0
    ? raw.providers
    : [
        {
          id: DEFAULT_PROVIDER_ID,
          name: raw.baseUrl?.includes('openai.com')
            ? 'OpenAI'
            : raw.baseUrl?.includes('aliyuncs')
              ? t('optPresetQwen')
              : t('optDefaultProviderName'),
          baseUrl: raw.baseUrl || DEFAULT_PROVIDERS[0].baseUrl,
          model: raw.model || DEFAULT_PROVIDERS[0].model,
          thinkingMode: raw.thinkingMode || 'none',
          customExtraJson: raw.customExtraJson || '',
          useJsonResponseFormat:
            typeof raw.useJsonResponseFormat === 'boolean' ? raw.useJsonResponseFormat : true,
          timeoutMs: typeof raw.timeoutMs === 'number' ? raw.timeoutMs : 15000,
        },
      ];

  const activeProviderId =
    raw.activeProviderId && providers.some((p) => p.id === raw.activeProviderId)
      ? raw.activeProviderId
      : providers[0].id;

  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    providers,
    activeProviderId,
  };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next: AppSettings = {
    ...current,
    ...patch,
  };
  if (!next.providers || next.providers.length === 0) {
    next.providers = DEFAULT_PROVIDERS.map((p) => ({ ...p }));
  }
  if (!next.providers.some((p) => p.id === next.activeProviderId)) {
    next.activeProviderId = next.providers[0].id;
  }
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export function getActiveProvider(settings: AppSettings): ProviderConfig {
  return (
    settings.providers.find((p) => p.id === settings.activeProviderId) || settings.providers[0]
  );
}

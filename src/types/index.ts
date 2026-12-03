export type SearchEngine = 'google' | 'bing' | 'baidu' | 'duckduckgo';

/**
 * 极简判定类型：
 * o = 独立官方站点 (Official)
 * r = 官方发布渠道/仓库/应用商店 (Official Repo / Store)
 * s = 疑似山寨/广告/高仿风险 (Suspicious)
 * t = 第三方/下载站/资讯/百科 (Third-party)
 */
export type VerdictCode = 'o' | 'r' | 's' | 't';

export type ThinkingMode =
  | 'none'
  | 'openai_reasoning_none'
  | 'qwen_disable_thinking'
  | 'custom';

export type SecretMode = 'device' | 'passphrase';

export interface OfficialRule {
  keywords: string[];
  domains: string[];
  repos?: string[];
  learnedAt?: number;
}

export interface TaggedOfficialRule extends OfficialRule {
  authoritative: boolean;
}

export interface ProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  thinkingMode: ThinkingMode;
  customExtraJson: string;
  useJsonResponseFormat: boolean;
  timeoutMs: number;
}

export interface CandidateItem {
  id: string;
  rawUrl: string;
  resolvedUrl: string;
  host: string;
  rootDomain: string;
  displayTarget: string;
  title: string;
  isAd: boolean;
  isPunycode: boolean;
  needsRedirectResolve?: boolean;
}

export interface PageExtractPayload {
  engine: SearchEngine;
  query: string;
  pageUrl: string;
  items: CandidateItem[];
}

export interface VerdictResultMap {
  [itemId: string]: {
    verdict: VerdictCode;
    source: 'local' | 'llm' | 'cache';
    domain: string;
    isAd: boolean;
  };
}

export interface LlmCompactResponse {
  o?: string[];
  r?: string[];
  s?: string[];
}

export interface RemoteRulesCache {
  lang: string;
  sourceUrl: string;
  updatedAt: number;
  rules: OfficialRule[];
}

export interface AppSettings {
  providers: ProviderConfig[];
  activeProviderId: string;
  enableProviderFallback: boolean;
  enableFloatingBall: boolean;
  fabTopPercent: number;
  showThirdPartyBadge: boolean;
  showDomainOnBadge: boolean;
  skipLlmWhenLocalFoundOfficial: boolean;
}

export const DEFAULT_PROVIDER_ID = 'default-deepseek';

export const DEFAULT_PROVIDERS: ProviderConfig[] = [
  {
    id: DEFAULT_PROVIDER_ID,
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    thinkingMode: 'none',
    customExtraJson: '',
    useJsonResponseFormat: true,
    timeoutMs: 15000,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  providers: DEFAULT_PROVIDERS,
  activeProviderId: DEFAULT_PROVIDER_ID,
  enableProviderFallback: true,
  enableFloatingBall: false,
  fabTopPercent: 42,
  showThirdPartyBadge: true,
  showDomainOnBadge: true,
  skipLlmWhenLocalFoundOfficial: true,
};

export interface EncryptedSecretEntry {
  salt: string;
  iv: string;
  ciphertext: string;
  maskedKey: string;
  updatedAt: number;
}

export interface EncryptedVaultV2 {
  version: 2;
  mode: SecretMode;
  entries: Record<string, EncryptedSecretEntry>;
}

export interface VaultStatus {
  mode: SecretMode;
  isUnlocked: boolean;
  maskedKeys: Record<string, string>;
  hasAnyKey: boolean;
}

export const SEARCH_ENGINE_ORIGINS = [
  'https://www.baidu.com/*',
  'https://www.bing.com/*',
  'https://cn.bing.com/*',
  'https://www.google.com/*',
  'https://www.google.com.hk/*',
  'https://www.google.com.tw/*',
  'https://www.google.co.jp/*',
  'https://www.google.co.uk/*',
  'https://www.google.de/*',
  'https://www.google.com.sg/*',
  'https://www.google.ca/*',
  'https://www.google.com.au/*',
  'https://duckduckgo.com/*',
] as const;

export const SEARCH_ENGINE_MATCHES = [
  'https://www.baidu.com/s*',
  'https://www.bing.com/search*',
  'https://cn.bing.com/search*',
  'https://www.google.com/search*',
  'https://www.google.com.hk/search*',
  'https://www.google.com.tw/search*',
  'https://www.google.co.jp/search*',
  'https://www.google.co.uk/search*',
  'https://www.google.de/search*',
  'https://www.google.com.sg/search*',
  'https://www.google.ca/search*',
  'https://www.google.com.au/search*',
  'https://duckduckgo.com/*',
] as const;

export type RuntimeMessage =
  | { type: 'FAB_TRIGGER_ANALYZE' }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'UNLOCK_AND_RETRY'; passphrase: string }
  | { type: 'SYNC_FAB_REGISTRATION'; enabled: boolean }
  | { type: 'SAVE_FAB_POSITION'; topPercent: number }
  | { type: 'GET_FAB_STATE' }
  | { type: 'CONTRIBUTE_SOFTWARE'; software: string };

export type AnalyzerCommand =
  | { type: 'SD_PING' }
  | { type: 'SD_EXTRACT_PAGE' }
  | {
      type: 'SD_RENDER_STATUS';
      status: 'loading' | 'done' | 'error' | 'need_config' | 'need_unlock' | 'unsupported';
      message: string;
      officialCount?: number;
      suspiciousCount?: number;
      contributeSoftware?: string;
      contributeAlreadyReported?: boolean;
    }
  | {
      type: 'SD_RENDER_VERDICTS';
      verdicts: VerdictResultMap;
      stage: 'local' | 'final';
      settings: Pick<AppSettings, 'showThirdPartyBadge' | 'showDomainOnBadge'>;
    }
  | { type: 'SD_CLEAR_ALL' }
  | { type: 'SD_CHECK_HAS_BADGES' };

import builtInOfficialRaw from '../rules/official-sites.json';
import { OfficialRule, RemoteRulesCache, TaggedOfficialRule } from '../types';
import { getNormalizedLang, t } from './i18n';
import { isThirdPartyHost } from './local-rules';

const REMOTE_RULES_STORAGE_KEY = 'safedownload_remote_rules_v1';
const LEARNED_RULES_STORAGE_KEY = 'safedownload_learned_rules_v1';
const MAX_LEARNED_RULES = 500;
const LEARNED_RULE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 本机学习缓存 30 天自动过期，防长期投毒

const BUILTIN_RULES = builtInOfficialRaw as OfficialRule[];

/**
 * 禁止本机 AI 自学习缓存内化的免费托管/建站/搜索引擎域名后缀（任何人都可免费建钓鱼站）
 */
const UNTRUSTED_FREE_HOSTING_SET = new Set([
  'baidu.com',
  'bing.com',
  'google.com',
  'duckduckgo.com',
  'sites.google.com',
  'blogspot.com',
  'wordpress.com',
  'wixsite.com',
  'weebly.com',
  'github.io',
  'gitlab.io',
  'gitee.io',
  'pages.dev',
  'vercel.app',
  'netlify.app',
  'web.app',
  'firebaseapp.com',
  'herokuapp.com',
  'onrender.com',
  'workers.dev',
  'myshopify.com',
  'notion.site',
  'tumblr.com',
  'medium.com',
]);

function isUntrustedHostingDomain(domain: string): boolean {
  const h = domain.trim().toLowerCase();
  if (!h) return true;
  if (UNTRUSTED_FREE_HOSTING_SET.has(h)) return true;
  let dotIdx = h.indexOf('.');
  while (dotIdx !== -1) {
    if (UNTRUSTED_FREE_HOSTING_SET.has(h.slice(dotIdx + 1))) {
      return true;
    }
    dotIdx = h.indexOf('.', dotIdx + 1);
  }
  return false;
}

function sanitizeOfficialRules(raw: unknown, checkTtl = false): OfficialRule[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { rules?: unknown }).rules)
      ? (raw as { rules: unknown[] }).rules
      : null;

  if (!list) {
    throw new Error(t('errRemoteRulesInvalid'));
  }

  const now = Date.now();
  const valid: OfficialRule[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!Array.isArray(obj.keywords)) continue;

    const learnedAt =
      typeof obj.learnedAt === 'number' && Number.isFinite(obj.learnedAt)
        ? obj.learnedAt
        : undefined;
    if (checkTtl && learnedAt && now - learnedAt > LEARNED_RULE_TTL_MS) {
      continue;
    }

    const keywords = obj.keywords
      .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      .map((k) => k.trim());

    const rawDomains = Array.isArray(obj.domains) ? obj.domains : [];
    const rawRepos = Array.isArray(obj.repos) ? obj.repos : [];

    const domains: string[] = [];
    const repos: string[] = rawRepos
      .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      .map((r) => r.trim().toLowerCase());

    for (const d of rawDomains) {
      if (typeof d !== 'string') continue;
      const trimmed = d.trim().toLowerCase();
      if (!trimmed) continue;
      if (trimmed.includes('/')) {
        if (!repos.includes(trimmed)) repos.push(trimmed);
      } else if (!domains.includes(trimmed)) {
        domains.push(trimmed);
      }
    }

    if (keywords.length > 0 && (domains.length > 0 || repos.length > 0)) {
      valid.push({
        keywords,
        domains,
        ...(repos.length > 0 ? { repos } : {}),
        ...(learnedAt ? { learnedAt } : {}),
      });
    }
  }
  return valid;
}

export function resolveRemoteRulesUrl(template: string, lang: string): string {
  const trimmed = template.trim();
  if (!trimmed) return '';
  if (trimmed.includes('{lang}')) {
    return trimmed.replace(/\{lang\}/g, encodeURIComponent(lang));
  }
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}lang=${encodeURIComponent(lang)}`;
}

export async function getRemoteRulesCache(): Promise<RemoteRulesCache | null> {
  const res = await chrome.storage.local.get(REMOTE_RULES_STORAGE_KEY);
  const cache = res[REMOTE_RULES_STORAGE_KEY] as RemoteRulesCache | undefined;
  if (!cache || !Array.isArray(cache.rules)) return null;
  return cache;
}

export async function getLearnedRules(): Promise<OfficialRule[]> {
  try {
    const res = await chrome.storage.local.get(LEARNED_RULES_STORAGE_KEY);
    const raw = res[LEARNED_RULES_STORAGE_KEY];
    if (!Array.isArray(raw)) return [];
    return sanitizeOfficialRules(raw, true);
  } catch {
    return [];
  }
}

/**
 * 单次批量读取云端缓存 + 本机 AI 学习缓存，并打上 authoritative 来源标记：
 * 优先级：云端权威 (true) > 内置白名单 (true) > 本机学习缓存 (false)
 */
export async function loadRulesBundle(): Promise<TaggedOfficialRule[]> {
  const res = await chrome.storage.local.get([
    REMOTE_RULES_STORAGE_KEY,
    LEARNED_RULES_STORAGE_KEY,
  ]);
  const remote = res[REMOTE_RULES_STORAGE_KEY] as RemoteRulesCache | undefined;
  const remoteRules = remote && Array.isArray(remote.rules) ? remote.rules : [];

  let learnedRules: OfficialRule[] = [];
  const rawLearned = res[LEARNED_RULES_STORAGE_KEY];
  if (Array.isArray(rawLearned)) {
    try {
      learnedRules = sanitizeOfficialRules(rawLearned, true);
    } catch {
      learnedRules = [];
    }
  }

  const tagged: TaggedOfficialRule[] = [];
  for (const r of remoteRules) {
    tagged.push({ ...r, authoritative: true });
  }
  for (const r of BUILTIN_RULES) {
    tagged.push({ ...r, authoritative: true });
  }
  for (const r of learnedRules) {
    tagged.push({ ...r, authoritative: false });
  }
  return tagged;
}

/**
 * 将 AI 识别出的官方结果内化为本机持久化 JSON 规则，下次 0ms 本地命中（30 天自动过期 + 免费建站域黑名单防投毒）
 */
export async function saveLearnedOfficialRule(
  keyword: string,
  domains: string[],
  repos: string[],
): Promise<boolean> {
  const kw = keyword.trim().toLowerCase();
  if (kw.length < 2 || kw.length > 28) {
    return false;
  }

  const cleanDomains: string[] = [];
  for (const rawD of domains) {
    const d = rawD.trim().toLowerCase();
    if (
      !d ||
      d.includes('/') ||
      d.includes('xn--') ||
      isThirdPartyHost(d) ||
      isUntrustedHostingDomain(d)
    ) {
      continue;
    }
    if (!cleanDomains.includes(d)) {
      cleanDomains.push(d);
    }
    if (cleanDomains.length >= 3) break;
  }

  const cleanRepos: string[] = [];
  for (const rawR of repos) {
    const r = rawR.trim().toLowerCase().replace(/\/+$/, '');
    if (!r || !r.includes('/') || r.includes('xn--')) continue;
    if (!cleanRepos.includes(r)) {
      cleanRepos.push(r);
    }
    if (cleanRepos.length >= 3) break;
  }

  if (cleanDomains.length === 0 && cleanRepos.length === 0) {
    return false;
  }

  const now = Date.now();
  const learned = await getLearnedRules();
  const existingIdx = learned.findIndex((rule) =>
    rule.keywords.some((k) => k.toLowerCase() === kw),
  );

  let nextRule: OfficialRule;
  if (existingIdx !== -1) {
    const prev = learned[existingIdx];
    const prevDomains = prev.domains.filter((d) => !d.includes('/'));
    const mergedDomains = Array.from(new Set([...prevDomains, ...cleanDomains])).slice(0, 3);
    const mergedRepos = Array.from(new Set([...(prev.repos || []), ...cleanRepos])).slice(0, 3);
    nextRule = {
      keywords: Array.from(new Set([...prev.keywords, kw])),
      domains: mergedDomains,
      ...(mergedRepos.length > 0 ? { repos: mergedRepos } : {}),
      learnedAt: now,
    };
    learned.splice(existingIdx, 1);
  } else {
    nextRule = {
      keywords: [kw],
      domains: cleanDomains,
      ...(cleanRepos.length > 0 ? { repos: cleanRepos } : {}),
      learnedAt: now,
    };
  }

  learned.push(nextRule);
  const trimmed =
    learned.length > MAX_LEARNED_RULES
      ? learned.slice(learned.length - MAX_LEARNED_RULES)
      : learned;

  await chrome.storage.local.set({ [LEARNED_RULES_STORAGE_KEY]: trimmed });
  return true;
}

export async function clearLearnedRules(): Promise<void> {
  await chrome.storage.local.remove(LEARNED_RULES_STORAGE_KEY);
}

export async function getRulesSummary(): Promise<{
  lang: string;
  builtinCount: number;
  remoteCount: number;
  learnedCount: number;
  remoteLang: string | null;
  remoteUpdatedAt: number | null;
}> {
  const lang = getNormalizedLang();
  const res = await chrome.storage.local.get([
    REMOTE_RULES_STORAGE_KEY,
    LEARNED_RULES_STORAGE_KEY,
  ]);
  const remote = res[REMOTE_RULES_STORAGE_KEY] as RemoteRulesCache | undefined;
  const validRemote = remote && Array.isArray(remote.rules) ? remote : null;

  let learnedCount = 0;
  const rawLearned = res[LEARNED_RULES_STORAGE_KEY];
  if (Array.isArray(rawLearned)) {
    try {
      learnedCount = sanitizeOfficialRules(rawLearned, true).length;
    } catch {
      learnedCount = 0;
    }
  }

  return {
    lang,
    builtinCount: BUILTIN_RULES.length,
    remoteCount: validRemote?.rules.length || 0,
    learnedCount,
    remoteLang: validRemote?.lang || null,
    remoteUpdatedAt: validRemote?.updatedAt || null,
  };
}

/**
 * 按当前浏览器语言拉取远程官网白名单缓存表；若对应语言表 404 且含 {lang}，自动尝试回退 en
 */
export async function refreshRemoteRules(urlTemplate: string): Promise<RemoteRulesCache> {
  const lang = getNormalizedLang();
  const primaryUrl = resolveRemoteRulesUrl(urlTemplate, lang);
  if (!primaryUrl) {
    throw new Error(t('errRemoteRulesNotConfigured'));
  }

  const fetchJson = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!resp.ok) {
        return { ok: false as const, status: resp.status };
      }
      const data = await resp.json();
      return { ok: true as const, data };
    } finally {
      clearTimeout(timer);
    }
  };

  let targetUrl = primaryUrl;
  let targetLang = lang;
  let result = await fetchJson(primaryUrl);

  if (!result.ok && result.status === 404 && lang !== 'en' && urlTemplate.includes('{lang}')) {
    targetLang = 'en';
    targetUrl = resolveRemoteRulesUrl(urlTemplate, 'en');
    result = await fetchJson(targetUrl);
  }

  if (!result.ok) {
    throw new Error(t('errRemoteRulesHttp', [String(result.status)]));
  }

  const rules = sanitizeOfficialRules(result.data, false);
  const cache: RemoteRulesCache = {
    lang: targetLang,
    sourceUrl: targetUrl,
    updatedAt: Date.now(),
    rules,
  };

  await chrome.storage.local.set({ [REMOTE_RULES_STORAGE_KEY]: cache });
  return cache;
}

export async function clearRemoteRulesCache(): Promise<void> {
  await chrome.storage.local.remove(REMOTE_RULES_STORAGE_KEY);
}

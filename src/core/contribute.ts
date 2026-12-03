import { CLOUD_CONFIG } from '../config/cloud';
import { getNormalizedLang } from './i18n';

const REPORTED_CACHE_KEY = 'safedownload_reported_software_v1';
const POST_QUOTA_KEY = 'safedownload_post_quota_v1';
const MAX_REPORTED_HISTORY = 300;
const CLIENT_DAILY_POST_LIMIT = 5;
const CLIENT_POST_COOLDOWN_MS = 10_000;

interface ClientPostQuota {
  day: string;
  count: number;
  lastAt: number;
}

/**
 * 传输前清理不可见控制字符（HTML 实体转义统一由服务端入库前单次执行，避免双重转义与长度膨胀）
 */
export function sanitizeTextForTransport(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

async function checkClientPostQuota(): Promise<'ok' | 'cooldown' | 'rate_limited'> {
  try {
    const stored = await chrome.storage.local.get(POST_QUOTA_KEY);
    const quota = stored[POST_QUOTA_KEY] as ClientPostQuota | undefined;
    if (!quota) return 'ok';

    const now = Date.now();
    if (now - quota.lastAt < CLIENT_POST_COOLDOWN_MS) {
      return 'cooldown';
    }
    if (quota.day === getTodayUtc() && quota.count >= CLIENT_DAILY_POST_LIMIT) {
      return 'rate_limited';
    }
    return 'ok';
  } catch {
    return 'ok';
  }
}

async function recordClientPostUsage(): Promise<void> {
  try {
    const today = getTodayUtc();
    const now = Date.now();
    const stored = await chrome.storage.local.get(POST_QUOTA_KEY);
    const prev = stored[POST_QUOTA_KEY] as ClientPostQuota | undefined;
    const count = prev && prev.day === today ? prev.count + 1 : 1;
    await chrome.storage.local.set({
      [POST_QUOTA_KEY]: { day: today, count, lastAt: now } satisfies ClientPostQuota,
    });
  } catch {
    // 忽略存储写入异常
  }
}

const MAX_SOFTWARE_NAME_CHARS = 20;
const MAX_SOFTWARE_NAME_BYTES = 60;
const MAX_SOFTWARE_NAME_WORDS = 3;
const SOFTWARE_NAME_WHITELIST_RE = /^[\p{L}\p{N} .+#_-]+$/u;
const DOMAIN_LIKE_RE =
  /(?:^|\b)www\.|\.(?:com|cn|org|top|xyz|vip|cc|me|tk|icu|site|online|shop|club|fun|info|biz|ru|uk)(?:\b|$)/i;

/**
 * 从搜索词中清洗出干净的短软件名：
 * - 去除常见中/繁/英/日/韩下载与官网修饰词
 * - 严格限制 2~20 字符、UTF-8 <= 60 字节、最多 3 词与正向字符白名单
 * - 拒绝网址后缀、连续 6 位及以上数字（防 QQ/群号/手机号导流）、邮箱、身份证号与特殊注入符号
 */
export function extractCleanSoftwareName(rawQuery: string): string | null {
  let q = rawQuery
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!q || q.length < 2 || q.length > 48) return null;

  if (
    /@/.test(q) ||
    /https?:\/\//i.test(q) ||
    /(^|\D)1[3-9]\d{9}($|\D)/.test(q) ||
    /(^|\D)\d{17}[\dxX]($|\D)/.test(q) ||
    /[?&=<>'"`\\;/]/.test(q)
  ) {
    return null;
  }

  const cjkNoiseRegex =
    /(官方正版|官方下载|官网下载|免费下载|最新版|电脑版|客户端|安装包|绿色版|破解版|官网|官方|下载|官方下載|官網下載|免費下載|電腦版|用戶端|安裝包|綠色版|官網|下載|公式|ダウンロード|공식|다운로드)/g;
  const enNoiseRegex =
    /\b(download|official\s*site|official\s*website|official|free|installer|setup|windows|mac|macos|linux|win10|win11|64bit|x64)\b/gi;
  q = q
    .replace(cjkNoiseRegex, ' ')
    .replace(enNoiseRegex, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!q || q.length < 2 || q.length > MAX_SOFTWARE_NAME_CHARS) return null;
  if (new TextEncoder().encode(q).byteLength > MAX_SOFTWARE_NAME_BYTES) return null;
  if (q.split(' ').length > MAX_SOFTWARE_NAME_WORDS) return null;
  if (!SOFTWARE_NAME_WHITELIST_RE.test(q)) return null;
  if (/^\d+$/.test(q) || /\d{6,}/.test(q) || DOMAIN_LIKE_RE.test(q)) return null;

  return q.toLowerCase();
}

function getReportedKey(software: string): string {
  return `${getNormalizedLang()}:${software.trim().toLowerCase()}`;
}

export async function isSoftwareAlreadyReported(software: string): Promise<boolean> {
  const dedupKey = getReportedKey(software);
  try {
    const stored = await chrome.storage.local.get(REPORTED_CACHE_KEY);
    const history = (stored[REPORTED_CACHE_KEY] as string[] | undefined) || [];
    return history.includes(dedupKey);
  } catch {
    return false;
  }
}

export type SubmitReason =
  | 'unconfigured'
  | 'invalid'
  | 'already'
  | 'rate_limited'
  | 'cooldown'
  | 'failed';

/**
 * 用户显式点击“上传软件名请求收录”后触发：
 * 仅上报转义后的 { software, lang }，绝不上报任何 URL/域名；自带本地 10s 冷却 + 每日 5 次限流。
 */
export async function submitSoftwareName(
  rawSoftware: string,
): Promise<{ ok: boolean; reason?: SubmitReason }> {
  const endpoint = CLOUD_CONFIG.contributeEndpoint.trim();
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
    return { ok: false, reason: 'unconfigured' };
  }

  const software = extractCleanSoftwareName(rawSoftware);
  if (!software) {
    return { ok: false, reason: 'invalid' };
  }

  const lang = getNormalizedLang();
  const dedupKey = `${lang}:${software}`;

  try {
    const stored = await chrome.storage.local.get(REPORTED_CACHE_KEY);
    const history = (stored[REPORTED_CACHE_KEY] as string[] | undefined) || [];
    if (history.includes(dedupKey)) {
      return { ok: true, reason: 'already' };
    }

    const quotaState = await checkClientPostQuota();
    if (quotaState !== 'ok') {
      return { ok: false, reason: quotaState };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SafeDownload-Client': '1',
        },
        body: JSON.stringify({
          software: sanitizeTextForTransport(software),
          lang,
        }),
        signal: controller.signal,
      });

      if (resp.status === 429) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          reason: body.error === 'cooldown' ? 'cooldown' : 'rate_limited',
        };
      }

      if (!resp.ok) {
        return { ok: false, reason: 'failed' };
      }

      await recordClientPostUsage();
      const nextHistory = [...history.slice(-(MAX_REPORTED_HISTORY - 1)), dedupKey];
      await chrome.storage.local.set({ [REPORTED_CACHE_KEY]: nextHistory });
      return { ok: true };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/**
 * 提交纯文字反馈（传输前 HTML 转义防 XSS + 本地 10s 冷却 + 每日 5 次限流）
 */
export async function submitUserFeedback(
  content: string,
): Promise<{ ok: boolean; reason?: Exclude<SubmitReason, 'already'> }> {
  const trimmed = content.trim();
  if (trimmed.length < 4 || trimmed.length > 400) {
    return { ok: false, reason: 'invalid' };
  }

  const endpoint = CLOUD_CONFIG.feedbackEndpoint.trim();
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
    return { ok: false, reason: 'unconfigured' };
  }

  const quotaState = await checkClientPostQuota();
  if (quotaState !== 'ok') {
    return { ok: false, reason: quotaState };
  }

  const lang = getNormalizedLang();
  let version = '0.1.0';
  try {
    version = chrome?.runtime?.getManifest?.().version || version;
  } catch {
    // 忽略非扩展上下文
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SafeDownload-Client': '1',
        },
        body: JSON.stringify({
          message: sanitizeTextForTransport(trimmed),
          lang,
          version,
        }),
        signal: controller.signal,
      });

      if (resp.status === 429) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          reason: body.error === 'cooldown' ? 'cooldown' : 'rate_limited',
        };
      }

      if (!resp.ok) {
        return { ok: false, reason: 'failed' };
      }

      await recordClientPostUsage();
      return { ok: true };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

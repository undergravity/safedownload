import { detectSearchEngine } from '../src/adapters/detect';
import {
  buildQueryCacheKey,
  getCachedLlmResult,
  setCachedLlmResult,
} from '../src/core/cache';
import {
  extractCleanSoftwareName,
  isSoftwareAlreadyReported,
  submitSoftwareName,
} from '../src/core/contribute';
import {
  getDecryptedProviderKey,
  getVaultStatus,
  unlockVaultWithPassphrase,
} from '../src/core/crypto';
import { parseDomainInfo } from '../src/core/domain';
import { t } from '../src/core/i18n';
import { analyzeCandidatesWithLlm } from '../src/core/llm';
import { runLocalRules } from '../src/core/local-rules';
import {
  loadRulesBundle,
  saveLearnedOfficialRule,
} from '../src/core/rules-store';
import { getActiveProvider, getSettings, saveSettings } from '../src/core/storage';
import {
  AnalyzerCommand,
  AppSettings,
  CandidateItem,
  LlmCompactResponse,
  PageExtractPayload,
  ProviderConfig,
  RuntimeMessage,
  SEARCH_ENGINE_MATCHES,
  VerdictResultMap,
} from '../src/types';

const FAB_SCRIPT_ID = 'safedownload-search-fab';
const inFlightTabs = new Set<number>();

// 主密码解锁退避冷却（防暴力尝试）
let unlockFailCount = 0;
let unlockCooldownUntil = 0;

/**
 * 顶级厂商自有根域名保护表（严格不含可自由注册子域的托管平台）：
 * 非广告、非 Punycode 时，禁止 LLM 因知识截止而将其子域名误判为 "s"（疑似山寨）
 */
const TRUSTED_VENDOR_ROOT_DOMAINS = new Set([
  'google.com',
  'google.cn',
  'microsoft.com',
  'apple.com',
  'adobe.com',
  'nvidia.com',
  'nvidia.cn',
  'intel.com',
  'intel.cn',
  'amd.com',
  'jetbrains.com',
  'mozilla.org',
  'oracle.com',
  'ibm.com',
  'cloudflare.com',
  'openai.com',
  'anthropic.com',
  'claude.ai',
  'chatgpt.com',
  'deepseek.com',
  'tencent.com',
  'qq.com',
  'baidu.com',
  'huawei.com',
  'aliyun.com',
  '163.com',
  'wps.cn',
  'wps.com',
  'dingtalk.com',
  'feishu.cn',
  'larksuite.com',
  'bytedance.com',
  'autodesk.com',
  'vmware.com',
  'broadcom.com',
]);

function isExtensionPageSender(sender: chrome.runtime.MessageSender): boolean {
  const extOrigin = chrome.runtime.getURL('');
  return Boolean(sender.url && sender.url.startsWith(extOrigin));
}

function isSearchTabSender(sender: chrome.runtime.MessageSender): boolean {
  return Boolean(sender.tab?.id && sender.tab.url && detectSearchEngine(sender.tab.url));
}

async function syncFabRegistration(enabled: boolean): Promise<void> {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [FAB_SCRIPT_ID],
    });
    const isRegistered = existing.length > 0;

    if (enabled && !isRegistered) {
      await chrome.scripting.registerContentScripts([
        {
          id: FAB_SCRIPT_ID,
          js: ['fab.js'],
          matches: [...SEARCH_ENGINE_MATCHES],
          runAt: 'document_idle',
          persistAcrossSessions: true,
        },
      ]);
    } else if (!enabled && isRegistered) {
      await chrome.scripting.unregisterContentScripts({
        ids: [FAB_SCRIPT_ID],
      });
    }
  } catch (err) {
    console.warn('[SafeDownload] syncFabRegistration skipped:', err);
  }
}

async function setBadge(tabId: number, text: string, color: string): Promise<void> {
  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (text) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color });
    }
  } catch {
    // 忽略已关闭标签页错误
  }
}

async function sendToTab<T = unknown>(tabId: number, command: AnalyzerCommand): Promise<T | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, command)) as T;
  } catch {
    return null;
  }
}

/**
 * 先轻量 Ping 检测标签页是否已存在当前版本的 analyzer 实例，避免同一页面重复注入解析 330kB 脚本
 */
async function ensureAnalyzerInjected(tabId: number): Promise<boolean> {
  const pong = await sendToTab<{ ok?: boolean }>(tabId, { type: 'SD_PING' });
  if (pong?.ok) {
    return true;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['analyzer.js'],
    });
    return true;
  } catch (err) {
    console.warn('[SafeDownload] executeScript failed:', err);
    return false;
  }
}

function isAllowedRedirectSource(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'www.baidu.com' || h.endsWith('.baidu.com') || h === 'www.bing.com' || h === 'cn.bing.com';
  } catch {
    return false;
  }
}

async function resolveRedirectCandidates(items: CandidateItem[]): Promise<CandidateItem[]> {
  const toResolve = items.filter(
    (item) => item.needsRedirectResolve && isAllowedRedirectSource(item.rawUrl),
  );
  if (toResolve.length === 0) return items;

  const resolvedMap = new Map<string, CandidateItem>();
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < toResolve.length) {
      const current = toResolve[cursor++];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1600);
      try {
        const res = await fetch(current.rawUrl, {
          method: 'HEAD',
          redirect: 'follow',
          credentials: 'omit',
          signal: controller.signal,
        });
        const finalInfo = parseDomainInfo(res.url);
        if (
          finalInfo &&
          !finalInfo.host.endsWith('baidu.com') &&
          !finalInfo.host.endsWith('bing.com')
        ) {
          resolvedMap.set(current.id, {
            ...current,
            resolvedUrl: finalInfo.normalizedUrl,
            host: finalInfo.host,
            rootDomain: finalInfo.rootDomain,
            displayTarget: finalInfo.displayTarget,
            isPunycode: finalInfo.isPunycode,
            needsRedirectResolve: false,
          });
        }
      } catch {
        // 无权限或超时时保持原值
      } finally {
        clearTimeout(timer);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, toResolve.length) }, worker));
  return items.map((item) => resolvedMap.get(item.id) || item);
}

function mergeFinalVerdicts(
  items: CandidateItem[],
  localVerdicts: VerdictResultMap,
  llmCompact: LlmCompactResponse,
  source: 'llm' | 'cache',
): VerdictResultMap {
  const merged: VerdictResultMap = { ...localVerdicts };
  const itemById = new Map(items.map((it) => [it.id, it]));

  const applyList = (ids: string[] | undefined, code: 'o' | 'r' | 's') => {
    if (!ids) return;
    for (const id of ids) {
      const item = itemById.get(id);
      if (!item) continue;
      if ((item.isAd || item.isPunycode) && (code === 'o' || code === 'r')) {
        continue;
      }
      // 顶级厂商自有根域名下的非广告、非 Punycode 子域，禁止被 LLM 误判为山寨
      if (
        code === 's' &&
        !item.isAd &&
        !item.isPunycode &&
        TRUSTED_VENDOR_ROOT_DOMAINS.has(item.rootDomain.toLowerCase())
      ) {
        continue;
      }
      merged[id] = {
        verdict: code,
        source,
        domain: code === 'r' ? item.displayTarget : item.rootDomain || item.host,
        isAd: item.isAd,
      };
    }
  };

  applyList(llmCompact.s, 's');
  applyList(llmCompact.r, 'r');
  applyList(llmCompact.o, 'o');

  for (const item of items) {
    if (!merged[item.id]) {
      merged[item.id] = {
        verdict: 't',
        source,
        domain: item.rootDomain || item.host,
        isAd: item.isAd,
      };
    }
  }

  return merged;
}

function countSummary(verdicts: VerdictResultMap): { official: number; suspicious: number } {
  let official = 0;
  let suspicious = 0;
  for (const v of Object.values(verdicts)) {
    if (v.verdict === 'o' || v.verdict === 'r') official++;
    else if (v.verdict === 's') suspicious++;
  }
  return { official, suspicious };
}

async function getContributableSoftwareInfo(query: string): Promise<{
  contributeSoftware?: string;
  contributeAlreadyReported?: boolean;
}> {
  const name = extractCleanSoftwareName(query);
  if (!name) return {};
  const reported = await isSoftwareAlreadyReported(name);
  return {
    contributeSoftware: name,
    contributeAlreadyReported: reported,
  };
}

/**
 * 按需筛选配置了 Key 的 Provider 顺序（0 PBKDF2 算力预检，真正请求某 Provider 前再惰性解密其 Key）
 */
async function getOrderedCandidateProviders(settings: AppSettings): Promise<{
  status: 'ok' | 'missing' | 'locked';
  providers: ProviderConfig[];
}> {
  const vaultStatus = await getVaultStatus();
  const active = getActiveProvider(settings);
  const ordered = settings.enableProviderFallback
    ? [active, ...settings.providers.filter((p) => p.id !== active.id)]
    : [active];

  const withKey = ordered.filter((p) => Boolean(vaultStatus.maskedKeys[p.id]));
  if (withKey.length === 0) {
    return { status: 'missing', providers: [] };
  }
  if (vaultStatus.mode === 'passphrase' && !vaultStatus.isUnlocked) {
    return { status: 'locked', providers: [] };
  }
  return { status: 'ok', providers: withKey };
}

async function runAnalysisOnTab(tabId: number, tabUrl?: string): Promise<void> {
  if (inFlightTabs.has(tabId)) {
    return;
  }

  if (!tabUrl || !detectSearchEngine(tabUrl)) {
    if (tabUrl && /^https?:\/\//i.test(tabUrl)) {
      const injected = await ensureAnalyzerInjected(tabId);
      if (injected) {
        await sendToTab(tabId, {
          type: 'SD_RENDER_STATUS',
          status: 'unsupported',
          message: t('toastUnsupported'),
        });
      }
    }
    return;
  }

  inFlightTabs.add(tabId);
  await setBadge(tabId, '...', '#0284c7');

  let currentQuery = '';
  let inAuthoritative = false;

  try {
    const injected = await ensureAnalyzerInjected(tabId);
    if (!injected) {
      await setBadge(tabId, '!', '#ef4444');
      return;
    }

    await sendToTab(tabId, {
      type: 'SD_RENDER_STATUS',
      status: 'loading',
      message: t('toastLoading'),
    });

    const extractRes = await sendToTab<{ ok: boolean; payload?: PageExtractPayload }>(tabId, {
      type: 'SD_EXTRACT_PAGE',
    });

    currentQuery = extractRes?.payload?.query || '';

    if (!extractRes?.ok || !extractRes.payload || extractRes.payload.items.length === 0) {
      const contributeInfo = currentQuery
        ? await getContributableSoftwareInfo(currentQuery)
        : {};
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'error',
        message: t('toastNoItems'),
        ...contributeInfo,
      });
      await setBadge(tabId, '', '#10b981');
      return;
    }

    // 单次批量读取配置与全量规则包（权威规则 + 本机学习缓存一次读齐）
    const [settings, rulesBundle] = await Promise.all([
      getSettings(),
      loadRulesBundle(),
    ]);
    const displaySettings = {
      showThirdPartyBadge: settings.showThirdPartyBadge,
      showDomainOnBadge: settings.showDomainOnBadge,
    };

    const resolvedItems = await resolveRedirectCandidates(extractRes.payload.items);
    const query = extractRes.payload.query;
    currentQuery = query;

    // 1. L0 本地 + 云端 + 本机 AI 学习缓存单遍毫秒级预判
    const localRes = runLocalRules(query, resolvedItems, rulesBundle);
    // 已收录在内置/云端权威白名单的软件不显示收录按钮；AI 首次识别或本机学习缓存命中的未收录软件才显示
    inAuthoritative =
      localRes.hasAuthoritativeOfficial || localRes.hasAuthoritativeKeywordMatch;

    // 默认开启：本地/缓存白名单已命中真官网时直接跳过 AI（仅渲染一次 final，不重复拆建 DOM）
    if (localRes.hasOfficial && settings.skipLlmWhenLocalFoundOfficial) {
      if (Object.keys(localRes.verdicts).length > 0) {
        await sendToTab(tabId, {
          type: 'SD_RENDER_VERDICTS',
          verdicts: localRes.verdicts,
          stage: 'final',
          settings: displaySettings,
        });
      }
      const stats = countSummary(localRes.verdicts);
      const contributeInfo = !inAuthoritative
        ? await getContributableSoftwareInfo(query)
        : {};
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'done',
        message: t('toastDoneLocal', [String(stats.official), String(stats.suspicious)]),
        officialCount: stats.official,
        suspiciousCount: stats.suspicious,
        ...contributeInfo,
      });
      await setBadge(tabId, '✓', '#10b981');
      return;
    }

    // 未跳过 AI 时，先渲染本地确定项实现 0ms 渐进展示
    const renderedLocalVerdicts = Object.keys(localRes.verdicts).length > 0;
    if (renderedLocalVerdicts) {
      await sendToTab(tabId, {
        type: 'SD_RENDER_VERDICTS',
        verdicts: localRes.verdicts,
        stage: 'local',
        settings: displaySettings,
      });
    }

    // 2. 会话短缓存检查（O(1) LRU）
    const cacheKey = buildQueryCacheKey(
      query,
      resolvedItems.map((it) => ({
        id: it.id,
        displayTarget: it.displayTarget,
        isAd: it.isAd,
      })),
    );
    const cached = getCachedLlmResult(cacheKey);
    if (cached) {
      const finalVerdicts = mergeFinalVerdicts(resolvedItems, localRes.verdicts, cached, 'cache');
      await sendToTab(tabId, {
        type: 'SD_RENDER_VERDICTS',
        verdicts: finalVerdicts,
        stage: 'final',
        settings: displaySettings,
      });
      const stats = countSummary(finalVerdicts);
      const contributeInfo = !inAuthoritative
        ? await getContributableSoftwareInfo(query)
        : {};
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'done',
        message: t('toastDoneCache', [String(stats.official), String(stats.suspicious)]),
        officialCount: stats.official,
        suspiciousCount: stats.suspicious,
        ...contributeInfo,
      });
      await setBadge(tabId, '✓', '#10b981');
      return;
    }

    // 3. 轻量检查可用 Provider 列表（0 PBKDF2 预检）
    const candidateProviders = await getOrderedCandidateProviders(settings);
    if (candidateProviders.status === 'missing') {
      if (localRes.hasOfficial) {
        const stats = countSummary(localRes.verdicts);
        const contributeInfo = !inAuthoritative
          ? await getContributableSoftwareInfo(query)
          : {};
        await sendToTab(tabId, {
          type: 'SD_RENDER_STATUS',
          status: 'done',
          message: t('toastDoneLocalNoKey', [String(stats.official), String(stats.suspicious)]),
          officialCount: stats.official,
          suspiciousCount: stats.suspicious,
          ...contributeInfo,
        });
        await setBadge(tabId, '✓', '#10b981');
        return;
      }

      const contributeInfo = await getContributableSoftwareInfo(query);
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'need_config',
        message: t('toastNeedConfig'),
        ...contributeInfo,
      });
      await setBadge(tabId, 'KEY', '#f59e0b');
      return;
    }

    if (candidateProviders.status === 'locked') {
      const contributeInfo = !inAuthoritative
        ? await getContributableSoftwareInfo(query)
        : {};
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'need_unlock',
        message: t('toastNeedUnlock'),
        ...contributeInfo,
      });
      await setBadge(tabId, '🔒', '#f59e0b');
      return;
    }

    // 4. L1 多 Provider 极速非思考识别（惰性按需解密 Key，失败再 Fallback 解密下一个）
    let llmResult: LlmCompactResponse | null = null;
    let elapsedMs = 0;
    let lastError: unknown = null;
    let sawLocked = false;

    for (const provider of candidateProviders.providers) {
      const keyRes = await getDecryptedProviderKey(provider.id);
      if (keyRes.status === 'locked') {
        sawLocked = true;
        continue;
      }
      if (keyRes.status !== 'ok' || !keyRes.apiKey) {
        continue;
      }

      try {
        const res = await analyzeCandidatesWithLlm(
          query,
          resolvedItems,
          provider,
          keyRes.apiKey,
        );
        llmResult = res.result;
        elapsedMs = res.elapsedMs;
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!llmResult && sawLocked && !lastError) {
      const contributeInfo = !inAuthoritative
        ? await getContributableSoftwareInfo(query)
        : {};
      await sendToTab(tabId, {
        type: 'SD_RENDER_STATUS',
        status: 'need_unlock',
        message: t('toastNeedUnlock'),
        ...contributeInfo,
      });
      await setBadge(tabId, '🔒', '#f59e0b');
      return;
    }

    if (!llmResult) {
      throw lastError instanceof Error ? lastError : new Error(t('errAllProvidersFailed'));
    }

    setCachedLlmResult(cacheKey, llmResult);

    // 将 AI 新识别出的官网内化持久化为本机 JSON 规则（30天过期 + 防免费建站投毒）
    if (
      !inAuthoritative &&
      ((llmResult.o && llmResult.o.length > 0) || (llmResult.r && llmResult.r.length > 0))
    ) {
      const itemMap = new Map(resolvedItems.map((it) => [it.id, it]));
      const officialDomains: string[] = [];
      const officialRepos: string[] = [];

      for (const id of llmResult.o || []) {
        const item = itemMap.get(id);
        if (!item || item.isAd || item.isPunycode) continue;
        const domain =
          item.host === `www.${item.rootDomain}` ? item.rootDomain : item.host;
        if (!officialDomains.includes(domain)) {
          officialDomains.push(domain);
        }
      }

      for (const id of llmResult.r || []) {
        const item = itemMap.get(id);
        if (!item || item.isAd || item.isPunycode) continue;
        if (!officialRepos.includes(item.displayTarget)) {
          officialRepos.push(item.displayTarget);
        }
      }

      const cleanName = extractCleanSoftwareName(query);
      if (cleanName && (officialDomains.length > 0 || officialRepos.length > 0)) {
        await saveLearnedOfficialRule(cleanName, officialDomains, officialRepos);
      }
    }

    const finalVerdicts = mergeFinalVerdicts(resolvedItems, localRes.verdicts, llmResult, 'llm');
    await sendToTab(tabId, {
      type: 'SD_RENDER_VERDICTS',
      verdicts: finalVerdicts,
      stage: 'final',
      settings: displaySettings,
    });

    const stats = countSummary(finalVerdicts);
    const contributeInfo = !inAuthoritative
      ? await getContributableSoftwareInfo(query)
      : {};
    await sendToTab(tabId, {
      type: 'SD_RENDER_STATUS',
      status: 'done',
      message: t('toastDoneLlm', [
        String(elapsedMs),
        String(stats.official),
        String(stats.suspicious),
      ]),
      officialCount: stats.official,
      suspiciousCount: stats.suspicious,
      ...contributeInfo,
    });
    await setBadge(tabId, '✓', '#10b981');
  } catch (err) {
    const msg = err instanceof Error ? err.message : t('errUnknown');
    const contributeInfo =
      !inAuthoritative && currentQuery
        ? await getContributableSoftwareInfo(currentQuery)
        : {};
    await sendToTab(tabId, {
      type: 'SD_RENDER_STATUS',
      status: 'error',
      message: `${t('toastErrorPrefix')}${msg}`,
      ...contributeInfo,
    });
    await setBadge(tabId, '!', '#ef4444');
  } finally {
    inFlightTabs.delete(tabId);
  }
}

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(async () => {
    const settings = await getSettings();
    await syncFabRegistration(settings.enableFloatingBall);
  });

  chrome.runtime.onStartup.addListener(async () => {
    const settings = await getSettings();
    await syncFabRegistration(settings.enableFloatingBall);
  });

  chrome.action.onClicked.addListener(async (tab) => {
    if (!tab.id) return;
    await runAnalysisOnTab(tab.id, tab.url);
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'analyze-current-page') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await runAnalysisOnTab(tab.id, tab.url);
    }
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    // 严格校验消息调用方身份，拒绝外部扩展或非法来源
    if (sender.id !== chrome.runtime.id) {
      return;
    }
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return;
    }

    if (message.type === 'OPEN_OPTIONS') {
      chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'FAB_TRIGGER_ANALYZE') {
      if (!isSearchTabSender(sender)) {
        sendResponse({ ok: false });
        return;
      }
      const tabId = sender.tab!.id!;
      const tabUrl = sender.tab!.url;
      runAnalysisOnTab(tabId, tabUrl).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'UNLOCK_AND_RETRY') {
      if (!isSearchTabSender(sender) && !isExtensionPageSender(sender)) {
        sendResponse({ ok: false });
        return;
      }
      const tabId = sender.tab?.id;
      const tabUrl = sender.tab?.url;
      (async () => {
        const now = Date.now();
        if (now < unlockCooldownUntil) {
          const waitSec = Math.max(1, Math.ceil((unlockCooldownUntil - now) / 1000));
          if (tabId) {
            await sendToTab(tabId, {
              type: 'SD_RENDER_STATUS',
              status: 'need_unlock',
              message: t('errUnlockRateLimited', [String(waitSec)]),
            });
          }
          sendResponse({ ok: false });
          return;
        }

        const unlocked = await unlockVaultWithPassphrase(message.passphrase);
        if (!unlocked) {
          unlockFailCount++;
          if (unlockFailCount >= 5) {
            unlockCooldownUntil = Date.now() + 15_000;
          } else if (unlockFailCount >= 3) {
            unlockCooldownUntil = Date.now() + 5_000;
          }
          if (tabId) {
            await sendToTab(tabId, {
              type: 'SD_RENDER_STATUS',
              status: 'need_unlock',
              message: t('toastWrongPassphrase'),
            });
          }
          sendResponse({ ok: false });
          return;
        }

        unlockFailCount = 0;
        unlockCooldownUntil = 0;
        if (tabId) {
          await runAnalysisOnTab(tabId, tabUrl);
        }
        sendResponse({ ok: true });
      })();
      return true;
    }

    if (message.type === 'SYNC_FAB_REGISTRATION') {
      // 特权全局脚本注册操作仅允许扩展自身设置页调用
      if (!isExtensionPageSender(sender)) {
        sendResponse({ ok: false });
        return;
      }
      syncFabRegistration(Boolean(message.enabled)).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'SAVE_FAB_POSITION') {
      if (!isSearchTabSender(sender) && !isExtensionPageSender(sender)) {
        sendResponse({ ok: false });
        return;
      }
      if (typeof message.topPercent !== 'number' || !Number.isFinite(message.topPercent)) {
        sendResponse({ ok: false });
        return;
      }
      const clamped = Math.round(Math.min(88, Math.max(10, message.topPercent)));
      saveSettings({ fabTopPercent: clamped }).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'GET_FAB_STATE') {
      if (!isSearchTabSender(sender) && !isExtensionPageSender(sender)) {
        sendResponse({ topPercent: 42 });
        return;
      }
      getSettings().then((s) => sendResponse({ topPercent: s.fabTopPercent }));
      return true;
    }

    if (message.type === 'CONTRIBUTE_SOFTWARE') {
      if (!isSearchTabSender(sender) && !isExtensionPageSender(sender)) {
        sendResponse({ ok: false, reason: 'invalid' });
        return;
      }
      submitSoftwareName(message.software).then((res) => sendResponse(res));
      return true;
    }
  });
});

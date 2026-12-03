import thirdPartyRaw from '../rules/third-party.json';
import { CandidateItem, OfficialRule, TaggedOfficialRule, VerdictResultMap } from '../types';

const THIRD_PARTY_SET = new Set(
  (thirdPartyRaw as string[]).map((d) => d.toLowerCase()),
);

const ASCII_KEYWORD_RE = /^[\x20-\x7E]+$/;
const keywordRegexCache = new Map<string, RegExp>();

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getAsciiBoundaryRegex(keywordLower: string): RegExp {
  let cached = keywordRegexCache.get(keywordLower);
  if (cached) return cached;

  const escaped = escapeRegex(keywordLower);
  const startBoundary = /^[a-z0-9]/.test(keywordLower) ? '(?<![a-z0-9])' : '';
  const endBoundary = /[a-z0-9]$/.test(keywordLower) ? '(?![a-z0-9])' : '';
  cached = new RegExp(`${startBoundary}${escaped}${endBoundary}`);
  keywordRegexCache.set(keywordLower, cached);
  return cached;
}

/**
 * O(域名层级) 哈希后缀查找，替代 O(|T|) 线性扫描
 */
export function isThirdPartyHost(host: string, rootDomain?: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h) return false;
  if (THIRD_PARTY_SET.has(h)) return true;
  if (rootDomain && THIRD_PARTY_SET.has(rootDomain.trim().toLowerCase())) {
    return true;
  }

  let dotIdx = h.indexOf('.');
  while (dotIdx !== -1) {
    const suffix = h.slice(dotIdx + 1);
    if (THIRD_PARTY_SET.has(suffix)) {
      return true;
    }
    dotIdx = h.indexOf('.', dotIdx + 1);
  }
  return false;
}

function matchesHostOrDomain(host: string, rootDomain: string, ruleDomain: string): boolean {
  const target = ruleDomain.toLowerCase();
  if (!target || target.includes('/')) return false;
  return host === target || host.endsWith(`.${target}`) || rootDomain === target;
}

function matchesOfficialRepo(displayTarget: string, repoRule: string): boolean {
  const target = repoRule.toLowerCase().replace(/\/+$/, '');
  if (!target) return false;
  return displayTarget === target || displayTarget.startsWith(`${target}/`);
}

export function queryMatchesKeywords(queryLower: string, keywords: string[]): boolean {
  for (const kw of keywords) {
    const k = kw.trim().toLowerCase();
    if (!k) continue;
    if (ASCII_KEYWORD_RE.test(k)) {
      if (getAsciiBoundaryRegex(k).test(queryLower)) return true;
    } else if (queryLower.includes(k)) {
      return true;
    }
  }
  return false;
}

/**
 * L0 本地毫秒级预判引擎（0~10ms）：单次遍历合并后的权威规则 + 本机 AI 学习缓存
 */
export function runLocalRules(
  query: string,
  items: CandidateItem[],
  officialRules: ReadonlyArray<OfficialRule | TaggedOfficialRule>,
): {
  verdicts: VerdictResultMap;
  hasOfficial: boolean;
  hasAuthoritativeOfficial: boolean;
  hasAuthoritativeKeywordMatch: boolean;
} {
  const queryLower = query.trim().toLowerCase();
  const matchedRules = officialRules.filter((rule) =>
    queryMatchesKeywords(queryLower, rule.keywords),
  );
  const hasAuthoritativeKeywordMatch = matchedRules.some((rule) =>
    'authoritative' in rule ? rule.authoritative : true,
  );

  const verdicts: VerdictResultMap = {};
  let hasOfficial = false;
  let hasAuthoritativeOfficial = false;

  for (const item of items) {
    const host = item.host.toLowerCase();
    const rootDomain = item.rootDomain.toLowerCase();
    const displayTarget = item.displayTarget.toLowerCase();

    // 1. 搜索引擎广告位或 Punycode 伪装域名 -> 立即标风险
    if (item.isAd || item.isPunycode) {
      verdicts[item.id] = {
        verdict: 's',
        source: 'local',
        domain: item.rootDomain || item.host,
        isAd: item.isAd,
      };
      continue;
    }

    // 2. 命中官网白名单（权威规则优先排列在前，本机学习缓存在后）
    let matchedKind: 'o' | 'r' | null = null;
    let matchedAuth = false;

    for (const rule of matchedRules) {
      const isAuth = 'authoritative' in rule ? rule.authoritative : true;
      const hitDomain = rule.domains.some((d) => matchesHostOrDomain(host, rootDomain, d));
      const hitRepo =
        !hitDomain &&
        Boolean(rule.repos && rule.repos.some((repo) => matchesOfficialRepo(displayTarget, repo)));

      if (hitDomain || hitRepo) {
        if (!matchedKind) {
          matchedKind = hitDomain ? 'o' : 'r';
        }
        if (isAuth) {
          matchedAuth = true;
          break;
        }
      }
    }

    if (matchedKind) {
      verdicts[item.id] = {
        verdict: matchedKind,
        source: 'local',
        domain: matchedKind === 'r' ? item.displayTarget : item.rootDomain || item.host,
        isAd: false,
      };
      hasOfficial = true;
      if (matchedAuth) {
        hasAuthoritativeOfficial = true;
      }
      continue;
    }

    // 3. 命中已知第三方下载站/问答/百科/社区（O(1) 哈希后缀查找）
    if (isThirdPartyHost(host, rootDomain)) {
      verdicts[item.id] = {
        verdict: 't',
        source: 'local',
        domain: item.rootDomain || item.host,
        isAd: false,
      };
    }
  }

  return { verdicts, hasOfficial, hasAuthoritativeOfficial, hasAuthoritativeKeywordMatch };
}

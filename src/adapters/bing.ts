import { parseDomainInfo } from '../core/domain';
import { ExtractedNode } from './google';

function getQueryFromBing(): string {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q');
  if (q && q.trim()) return q.trim();
  const input = document.querySelector<HTMLInputElement>('#sb_form_q, input[name="q"]');
  return input?.value?.trim() || '';
}

/**
 * 解码 Bing 重定向链接 bing.com/ck/a?...&u=a1<base64url>
 */
function decodeBingRedirectUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (!url.hostname.endsWith('bing.com') || !url.pathname.startsWith('/ck/a')) {
      return null;
    }
    const uParam = url.searchParams.get('u');
    if (!uParam) return null;

    // Bing 的 u 参数通常以 "a1" 开头，后接 Base64URL 编码的目标 URL
    const encoded = uParam.startsWith('a1') ? uParam.slice(2) : uParam;
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = atob(padded);
    if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

function extractUrlFromCite(card: HTMLElement): string | null {
  const cite = card.querySelector<HTMLElement>('cite, .b_attribution cite, .b_adurl cite');
  if (!cite) return null;
  const raw = (cite.textContent || '').trim().split(/\s+/)[0] || '';
  if (!raw) return null;
  const normalized = raw.replace(/\s*›\s*/g, '/');
  const withProto = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`;
  try {
    const u = new URL(withProto);
    return u.href;
  } catch {
    return null;
  }
}

export function extractBingResults(): { query: string; nodes: ExtractedNode[] } {
  const query = getQueryFromBing();
  const nodes: ExtractedNode[] = [];
  const seenAnchors = new Set<HTMLElement>();
  let idx = 1;

  // 1. 广告卡片
  const adItems = document.querySelectorAll<HTMLElement>(
    '#b_results li.b_ad li.sb_adTA, #b_results li.b_ad .b_adSlug, #b_results .b_ad > ul > li',
  );
  const processedAdCards = new Set<HTMLElement>();
  for (const el of adItems) {
    const adCard = el.closest<HTMLElement>('li') || el;
    if (processedAdCards.has(adCard)) continue;
    processedAdCards.add(adCard);

    const link = adCard.querySelector<HTMLAnchorElement>('h2 a[href], a[href^="http"]');
    if (!link || seenAnchors.has(link)) continue;

    const realUrl =
      decodeBingRedirectUrl(link.href) || extractUrlFromCite(adCard) || link.href;
    const info = parseDomainInfo(realUrl);
    if (!info) continue;

    seenAnchors.add(link);
    const title = (link.textContent || '').trim().replace(/\s+/g, ' ');
    nodes.push({
      candidate: {
        id: `r${idx++}`,
        rawUrl: link.href,
        resolvedUrl: info.normalizedUrl,
        host: info.host,
        rootDomain: info.rootDomain,
        displayTarget: info.displayTarget,
        title: title.slice(0, 60),
        isAd: true,
        isPunycode: info.isPunycode,
      },
      anchorEl: link,
      cardEl: adCard,
    });
  }

  // 2. 自然搜索结果 li.b_algo
  const algoCards = document.querySelectorAll<HTMLElement>('#b_results li.b_algo');
  for (const card of algoCards) {
    const link = card.querySelector<HTMLAnchorElement>('h2 a[href], .b_title h2 a[href]');
    if (!link || seenAnchors.has(link)) continue;

    const decoded = decodeBingRedirectUrl(link.href);
    const citeUrl = extractUrlFromCite(card);
    const realUrl = decoded || (link.href.includes('bing.com/ck/a') && citeUrl ? citeUrl : link.href);
    const info = parseDomainInfo(realUrl);
    if (!info) continue;

    seenAnchors.add(link);
    const title = (link.textContent || '').trim().replace(/\s+/g, ' ');
    const needsRedirectResolve =
      !decoded && !citeUrl && info.host.endsWith('bing.com') && link.href.includes('/ck/a');

    nodes.push({
      candidate: {
        id: `r${idx++}`,
        rawUrl: link.href,
        resolvedUrl: info.normalizedUrl,
        host: info.host,
        rootDomain: info.rootDomain,
        displayTarget: info.displayTarget,
        title: title.slice(0, 60),
        isAd: false,
        isPunycode: info.isPunycode,
        needsRedirectResolve,
      },
      anchorEl: link,
      cardEl: card,
    });

    if (nodes.length >= 18) break;
  }

  return { query, nodes };
}

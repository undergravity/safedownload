import { parseDomainInfo } from '../core/domain';
import { ExtractedNode } from './google';

function getQueryFromDuckDuckGo(): string {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q');
  if (q && q.trim()) return q.trim();
  const input = document.querySelector<HTMLInputElement>('#search_form_input, input[name="q"]');
  return input?.value?.trim() || '';
}

export function extractDuckDuckGoResults(): { query: string; nodes: ExtractedNode[] } {
  const query = getQueryFromDuckDuckGo();
  const nodes: ExtractedNode[] = [];
  const seenAnchors = new Set<HTMLElement>();
  let idx = 1;

  // 1. 广告卡片
  const adCards = document.querySelectorAll<HTMLElement>(
    'li[data-layout="ad"], article[data-testid="ad"]',
  );
  for (const card of adCards) {
    const link = card.querySelector<HTMLAnchorElement>('h2 a[href^="http"], a[data-testid="result-title-a"]');
    if (!link || seenAnchors.has(link)) continue;
    const info = parseDomainInfo(link.href);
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
      cardEl: card,
    });
  }

  // 2. 自然搜索结果
  const articles = document.querySelectorAll<HTMLElement>(
    'article[data-testid="result"], ol.react-results--main li[data-layout="organic"]',
  );
  for (const card of articles) {
    const link = card.querySelector<HTMLAnchorElement>(
      'a[data-testid="result-title-a"][href^="http"], h2 a[href^="http"]',
    );
    if (!link || seenAnchors.has(link)) continue;
    const info = parseDomainInfo(link.href);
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
        isAd: false,
        isPunycode: info.isPunycode,
      },
      anchorEl: link,
      cardEl: card,
    });

    if (nodes.length >= 18) break;
  }

  return { query, nodes };
}

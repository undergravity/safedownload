import { parseDomainInfo } from '../core/domain';
import { CandidateItem } from '../types';

export interface ExtractedNode {
  candidate: CandidateItem;
  anchorEl: HTMLElement; // 用于在链接右侧插入结果按钮的基准元素
  cardEl: HTMLElement;   // 整个搜索结果卡片容器（用于官网淡绿微高亮）
  insertMode?: 'afterend' | 'append'; // 默认 afterend；Google 标题使用 append 挂在 h3 末尾避免落入 scaleY(-1) 父容器
  titleContainerEl?: HTMLElement; // 需要解除固定高度/裁切限制并兼容块级标题链接的标题容器（如百度 h3/.t/.c-title/.ec-title）
}

function getQueryFromGoogle(): string {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q');
  if (q && q.trim()) return q.trim();
  const input = document.querySelector<HTMLInputElement>('textarea[name="q"], input[name="q"]');
  return input?.value?.trim() || '';
}

function isGoogleAdContainer(el: HTMLElement): boolean {
  if (el.closest('#tads, #tadsb, #bottomads, [data-text-ad]')) {
    return true;
  }
  const text = (el.textContent || '').slice(0, 120);
  return /(^|\s)(Sponsored|广告|赞助商广告|廣告|贊助商廣告|スポンサー|스폰서)(\s|$)/i.test(text);
}

export function extractGoogleResults(): { query: string; nodes: ExtractedNode[] } {
  const query = getQueryFromGoogle();
  const nodes: ExtractedNode[] = [];
  const seenAnchors = new Set<HTMLElement>();
  let idx = 1;

  // 1. 广告区 (#tads / #bottomads / [data-text-ad])
  const adBlocks = document.querySelectorAll<HTMLElement>(
    '#tads [data-text-ad], #bottomads [data-text-ad], #tads .uEierd, #bottomads .uEierd',
  );
  for (const adCard of adBlocks) {
    const link = adCard.querySelector<HTMLAnchorElement>('a[href^="http"]');
    if (!link || seenAnchors.has(link)) continue;
    const rawUrl = link.getAttribute('data-pcu') || link.href;
    const info = parseDomainInfo(rawUrl);
    if (!info) continue;

    seenAnchors.add(link);
    const titleEl = link.querySelector<HTMLElement>('div[role="heading"], span, h3') || link;
    const title = (titleEl.textContent || '').trim().replace(/\s+/g, ' ');
    nodes.push({
      candidate: {
        id: `r${idx++}`,
        rawUrl,
        resolvedUrl: info.normalizedUrl,
        host: info.host,
        rootDomain: info.rootDomain,
        displayTarget: info.displayTarget,
        title: title.slice(0, 60),
        isAd: true,
        isPunycode: info.isPunycode,
      },
      anchorEl: titleEl,
      cardEl: adCard,
      insertMode: 'append',
    });
  }

  // 2. 自然搜索结果（带 h3 的主标题链接）
  const headings = document.querySelectorAll<HTMLElement>('#search a[href] h3, #rso a[href] h3');
  for (const h3 of headings) {
    const link = h3.closest<HTMLAnchorElement>('a[href]');
    if (!link || seenAnchors.has(link)) continue;

    // 跳过 "People also ask" / 折叠问答内的链接
    if (link.closest('[jsname="yEVEwb"], .related-question-pair')) continue;

    const rawUrl = link.href;
    if (!rawUrl.startsWith('http')) continue;
    const info = parseDomainInfo(rawUrl);
    if (!info) continue;
    if (info.rootDomain === 'google.com' && rawUrl.includes('/search?')) continue;

    const cardEl =
      (link.closest<HTMLElement>('div.MjjYud, div.g, div[data-hveid]') as HTMLElement) ||
      link.parentElement ||
      link;

    seenAnchors.add(link);
    const isAd = isGoogleAdContainer(cardEl);
    const title = (h3.textContent || '').trim().replace(/\s+/g, ' ');

    nodes.push({
      candidate: {
        id: `r${idx++}`,
        rawUrl,
        resolvedUrl: info.normalizedUrl,
        host: info.host,
        rootDomain: info.rootDomain,
        displayTarget: info.displayTarget,
        title: title.slice(0, 60),
        isAd,
        isPunycode: info.isPunycode,
      },
      anchorEl: h3,
      cardEl,
      insertMode: 'append',
    });

    if (nodes.length >= 18) break;
  }

  return { query, nodes };
}

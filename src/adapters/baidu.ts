import { parseDomainInfo } from '../core/domain';
import { ExtractedNode } from './google';

function getQueryFromBaidu(): string {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('wd') || params.get('word');
  if (q && q.trim()) return q.trim();
  const input = document.querySelector<HTMLInputElement>('#kw, input[name="wd"]');
  return input?.value?.trim() || '';
}

function isBaiduAdCard(card: HTMLElement, adCache: WeakMap<HTMLElement, boolean>): boolean {
  const cached = adCache.get(card);
  if (cached !== undefined) return cached;

  let isAd = false;
  if (
    card.hasAttribute('data-tuiguang') ||
    card.hasAttribute('cmatchid') ||
    card.classList.contains('ec_wise_ad') ||
    Boolean(
      card.querySelector(
        '[data-tuiguang], [cmatchid], .ec_tuiguang_pplink, .ec-tuiguang, a[data-landurl], a[href*="baidu.php?url="], a[href*="e.baidu.com"]',
      ),
    )
  ) {
    isAd = true;
  } else {
    // 仅扫描 span / a 短标签（避免扫描整卡所有 div 节点）
    const candidates = card.querySelectorAll<HTMLElement>('span, a');
    for (const el of candidates) {
      if (el.childElementCount > 1) continue;
      const txt = (el.textContent || '').trim();
      if (txt === '广告' || txt === '商业推广' || txt === '品牌广告') {
        isAd = true;
        break;
      }
    }
  }

  adCache.set(card, isAd);
  return isAd;
}

const BAIDU_NOISE_LINK_TEXTS = new Set([
  '广告',
  '商业推广',
  '品牌广告',
  '保障',
  '百度保障',
  '官网',
  '查看详情',
  '立即咨询',
  '了解更多',
  '更多',
]);

function isNoiseLinkText(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length < 2) return true;
  return BAIDU_NOISE_LINK_TEXTS.has(cleaned);
}

function filterOutNestedElements(elements: HTMLElement[]): HTMLElement[] {
  if (elements.length <= 1) return elements;
  const set = new Set<HTMLElement>(elements);
  return elements.filter((node) => {
    let cur = node.parentElement;
    while (cur) {
      if (set.has(cur)) return false;
      cur = cur.parentElement;
    }
    return true;
  });
}

function collectBaiduCandidateCards(
  contentLeft: HTMLElement,
  adCache: WeakMap<HTMLElement, boolean>,
): HTMLElement[] {
  const result: HTMLElement[] = [];
  const topChildren = Array.from(contentLeft.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  );

  for (const el of topChildren) {
    if (
      el.classList.contains('c-container') ||
      el.classList.contains('result') ||
      el.classList.contains('result-op')
    ) {
      result.push(el);
      continue;
    }

    // 检查顶层容器直接子元素中是否包含多个独立子结果/广告卡片
    const directSubCards = Array.from(el.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        Boolean(child.querySelector('a[href]')) &&
        (child.classList.contains('c-container') ||
          child.classList.contains('result') ||
          child.hasAttribute('cmatchid') ||
          child.hasAttribute('data-tuiguang') ||
          isBaiduAdCard(child, adCache)),
    );
    if (directSubCards.length >= 2) {
      result.push(...directSubCards);
      continue;
    }

    // 检查深层嵌套的多个广告子卡片，O(M * depth) 过滤被已选中父元素包含的节点
    const nestedAdsRaw = Array.from(
      el.querySelectorAll<HTMLElement>('[cmatchid], [data-tuiguang], .ec_wise_ad'),
    ).filter((node) => Boolean(node.querySelector('a[href]')));

    const topNestedAds = filterOutNestedElements(nestedAdsRaw);
    if (topNestedAds.length >= 2) {
      result.push(...topNestedAds);
      continue;
    }

    if (
      isBaiduAdCard(el, adCache) ||
      Boolean(
        el.querySelector(
          'h3 a[href], .t a[href], .c-title a[href], .ec-title a[href], a[data-landurl]',
        ),
      )
    ) {
      result.push(el);
    }
  }

  return result;
}

function findBaiduTitleLink(card: HTMLElement, isAd: boolean): HTMLAnchorElement | null {
  // 优先级 1：常见标题容器内的链接
  const titleLinks = card.querySelectorAll<HTMLAnchorElement>(
    'h3 a[href], .t a[href], .c-title a[href], .ec-title a[href], [class*="title"] a[href]',
  );
  for (const a of titleLinks) {
    if (!isNoiseLinkText(a.textContent || '')) {
      return a;
    }
  }

  // 优先级 2：带 data-landurl 的着陆页标题链接
  const landLinks = card.querySelectorAll<HTMLAnchorElement>('a[data-landurl][href]');
  for (const a of landLinks) {
    const cleaned = (a.textContent || '').trim().replace(/\s+/g, ' ');
    if (cleaned.length >= 4 && !isNoiseLinkText(cleaned)) {
      return a;
    }
  }

  // 优先级 3（仅商业广告卡片）：捕获无 h3 标签或混淆类名的广告主标题链接
  if (isAd) {
    const httpLinks = card.querySelectorAll<HTMLAnchorElement>('a[href^="http"]');
    for (const a of httpLinks) {
      const cleaned = (a.textContent || '').trim().replace(/\s+/g, ' ');
      if (cleaned.length >= 4 && !isNoiseLinkText(cleaned)) {
        return a;
      }
    }
  }

  return null;
}

function extractUrlFromBaiduShowText(card: HTMLElement): string | null {
  const candidates = card.querySelectorAll<HTMLElement>(
    '.c-showurl, .c-showurl-color, .cosc-source-text, [class*="source"] span, .c-gap-right-small',
  );
  for (const el of candidates) {
    const text = (el.textContent || '').trim();
    // 匹配类似 www.7-zip.org/ 或 7-zip.org
    const match = text.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/[^\s]*)?/i);
    if (match && !match[1].endsWith('baidu.com')) {
      return `https://${match[0]}`;
    }
  }
  return null;
}

export function extractBaiduResults(): { query: string; nodes: ExtractedNode[] } {
  const query = getQueryFromBaidu();
  const nodes: ExtractedNode[] = [];
  const seenAnchors = new Set<HTMLElement>();
  const seenCards = new Set<HTMLElement>();
  let idx = 1;

  const contentLeft = document.getElementById('content_left');
  if (!contentLeft) return { query, nodes };

  const adCache = new WeakMap<HTMLElement, boolean>();
  // 获取候选结果卡片与商业广告卡片（含多广告嵌套包裹容器展开）
  const cards = collectBaiduCandidateCards(contentLeft, adCache);

  for (const card of cards) {
    if (seenCards.has(card)) continue;

    const isAd = isBaiduAdCard(card, adCache);
    const link = findBaiduTitleLink(card, isAd);
    if (!link || seenAnchors.has(link)) continue;

    const muAttr =
      card.getAttribute('mu') ||
      card.querySelector<HTMLElement>('[mu]')?.getAttribute('mu') ||
      '';
    const landUrl =
      link.getAttribute('data-landurl') ||
      card.querySelector<HTMLElement>('[data-landurl]')?.getAttribute('data-landurl') ||
      '';
    const showTextUrl = extractUrlFromBaiduShowText(card);

    // 优先级：mu 属性 > data-landurl > 卡片可见域名文本 > 原始 href
    let chosenUrl = '';
    if (muAttr && /^https?:\/\//i.test(muAttr)) {
      chosenUrl = muAttr;
    } else if (landUrl && /^https?:\/\//i.test(landUrl)) {
      chosenUrl = landUrl;
    } else if (showTextUrl) {
      chosenUrl = showTextUrl;
    } else {
      chosenUrl = link.href;
    }

    const info = parseDomainInfo(chosenUrl);
    if (!info) continue;

    // 如果是百度内部加密跳转链且没有提取到真实 mu/展示域名，则标记待 Background 追踪一次 302
    const isBaiduEncryptedRedirect =
      info.host.endsWith('baidu.com') &&
      (chosenUrl.includes('/link?url=') || chosenUrl.includes('baidu.php?url='));

    seenAnchors.add(link);
    seenCards.add(card);
    const title = (link.textContent || '').trim().replace(/\s+/g, ' ');
    const rawTitleContainer =
      link.closest<HTMLElement>('h3, .t, .c-title, .ec-title') ||
      link.parentElement ||
      undefined;
    const titleContainerEl =
      rawTitleContainer && rawTitleContainer !== card ? rawTitleContainer : undefined;

    nodes.push({
      candidate: {
        id: `r${idx++}`,
        rawUrl: link.href,
        resolvedUrl: info.normalizedUrl,
        host: info.host,
        rootDomain: info.rootDomain,
        displayTarget: info.displayTarget,
        title: title.slice(0, 60),
        isAd,
        isPunycode: info.isPunycode,
        needsRedirectResolve: isBaiduEncryptedRedirect,
      },
      anchorEl: link,
      cardEl: card,
      titleContainerEl,
    });

    if (nodes.length >= 18) break;
  }

  return { query, nodes };
}

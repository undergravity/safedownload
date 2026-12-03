import { ExtractedNode } from '../adapters/google';
import { t } from '../core/i18n';
import { AppSettings, VerdictCode, VerdictResultMap } from '../types';

const BADGE_HOST_CLASS = 'safedownload-badge-host';
const TOAST_HOST_ID = 'safedownload-toast-host';
const HIGHLIGHT_ATTR = 'data-safedownload-card';
const ANCHOR_OVERFLOW_ATTR = 'data-safedownload-anchor';
const TITLE_WRAP_ATTR = 'data-safedownload-title-wrap';
const LINK_INLINE_ATTR = 'data-safedownload-link-inline';
const LINK_INNER_INLINE_ATTR = 'data-safedownload-inner-inline';

const BADGE_STYLE = `
  :host {
    display: inline-flex !important;
    align-items: center;
    flex-shrink: 0 !important;
    vertical-align: baseline;
    position: relative;
    top: -1px;
    margin: 2px 0 2px 8px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    line-height: 1;
    text-decoration: none !important;
    font-style: normal !important;
    font-weight: normal !important;
    z-index: 10;
  }
  .sd-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 12px;
    line-height: 1.25;
    font-weight: 600;
    letter-spacing: 0.2px;
    text-decoration: none !important;
    border: 1px solid transparent;
    cursor: default;
    user-select: none;
    white-space: nowrap;
    box-sizing: border-box;
    transition: transform 0.15s ease, box-shadow 0.15s ease;
  }
  .sd-btn:hover {
    transform: translateY(-1px);
  }
  .sd-btn.sd-o {
    background: linear-gradient(135deg, #10b981, #059669);
    color: #ffffff;
    box-shadow: 0 2px 8px rgba(16, 185, 129, 0.35);
  }
  .sd-btn.sd-r {
    background: linear-gradient(135deg, #0ea5e9, #0284c7);
    color: #ffffff;
    box-shadow: 0 2px 8px rgba(14, 165, 233, 0.3);
  }
  .sd-btn.sd-s {
    background: #fef2f2;
    color: #dc2626;
    border-color: #fecaca;
  }
  .sd-btn.sd-t {
    background: #f3f4f6;
    color: #4b5563;
    border-color: #e5e7eb;
    font-weight: 500;
  }
  .sd-domain {
    font-size: 11px;
    font-weight: 500;
    opacity: 0.92;
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sd-btn.sd-o .sd-domain,
  .sd-btn.sd-r .sd-domain {
    padding-left: 5px;
    border-left: 1px solid rgba(255, 255, 255, 0.35);
  }
  .sd-btn.sd-s .sd-domain {
    padding-left: 5px;
    border-left: 1px solid rgba(220, 38, 38, 0.25);
  }
  .sd-btn.sd-t .sd-domain {
    padding-left: 5px;
    border-left: 1px solid rgba(75, 85, 99, 0.25);
  }
  .sd-btn.sd-s.sd-dark {
    background: rgba(239, 68, 68, 0.18);
    color: #fca5a5;
    border-color: rgba(248, 113, 113, 0.38);
  }
  .sd-btn.sd-s.sd-dark .sd-domain {
    border-left-color: rgba(252, 165, 165, 0.3);
  }
  .sd-btn.sd-t.sd-dark {
    background: rgba(156, 163, 175, 0.16);
    color: #d1d5db;
    border-color: rgba(156, 163, 175, 0.28);
  }
  .sd-btn.sd-t.sd-dark .sd-domain {
    border-left-color: rgba(209, 213, 219, 0.25);
  }
`;

function parseRgbColor(colorStr: string): { r: number; g: number; b: number; a: number } | null {
  const s = colorStr.trim();
  if (!s || s === 'transparent') return null;

  // 兼容逗号分隔 rgb(r, g, b) / rgba(r, g, b, a) 以及 CSS Color 4 空格语法 rgb(r g b / a)
  const match = s.match(/^rgba?\(\s*([^)]+)\s*\)$/i);
  if (!match) return null;

  const inner = match[1].trim();
  const slashParts = inner.split('/');
  const rgbPart = slashParts[0].trim();
  const alphaFromSlash = slashParts[1]?.trim();

  const parts = rgbPart.includes(',')
    ? rgbPart.split(',').map((x) => x.trim())
    : rgbPart.split(/\s+/);

  if (parts.length < 3) return null;

  const r = Number(parts[0]);
  const g = Number(parts[1]);
  const b = Number(parts[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return null;
  }

  let a = 1;
  const rawAlpha = alphaFromSlash ?? parts[3];
  if (rawAlpha !== undefined) {
    a = rawAlpha.endsWith('%') ? Number(rawAlpha.slice(0, -1)) / 100 : Number(rawAlpha);
    if (!Number.isFinite(a)) a = 1;
  }

  return { r, g, b, a };
}

function isCurrentPageDark(): boolean {
  const targets = [document.body, document.documentElement];
  for (const el of targets) {
    if (!el) continue;
    const bg = window.getComputedStyle(el).backgroundColor;
    const parsed = parseRgbColor(bg);
    if (parsed && parsed.a > 0.05) {
      const luminance = 0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b;
      return luminance < 128;
    }
  }
  return false;
}

let sharedBadgeSheet: CSSStyleSheet | null | undefined;

function getSharedBadgeSheet(): CSSStyleSheet | null {
  if (sharedBadgeSheet !== undefined) {
    return sharedBadgeSheet;
  }
  try {
    if (typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(BADGE_STYLE);
      sharedBadgeSheet = sheet;
      return sheet;
    }
  } catch {
    // 忽略构造式样式表不可用环境
  }
  sharedBadgeSheet = null;
  return null;
}

function applyRelaxTitleContainer(
  el: HTMLElement,
  displayFix: 'block' | 'inline-block' | null,
): void {
  el.setAttribute(TITLE_WRAP_ATTR, '1');
  if (displayFix) {
    el.style.setProperty('display', displayFix, 'important');
  }
  el.style.setProperty('height', 'auto', 'important');
  el.style.setProperty('max-height', 'none', 'important');
  el.style.setProperty('overflow', 'visible', 'important');
  el.style.setProperty('-webkit-line-clamp', 'unset', 'important');
  el.style.setProperty('white-space', 'normal', 'important');
}

function getVerdictLabel(verdict: VerdictCode, isAd: boolean): string {
  switch (verdict) {
    case 'o':
      return t('badgeOfficial');
    case 'r':
      return t('badgeRepo');
    case 's':
      return isAd ? t('badgeAd') : t('badgeSuspicious');
    case 't':
      return t('badgeThirdParty');
  }
}

export function clearAllBadges(): void {
  document.querySelectorAll(`.${BADGE_HOST_CLASS}`).forEach((el) => el.remove());
  document.querySelectorAll<HTMLElement>(`[${HIGHLIGHT_ATTR}]`).forEach((card) => {
    card.removeAttribute(HIGHLIGHT_ATTR);
    card.style.removeProperty('outline');
    card.style.removeProperty('outline-offset');
    card.style.removeProperty('border-radius');
  });
  document.querySelectorAll<HTMLElement>(`[${ANCHOR_OVERFLOW_ATTR}]`).forEach((anchor) => {
    anchor.removeAttribute(ANCHOR_OVERFLOW_ATTR);
    anchor.style.removeProperty('overflow');
  });
  document.querySelectorAll<HTMLElement>(`[${TITLE_WRAP_ATTR}]`).forEach((el) => {
    el.removeAttribute(TITLE_WRAP_ATTR);
    el.style.removeProperty('display');
    el.style.removeProperty('height');
    el.style.removeProperty('max-height');
    el.style.removeProperty('overflow');
    el.style.removeProperty('-webkit-line-clamp');
    el.style.removeProperty('white-space');
  });
  document.querySelectorAll<HTMLElement>(`[${LINK_INLINE_ATTR}]`).forEach((el) => {
    el.removeAttribute(LINK_INLINE_ATTR);
    el.style.removeProperty('display');
    el.style.removeProperty('align-items');
    el.style.removeProperty('width');
    el.style.removeProperty('max-width');
    el.style.removeProperty('flex');
    el.style.removeProperty('vertical-align');
    el.style.removeProperty('white-space');
  });
  document.querySelectorAll<HTMLElement>(`[${LINK_INNER_INLINE_ATTR}]`).forEach((el) => {
    el.removeAttribute(LINK_INNER_INLINE_ATTR);
    el.style.removeProperty('display');
    el.style.removeProperty('height');
    el.style.removeProperty('max-height');
    el.style.removeProperty('overflow');
    el.style.removeProperty('-webkit-line-clamp');
    el.style.removeProperty('white-space');
  });
}

interface FlipState {
  flipX: number;
  flipY: number;
}

function computeAncestorFlip(
  startEl: HTMLElement | null,
  cache: Map<HTMLElement, FlipState>,
): FlipState {
  const chain: HTMLElement[] = [];
  let el = startEl;
  let baseFlip: FlipState = { flipX: 1, flipY: 1 };

  while (el && el !== document.documentElement) {
    const hit = cache.get(el);
    if (hit) {
      baseFlip = hit;
      break;
    }
    chain.push(el);
    el = el.parentElement;
  }

  let flipX = baseFlip.flipX;
  let flipY = baseFlip.flipY;

  for (let i = chain.length - 1; i >= 0; i--) {
    const cur = chain[i];
    const tf = window.getComputedStyle(cur).transform;
    if (tf && tf !== 'none') {
      try {
        const m = new DOMMatrix(tf);
        if (m.a < 0) flipX *= -1;
        if (m.d < 0) flipY *= -1;
      } catch {
        // 忽略不可解析的 transform
      }
    }
    cache.set(cur, { flipX, flipY });
  }

  return { flipX, flipY };
}

export function hasRenderedBadges(): boolean {
  return document.querySelector(`.${BADGE_HOST_CLASS}`) !== null;
}

interface RelaxPlan {
  el: HTMLElement;
  displayFix: 'block' | 'inline-block' | null;
}

interface BadgeRenderPlan {
  id: string;
  node: ExtractedNode;
  info: VerdictResultMap[string];
  relaxTargets: RelaxPlan[];
  innerInlineTargets: HTMLElement[];
  linkFixMode: 'inline-flex' | 'inline' | 'shrink' | null;
  shouldAppendInside: boolean;
  needsAnchorOverflowVisible: boolean;
  flipTransform: string | null;
}

function getDisplayFix(display: string): 'block' | 'inline-block' | null {
  if (display === '-webkit-box') return 'block';
  if (display === '-webkit-inline-box') return 'inline-block';
  return null;
}

export function renderVerdictBadges(
  nodeMap: Map<string, ExtractedNode>,
  verdicts: VerdictResultMap,
  settings: Pick<AppSettings, 'showThirdPartyBadge' | 'showDomainOnBadge'>,
): void {
  // ===== Phase 1: 批量只读测量（Read Phase，彻底消除循环内写后读强制同步回流） =====
  const pageIsDark = isCurrentPageDark();
  const flipCache = new Map<HTMLElement, FlipState>();
  const plans: BadgeRenderPlan[] = [];
  const toRemoveOld: Element[] = [];

  for (const [id, info] of Object.entries(verdicts)) {
    const node = nodeMap.get(id);
    if (!node) continue;

    const existing = node.cardEl.querySelector(`.${BADGE_HOST_CLASS}[data-sd-for="${id}"]`);
    if (existing) toRemoveOld.push(existing);

    if (info.verdict === 't' && !settings.showThirdPartyBadge) {
      continue;
    }

    const relaxTargets: RelaxPlan[] = [];
    const relaxedSet = new Set<HTMLElement>();
    const addRelaxTarget = (el: HTMLElement) => {
      if (relaxedSet.has(el)) return;
      relaxedSet.add(el);
      const disp = window.getComputedStyle(el).display;
      relaxTargets.push({ el, displayFix: getDisplayFix(disp) });
    };

    const innerInlineTargets: HTMLElement[] = [];
    let linkFixMode: 'inline-flex' | 'inline' | 'shrink' | null = null;

    if (node.titleContainerEl) {
      let cur: HTMLElement | null = node.anchorEl.parentElement;
      for (let depth = 0; depth < 3 && cur && cur !== node.cardEl && cur !== document.body; depth++) {
        addRelaxTarget(cur);
        if (cur === node.titleContainerEl) break;
        cur = cur.parentElement;
      }
      addRelaxTarget(node.titleContainerEl);

      const parent = node.titleContainerEl.parentElement;
      if (
        parent &&
        parent !== node.cardEl &&
        parent !== document.body &&
        parent.children.length <= 3
      ) {
        const titleLen = (node.titleContainerEl.textContent || '').trim().length;
        const parentLen = (parent.textContent || '').trim().length;
        if (parentLen <= titleLen + 40) {
          const pStyle = window.getComputedStyle(parent);
          const pHeight = Number.parseFloat(pStyle.height);
          if (
            pStyle.display === '-webkit-box' ||
            pStyle.display === '-webkit-inline-box' ||
            pStyle.overflow === 'hidden' ||
            pStyle.overflowY === 'hidden' ||
            pStyle.maxHeight !== 'none' ||
            (Number.isFinite(pHeight) && pHeight >= 16 && pHeight <= 48)
          ) {
            addRelaxTarget(parent);
          }
        }
      }

      if (node.insertMode !== 'append' && node.anchorEl instanceof HTMLAnchorElement) {
        const linkRect = node.anchorEl.getBoundingClientRect();
        const hasLargeImg = Array.from(node.anchorEl.querySelectorAll('img')).some((img) => {
          const r = img.getBoundingClientRect();
          return r.width > 36 || r.height > 36;
        });
        const isTitleLikeLink =
          !hasLargeImg &&
          node.anchorEl.querySelector('video, canvas, table, p, article, section') === null &&
          (linkRect.height === 0 || linkRect.height <= 64);

        if (isTitleLikeLink) {
          for (const desc of Array.from(node.anchorEl.querySelectorAll<HTMLElement>('*'))) {
            const tag = desc.tagName.toUpperCase();
            if (tag === 'IMG' || tag === 'SVG') continue;
            const descDisplay = window.getComputedStyle(desc).display;
            const isLineClamp = desc.classList.contains('cos-line-clamp-1');
            if (
              isLineClamp ||
              descDisplay === '-webkit-box' ||
              descDisplay === '-webkit-inline-box' ||
              descDisplay === 'block' ||
              descDisplay === 'flex'
            ) {
              innerInlineTargets.push(desc);
            }
          }

          const linkStyle = window.getComputedStyle(node.anchorEl);
          const hasInnerBlockTag = node.anchorEl.querySelector('div, h1, h2, h3, h4') !== null;

          if (
            linkStyle.display === 'flex' ||
            ((linkStyle.display === 'block' ||
              linkStyle.display === '-webkit-box' ||
              linkStyle.display === '-webkit-inline-box' ||
              linkStyle.display === 'inline') &&
              hasInnerBlockTag)
          ) {
            linkFixMode = 'inline-flex';
          } else if (
            linkStyle.display === 'block' ||
            linkStyle.display === '-webkit-box' ||
            linkStyle.display === '-webkit-inline-box'
          ) {
            linkFixMode = 'inline';
          } else if (
            linkStyle.display === 'inline-block' ||
            linkStyle.display === 'inline-flex'
          ) {
            const flexGrow = Number.parseFloat(linkStyle.flexGrow);
            const parentWidth = node.anchorEl.parentElement?.getBoundingClientRect().width || 0;
            if (
              (Number.isFinite(flexGrow) && flexGrow > 0) ||
              (parentWidth > 0 && linkRect.width >= parentWidth - 8)
            ) {
              linkFixMode = 'shrink';
            }
          }
        }
      }
    }

    let shouldAppendInside = node.insertMode === 'append';
    if (!shouldAppendInside && node.titleContainerEl && node.anchorEl instanceof HTMLAnchorElement) {
      const anchorParent = node.anchorEl.parentElement;
      if (anchorParent) {
        const parentStyle = window.getComputedStyle(anchorParent);
        const parentWillBeBlock = relaxedSet.has(anchorParent) && parentStyle.display === '-webkit-box';
        const isVerticalFlex =
          ((parentStyle.display === 'flex' || parentStyle.display === 'inline-flex') &&
            parentStyle.flexDirection.startsWith('column')) ||
          (parentStyle.display === '-webkit-box' && !parentWillBeBlock);
        const isGrid = parentStyle.display === 'grid' || parentStyle.display === 'inline-grid';
        if (isVerticalFlex || isGrid) {
          shouldAppendInside = true;
        }
      }
    }

    let needsAnchorOverflowVisible = false;
    if (shouldAppendInside) {
      const anchorStyle = window.getComputedStyle(node.anchorEl);
      if (anchorStyle.overflow === 'hidden' || anchorStyle.overflowY === 'hidden') {
        needsAnchorOverflowVisible = true;
      }
    }

    const mountParent = shouldAppendInside ? node.anchorEl : node.anchorEl.parentElement;
    const flip = computeAncestorFlip(mountParent, flipCache);
    const flipTransform =
      flip.flipX < 0 || flip.flipY < 0 ? `scale(${flip.flipX}, ${flip.flipY})` : null;

    plans.push({
      id,
      node,
      info,
      relaxTargets,
      innerInlineTargets,
      linkFixMode,
      shouldAppendInside,
      needsAnchorOverflowVisible,
      flipTransform,
    });
  }

  // ===== Phase 2: 集中批量写入 DOM（Write Phase，无强制回流） =====
  for (const oldEl of toRemoveOld) {
    oldEl.remove();
  }

  const sharedSheet = getSharedBadgeSheet();

  for (const plan of plans) {
    const { id, node, info } = plan;

    const host = document.createElement('span');
    host.className = BADGE_HOST_CLASS;
    host.setAttribute('data-sd-for', id);

    const shadow = host.attachShadow({ mode: 'open' });
    if (sharedSheet && 'adoptedStyleSheets' in shadow) {
      shadow.adoptedStyleSheets = [sharedSheet];
    } else {
      const style = document.createElement('style');
      style.textContent = BADGE_STYLE;
      shadow.appendChild(style);
    }

    const btn = document.createElement('span');
    btn.className = pageIsDark ? `sd-btn sd-${info.verdict} sd-dark` : `sd-btn sd-${info.verdict}`;
    btn.title = `${t('badgeTooltipPrefix')}: ${getVerdictLabel(info.verdict, info.isAd)} | ${t('badgeDomainLabel')}: ${info.domain}`;

    const labelSpan = document.createElement('span');
    labelSpan.textContent = getVerdictLabel(info.verdict, info.isAd);
    btn.appendChild(labelSpan);

    if (settings.showDomainOnBadge && info.domain) {
      const domainSpan = document.createElement('span');
      domainSpan.className = 'sd-domain';
      domainSpan.textContent = info.domain;
      btn.appendChild(domainSpan);
    }

    // 阻止点击按钮冒泡或触发外层 <a> 跳转
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    shadow.appendChild(btn);

    for (const target of plan.relaxTargets) {
      applyRelaxTitleContainer(target.el, target.displayFix);
    }

    for (const desc of plan.innerInlineTargets) {
      desc.setAttribute(LINK_INNER_INLINE_ATTR, '1');
      desc.style.setProperty('display', 'inline', 'important');
      desc.style.setProperty('height', 'auto', 'important');
      desc.style.setProperty('max-height', 'none', 'important');
      desc.style.setProperty('overflow', 'visible', 'important');
      desc.style.setProperty('-webkit-line-clamp', 'unset', 'important');
      desc.style.setProperty('white-space', 'normal', 'important');
    }

    if (plan.linkFixMode === 'inline-flex') {
      node.anchorEl.setAttribute(LINK_INLINE_ATTR, '1');
      node.anchorEl.style.setProperty('display', 'inline-flex', 'important');
      node.anchorEl.style.setProperty('align-items', 'center', 'important');
      node.anchorEl.style.setProperty('width', 'auto', 'important');
      node.anchorEl.style.setProperty('max-width', '100%', 'important');
      node.anchorEl.style.setProperty('flex', '0 1 auto', 'important');
      node.anchorEl.style.setProperty('vertical-align', 'middle', 'important');
    } else if (plan.linkFixMode === 'inline') {
      node.anchorEl.setAttribute(LINK_INLINE_ATTR, '1');
      node.anchorEl.style.setProperty('display', 'inline', 'important');
      node.anchorEl.style.setProperty('width', 'auto', 'important');
      node.anchorEl.style.setProperty('max-width', '100%', 'important');
      node.anchorEl.style.setProperty('flex', '0 1 auto', 'important');
      node.anchorEl.style.setProperty('white-space', 'normal', 'important');
    } else if (plan.linkFixMode === 'shrink') {
      node.anchorEl.setAttribute(LINK_INLINE_ATTR, '1');
      node.anchorEl.style.setProperty('width', 'auto', 'important');
      node.anchorEl.style.setProperty('max-width', '100%', 'important');
      node.anchorEl.style.setProperty('flex', '0 1 auto', 'important');
    }

    if (plan.shouldAppendInside) {
      if (plan.needsAnchorOverflowVisible) {
        node.anchorEl.setAttribute(ANCHOR_OVERFLOW_ATTR, '1');
        node.anchorEl.style.overflow = 'visible';
      }
      node.anchorEl.appendChild(host);
    } else {
      node.anchorEl.insertAdjacentElement('afterend', host);
    }

    if (plan.flipTransform) {
      host.style.transform = plan.flipTransform;
    }

    if (info.verdict === 'o') {
      node.cardEl.setAttribute(HIGHLIGHT_ATTR, 'o');
      node.cardEl.style.outline = '1.5px solid rgba(16, 185, 129, 0.45)';
      node.cardEl.style.outlineOffset = '4px';
      node.cardEl.style.borderRadius = '8px';
    }
  }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let outsideClickCleanup: (() => void) | null = null;
let outsideBindTimer: ReturnType<typeof setTimeout> | null = null;

function cleanupToastListeners(): void {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (outsideBindTimer) {
    clearTimeout(outsideBindTimer);
    outsideBindTimer = null;
  }
  if (outsideClickCleanup) {
    outsideClickCleanup();
    outsideClickCleanup = null;
  }
}

export function dismissCornerToast(): void {
  cleanupToastListeners();
  document.getElementById(TOAST_HOST_ID)?.remove();
}

export function showCornerToast(
  status: 'loading' | 'done' | 'error' | 'need_config' | 'need_unlock' | 'unsupported',
  message: string,
  callbacks: {
    onOpenOptions: () => void;
    onUnlockSubmit: (passphrase: string) => void;
    onClearBadges: () => void;
    onContributeSoftware: (software: string) => Promise<{ ok: boolean; reason?: string }>;
  },
  options?: { contributeSoftware?: string; contributeAlreadyReported?: boolean },
): void {
  cleanupToastListeners();

  let host = document.getElementById(TOAST_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = TOAST_HOST_ID;
    document.documentElement.appendChild(host);
  }

  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '';

  const style = document.createElement('style');
  style.textContent = `
    .sd-toast {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 2147483647;
      max-width: 340px;
      padding: 10px 14px;
      border-radius: 12px;
      background: #111827;
      color: #f9fafb;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 13px;
      line-height: 1.45;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
      border: 1px solid rgba(255, 255, 255, 0.12);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .sd-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .sd-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .sd-dot.loading { background: #38bdf8; animation: sd-pulse 1s infinite; }
    .sd-dot.done { background: #10b981; }
    .sd-dot.error, .sd-dot.need_config, .sd-dot.need_unlock { background: #f59e0b; }
    .sd-dot.unsupported { background: #9ca3af; }
    @keyframes sd-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.8); }
    }
    .sd-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .sd-action-btn {
      padding: 4px 10px;
      border-radius: 6px;
      border: none;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      background: #10b981;
      color: #fff;
    }
    .sd-action-btn.secondary {
      background: rgba(255, 255, 255, 0.12);
      color: #e5e7eb;
    }
    .sd-close {
      background: transparent;
      border: none;
      color: #9ca3af;
      font-size: 15px;
      cursor: pointer;
      padding: 0 2px;
      line-height: 1;
    }
    .sd-unlock-form {
      display: flex;
      gap: 6px;
    }
    .sd-unlock-input {
      flex: 1;
      padding: 5px 8px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      font-size: 12px;
      outline: none;
    }
    @media (prefers-color-scheme: light) {
      .sd-toast {
        background: #ffffff;
        color: #111827;
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14);
        border-color: rgba(17, 24, 39, 0.12);
      }
      .sd-action-btn.secondary {
        background: #f3f4f6;
        color: #374151;
      }
      .sd-close {
        color: #6b7280;
      }
      .sd-unlock-input {
        background: #f9fafb;
        color: #111827;
        border-color: #d1d5db;
      }
    }
  `;

  const box = document.createElement('div');
  box.className = 'sd-toast';

  const topRow = document.createElement('div');
  topRow.className = 'sd-row';

  const left = document.createElement('div');
  left.style.display = 'flex';
  left.style.alignItems = 'center';
  left.style.gap = '8px';

  const dot = document.createElement('span');
  dot.className = `sd-dot ${status}`;
  const text = document.createElement('span');
  text.textContent = message;

  left.appendChild(dot);
  left.appendChild(text);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'sd-close';
  closeBtn.textContent = '×';
  closeBtn.title = t('toastCloseTip');
  closeBtn.onclick = () => dismissCornerToast();

  topRow.appendChild(left);
  topRow.appendChild(closeBtn);
  box.appendChild(topRow);

  const createContributeButton = (
    software: string,
    labelKey: 'btnRequestSoftware' | 'btnSubmitSoftware',
    alreadyReported?: boolean,
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    if (alreadyReported) {
      btn.className = 'sd-action-btn secondary';
      btn.disabled = true;
      btn.style.opacity = '0.78';
      btn.style.cursor = 'default';
      btn.textContent = t('btnAlreadySubmitted', [software]);
      return btn;
    }

    btn.className = 'sd-action-btn';
    btn.textContent = t(labelKey, [software]);
    btn.title = t('btnSubmitSoftwareTip');
    btn.onclick = async () => {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      btn.disabled = true;
      btn.textContent = t('btnSubmitting');
      const res = await callbacks.onContributeSoftware(software);
      if (res.ok) {
        btn.textContent = t('btnSubmitted');
        toastTimer = setTimeout(() => {
          dismissCornerToast();
        }, 2500);
      } else if (res.reason === 'unconfigured') {
        btn.textContent = t('btnSubmitUnconfigured');
      } else if (res.reason === 'rate_limited') {
        btn.textContent = t('btnRateLimited');
      } else if (res.reason === 'cooldown') {
        btn.disabled = false;
        btn.textContent = t('btnCooldown');
      } else {
        btn.disabled = false;
        btn.textContent = t('btnSubmitFailed');
      }
    };
    return btn;
  };

  if (status === 'need_config') {
    const actions = document.createElement('div');
    actions.className = 'sd-actions';
    if (options?.contributeSoftware) {
      actions.appendChild(
        createContributeButton(
          options.contributeSoftware,
          'btnRequestSoftware',
          options.contributeAlreadyReported,
        ),
      );
    }
    const openBtn = document.createElement('button');
    openBtn.className =
      options?.contributeSoftware && !options?.contributeAlreadyReported
        ? 'sd-action-btn secondary'
        : 'sd-action-btn';
    openBtn.textContent = t('btnOpenOptions');
    openBtn.onclick = () => {
      callbacks.onOpenOptions();
      dismissCornerToast();
    };
    actions.appendChild(openBtn);
    box.appendChild(actions);
  } else if (status === 'need_unlock') {
    const form = document.createElement('form');
    form.className = 'sd-unlock-form';
    const input = document.createElement('input');
    input.type = 'password';
    input.className = 'sd-unlock-input';
    input.placeholder = t('placeholderPassphrase');
    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'sd-action-btn';
    submitBtn.textContent = t('btnUnlock');
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim()) {
        callbacks.onUnlockSubmit(input.value);
      }
    };
    form.appendChild(input);
    form.appendChild(submitBtn);
    box.appendChild(form);
    if (options?.contributeSoftware) {
      const actions = document.createElement('div');
      actions.className = 'sd-actions';
      actions.appendChild(
        createContributeButton(
          options.contributeSoftware,
          'btnRequestSoftware',
          options.contributeAlreadyReported,
        ),
      );
      box.appendChild(actions);
    }
    setTimeout(() => input.focus(), 50);
  } else if (status === 'done') {
    const actions = document.createElement('div');
    actions.className = 'sd-actions';
    if (options?.contributeSoftware) {
      actions.appendChild(
        createContributeButton(
          options.contributeSoftware,
          'btnSubmitSoftware',
          options.contributeAlreadyReported,
        ),
      );
    }
    const clearBtn = document.createElement('button');
    clearBtn.className = 'sd-action-btn secondary';
    clearBtn.textContent = t('btnClearBadges');
    clearBtn.onclick = () => {
      callbacks.onClearBadges();
      dismissCornerToast();
    };
    const optBtn = document.createElement('button');
    optBtn.className = 'sd-action-btn secondary';
    optBtn.textContent = t('btnSettings');
    optBtn.onclick = () => callbacks.onOpenOptions();
    actions.appendChild(clearBtn);
    actions.appendChild(optBtn);
    box.appendChild(actions);
  } else if (status === 'error' && options?.contributeSoftware) {
    const actions = document.createElement('div');
    actions.className = 'sd-actions';
    actions.appendChild(
      createContributeButton(
        options.contributeSoftware,
        'btnRequestSoftware',
        options.contributeAlreadyReported,
      ),
    );
    const optBtn = document.createElement('button');
    optBtn.className = 'sd-action-btn secondary';
    optBtn.textContent = t('btnSettings');
    optBtn.onclick = () => callbacks.onOpenOptions();
    actions.appendChild(optBtn);
    box.appendChild(actions);
  }

  shadow.appendChild(style);
  shadow.appendChild(box);

  const hasActionableContribute = Boolean(
    options?.contributeSoftware && !options?.contributeAlreadyReported,
  );

  if (status === 'done') {
    if (!hasActionableContribute) {
      toastTimer = setTimeout(() => {
        dismissCornerToast();
      }, 3600);
    }
  } else if (status === 'unsupported') {
    toastTimer = setTimeout(() => {
      dismissCornerToast();
    }, 3600);
  } else if (status === 'error') {
    if (!hasActionableContribute) {
      toastTimer = setTimeout(() => {
        dismissCornerToast();
      }, 6500);
    }
  }

  // 非加载态弹窗支持点击页面其他位置自动收起，避免遮挡或长时间停留
  if (status !== 'loading') {
    outsideBindTimer = setTimeout(() => {
      outsideBindTimer = null;
      const onOutsidePointerDown = (e: PointerEvent) => {
        const currentHost = document.getElementById(TOAST_HOST_ID);
        if (!currentHost) {
          cleanupToastListeners();
          return;
        }
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (
          path.includes(currentHost) ||
          (e.target instanceof Node && currentHost.contains(e.target))
        ) {
          return;
        }
        dismissCornerToast();
      };
      document.addEventListener('pointerdown', onOutsidePointerDown, true);
      outsideClickCleanup = () => {
        document.removeEventListener('pointerdown', onOutsidePointerDown, true);
      };
    }, 0);
  }
}

import { detectSearchEngine } from '../src/adapters/detect';
import { t } from '../src/core/i18n';

const FAB_HOST_ID = 'safedownload-fab-host';

declare global {
  interface Window {
    __SAFEDOWNLOAD_FAB_CLEANUP__?: () => void;
  }
}

export default defineUnlistedScript(() => {
  // 仅在搜索引擎结果页挂载，双保险校验
  if (!detectSearchEngine(window.location.href)) {
    return;
  }
  if (typeof window.__SAFEDOWNLOAD_FAB_CLEANUP__ === 'function') {
    try {
      window.__SAFEDOWNLOAD_FAB_CLEANUP__();
    } catch {
      // 忽略旧上下文失效
    }
  }
  document.getElementById(FAB_HOST_ID)?.remove();

  const host = document.createElement('div');
  host.id = FAB_HOST_ID;
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    .sd-fab-wrap {
      position: fixed;
      right: 0;
      top: 42%;
      z-index: 2147483646;
      display: flex;
      align-items: center;
      transform: translateX(calc(100% - 16px));
      transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
      opacity: 0.72;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      user-select: none;
    }
    .sd-fab-wrap:hover,
    .sd-fab-wrap.active {
      transform: translateX(0);
      opacity: 1;
    }
    .sd-fab-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px 8px 10px;
      border-radius: 999px 0 0 999px;
      background: linear-gradient(135deg, #10b981, #059669);
      color: #ffffff;
      box-shadow: -4px 4px 16px rgba(5, 150, 105, 0.28);
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-right: none;
      cursor: pointer;
    }
    .sd-fab-pill:active {
      filter: brightness(0.95);
    }
    .sd-icon {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .sd-label {
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      letter-spacing: 0.2px;
    }
    .sd-spin {
      animation: sd-rotate 0.9s linear infinite;
    }
    @keyframes sd-rotate {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  `;

  const wrap = document.createElement('div');
  wrap.className = 'sd-fab-wrap';

  const pill = document.createElement('div');
  pill.className = 'sd-fab-pill';
  pill.title = t('fabTooltip');

  const icon = document.createElement('span');
  icon.className = 'sd-icon';
  icon.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>';

  const label = document.createElement('span');
  label.className = 'sd-label';
  label.textContent = t('fabLabel');

  pill.appendChild(icon);
  pill.appendChild(label);
  wrap.appendChild(pill);
  shadow.appendChild(style);
  shadow.appendChild(wrap);

  // 恢复保存的停靠高度
  chrome.runtime
    .sendMessage({ type: 'GET_FAB_STATE' })
    .then((res: { topPercent?: number } | undefined) => {
      if (res && typeof res.topPercent === 'number') {
        const clamped = Math.min(88, Math.max(10, res.topPercent));
        wrap.style.top = `${clamped}%`;
      }
    })
    .catch(() => {});

  // 支持上下拖动调整悬浮球高度（区分拖动与点击）
  let dragging = false;
  let moved = false;
  let startY = 0;
  let startTopPx = 0;

  pill.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    moved = false;
    startY = e.clientY;
    startTopPx = wrap.getBoundingClientRect().top;
    wrap.style.transition = 'none';
  });

  const onMouseMove = (e: MouseEvent) => {
    if (!dragging) return;
    const delta = e.clientY - startY;
    if (Math.abs(delta) > 5) moved = true;
    const nextTop = Math.min(window.innerHeight - 48, Math.max(40, startTopPx + delta));
    wrap.style.top = `${nextTop}px`;
  };

  const onMouseUp = () => {
    if (!dragging) return;
    dragging = false;
    wrap.style.transition = '';
    if (moved) {
      const topPercent = Math.round((wrap.getBoundingClientRect().top / window.innerHeight) * 100);
      chrome.runtime.sendMessage({ type: 'SAVE_FAB_POSITION', topPercent }).catch(() => {});
      // 在同一次 mouseup -> click 周期结束后复位，防止后续键盘触发 click 被误拦截
      setTimeout(() => {
        moved = false;
      }, 0);
    }
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  window.__SAFEDOWNLOAD_FAB_CLEANUP__ = () => {
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    host.remove();
  };

  pill.addEventListener('click', async () => {
    if (moved) return;
    wrap.classList.add('active');
    icon.classList.add('sd-spin');
    label.textContent = t('fabLoading');

    try {
      await chrome.runtime.sendMessage({ type: 'FAB_TRIGGER_ANALYZE' });
    } finally {
      icon.classList.remove('sd-spin');
      label.textContent = t('fabLabel');
      setTimeout(() => wrap.classList.remove('active'), 1400);
    }
  });
});

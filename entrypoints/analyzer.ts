import { extractCurrentSearchPage } from '../src/adapters';
import { ExtractedNode } from '../src/adapters/google';
import { AnalyzerCommand, PageExtractPayload } from '../src/types';
import {
  clearAllBadges,
  dismissCornerToast,
  hasRenderedBadges,
  renderVerdictBadges,
  showCornerToast,
} from '../src/ui/badge';

declare global {
  interface Window {
    __SAFEDOWNLOAD_ANALYZER_CLEANUP__?: () => void;
    __SAFEDOWNLOAD_NODE_MAP__?: Map<string, ExtractedNode>;
  }
}

export default defineUnlistedScript(() => {
  if (typeof window.__SAFEDOWNLOAD_ANALYZER_CLEANUP__ === 'function') {
    try {
      window.__SAFEDOWNLOAD_ANALYZER_CLEANUP__();
    } catch {
      // 旧扩展上下文已失效时忽略
    }
  }
  window.__SAFEDOWNLOAD_NODE_MAP__ = new Map<string, ExtractedNode>();

  const toastCallbacks = {
    onOpenOptions: () => {
      chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }).catch(() => {});
    },
    onUnlockSubmit: (passphrase: string) => {
      chrome.runtime
        .sendMessage({ type: 'UNLOCK_AND_RETRY', passphrase })
        .catch(() => {});
    },
    onClearBadges: () => {
      clearAllBadges();
    },
    onContributeSoftware: async (
      software: string,
    ): Promise<{ ok: boolean; reason?: string }> => {
      try {
        const res = (await chrome.runtime.sendMessage({
          type: 'CONTRIBUTE_SOFTWARE',
          software,
        })) as { ok?: boolean; reason?: string } | undefined;
        return { ok: Boolean(res?.ok), reason: res?.reason };
      } catch {
        return { ok: false, reason: 'failed' };
      }
    },
  };

  const onMessage = (
    message: AnalyzerCommand,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return;
    }

    if (message.type === 'SD_PING') {
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'SD_CHECK_HAS_BADGES') {
      sendResponse({ hasBadges: hasRenderedBadges() });
      return;
    }

    if (message.type === 'SD_CLEAR_ALL') {
      clearAllBadges();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'SD_EXTRACT_PAGE') {
      const extracted = extractCurrentSearchPage();
      if (!extracted) {
        sendResponse({ ok: false, reason: 'unsupported' });
        return;
      }

      const nodeMap = new Map<string, ExtractedNode>();
      for (const node of extracted.nodes) {
        nodeMap.set(node.candidate.id, node);
      }
      window.__SAFEDOWNLOAD_NODE_MAP__ = nodeMap;

      const payload: PageExtractPayload = {
        engine: extracted.engine,
        query: extracted.query,
        pageUrl: window.location.href,
        items: extracted.nodes.map((n) => n.candidate),
      };
      sendResponse({ ok: true, payload });
      return;
    }

    if (message.type === 'SD_RENDER_VERDICTS') {
      const nodeMap = window.__SAFEDOWNLOAD_NODE_MAP__ || new Map<string, ExtractedNode>();
      renderVerdictBadges(nodeMap, message.verdicts, message.settings);
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'SD_RENDER_STATUS') {
      showCornerToast(message.status, message.message, toastCallbacks, {
        contributeSoftware: message.contributeSoftware,
        contributeAlreadyReported: message.contributeAlreadyReported,
      });
      sendResponse({ ok: true });
    }
  };

  chrome.runtime.onMessage.addListener(onMessage);
  window.__SAFEDOWNLOAD_ANALYZER_CLEANUP__ = () => {
    chrome.runtime.onMessage.removeListener(onMessage);
    dismissCornerToast();
  };
});

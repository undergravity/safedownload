import { CLOUD_CONFIG } from '../../src/config/cloud';
import { submitUserFeedback } from '../../src/core/contribute';
import {
  clearAllStoredKeys,
  getDecryptedProviderKey,
  getVaultStatus,
  lockVaultSession,
  removeProviderApiKey,
  saveProviderApiKey,
  switchVaultMode,
  unlockVaultWithPassphrase,
} from '../../src/core/crypto';
import { getNormalizedLang, t } from '../../src/core/i18n';
import {
  extractOriginPattern,
  testLlmConnection,
  validateApiBaseUrl,
} from '../../src/core/llm';
import {
  clearLearnedRules,
  clearRemoteRulesCache,
  getRulesSummary,
  refreshRemoteRules,
  resolveRemoteRulesUrl,
} from '../../src/core/rules-store';
import { getSettings, saveSettings } from '../../src/core/storage';
import {
  AppSettings,
  ProviderConfig,
  SEARCH_ENGINE_ORIGINS,
  SecretMode,
  ThinkingMode,
  VaultStatus,
} from '../../src/types';

function getPresets(): Record<
  string,
  { name: string; baseUrl: string; model: string; thinkingMode: ThinkingMode }
> {
  return {
    deepseek: {
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingMode: 'none',
    },
    qwen: {
      name: t('optPresetQwen'),
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-turbo',
      thinkingMode: 'qwen_disable_thinking',
    },
    openai: {
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      thinkingMode: 'none',
    },
    siliconflow: {
      name: t('optPresetSiliconflow'),
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      thinkingMode: 'none',
    },
    openrouter: {
      name: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      thinkingMode: 'none',
    },
    ollama: {
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5:7b',
      thinkingMode: 'none',
    },
  };
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

const providerListEl = $('providerList');
const addProviderBtn = $('addProviderBtn') as HTMLButtonElement;
const enableProviderFallbackEl = $('enableProviderFallback') as HTMLInputElement;

const editorEl = $('providerEditor');
const editorTitleEl = $('editorTitle');
const closeEditorBtn = $('closeEditorBtn') as HTMLButtonElement;
const cancelEditorBtn = $('cancelEditorBtn') as HTMLButtonElement;
const saveProviderBtn = $('saveProviderBtn') as HTMLButtonElement;
const deleteKeyBtn = $('deleteKeyBtn') as HTMLButtonElement;
const editorStatusEl = $('editorStatus');

const edNameEl = $('edName') as HTMLInputElement;
const edModelEl = $('edModel') as HTMLInputElement;
const edBaseUrlEl = $('edBaseUrl') as HTMLInputElement;
const edApiKeyEl = $('edApiKey') as HTMLInputElement;
const edThinkingModeEl = $('edThinkingMode') as HTMLSelectElement;
const edTimeoutMsEl = $('edTimeoutMs') as HTMLInputElement;
const edCustomExtraWrap = $('edCustomExtraWrap');
const edCustomExtraJsonEl = $('edCustomExtraJson') as HTMLInputElement;
const edUseJsonFormatEl = $('edUseJsonFormat') as HTMLInputElement;

const langBadgeEl = $('langBadge');
const rulesSummaryTextEl = $('rulesSummaryText');
const rulesUpdatedTextEl = $('rulesUpdatedText');
const updateRulesBtn = $('updateRulesBtn') as HTMLButtonElement;
const clearRemoteRulesBtn = $('clearRemoteRulesBtn') as HTMLButtonElement;
const clearLearnedRulesBtn = $('clearLearnedRulesBtn') as HTMLButtonElement;
const rulesStatusMsgEl = $('rulesStatusMsg');

const skipLlmEl = $('skipLlmWhenLocalFoundOfficial') as HTMLInputElement;
const enableFloatingBallEl = $('enableFloatingBall') as HTMLInputElement;
const showDomainOnBadgeEl = $('showDomainOnBadge') as HTMLInputElement;
const showThirdPartyBadgeEl = $('showThirdPartyBadge') as HTMLInputElement;
const prefStatusMsgEl = $('prefStatusMsg');

const feedbackContentInputEl = $('feedbackContentInput') as HTMLTextAreaElement;
const submitFeedbackBtn = $('submitFeedbackBtn') as HTMLButtonElement;
const copyFeedbackBtn = $('copyFeedbackBtn') as HTMLButtonElement;
const feedbackStatusMsgEl = $('feedbackStatusMsg');

const vaultMiniBadgeEl = $('vaultMiniBadge');
const vaultModeSelectEl = $('vaultModeSelect') as HTMLSelectElement;
const vaultPassphraseWrap = $('vaultPassphraseWrap');
const vaultPassphraseInputEl = $('vaultPassphraseInput') as HTMLInputElement;
const applyVaultModeBtn = $('applyVaultModeBtn') as HTMLButtonElement;
const unlockVaultBtn = $('unlockVaultBtn') as HTMLButtonElement;
const lockVaultBtn = $('lockVaultBtn') as HTMLButtonElement;
const clearAllKeysBtn = $('clearAllKeysBtn') as HTMLButtonElement;
const vaultStatusMsgEl = $('vaultStatusMsg');

let currentSettings: AppSettings;
let currentVault: VaultStatus;
let editingProviderId: string | null = null;

function setStatus(el: HTMLElement, text: string, kind: 'ok' | 'err' | 'muted' = 'muted') {
  el.textContent = text;
  el.className = `status-text${kind === 'muted' ? '' : ` ${kind}`}`;
}

async function ensureOriginPermission(urlStr: string): Promise<boolean> {
  const originPattern = extractOriginPattern(urlStr);
  if (!originPattern) return false;
  const already = await chrome.permissions.contains({ origins: [originPattern] });
  if (already) return true;
  return chrome.permissions.request({ origins: [originPattern] });
}

function applyAllI18n() {
  document.documentElement.lang = getNormalizedLang();
  document.title = t('optTitle');

  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });

  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.placeholder = t(key);
  });

  const brandSub = document.getElementById('brandSub');
  if (brandSub) {
    brandSub.classList.toggle('hidden', t('optBrandTitle') === 'SafeDownload');
  }
}

function renderProviderList() {
  providerListEl.innerHTML = '';

  for (const p of currentSettings.providers) {
    const isActive = p.id === currentSettings.activeProviderId;
    const masked = currentVault.maskedKeys[p.id];

    const row = document.createElement('div');
    row.className = `provider-item${isActive ? ' active' : ''}`;

    const main = document.createElement('div');
    main.className = 'provider-main';

    const left = document.createElement('label');
    left.className = 'provider-left';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'activeProvider';
    radio.checked = isActive;
    radio.addEventListener('change', async () => {
      currentSettings = await saveSettings({ activeProviderId: p.id });
      renderProviderList();
    });

    const meta = document.createElement('div');
    meta.className = 'provider-meta';

    const titleLine = document.createElement('div');
    titleLine.className = 'provider-title';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = p.name || t('optUnnamedProvider');
    const keyPill = document.createElement('span');
    keyPill.className = masked ? 'pill' : 'pill warn';
    keyPill.textContent = masked ? masked : t('optNoKey');
    titleLine.appendChild(nameSpan);
    titleLine.appendChild(keyPill);

    const subLine = document.createElement('div');
    subLine.className = 'provider-sub';
    subLine.textContent = `${p.model} · ${p.baseUrl}`;

    meta.appendChild(titleLine);
    meta.appendChild(subLine);
    left.appendChild(radio);
    left.appendChild(meta);

    const ops = document.createElement('div');
    ops.className = 'provider-ops';

    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn secondary xs';
    testBtn.textContent = t('optTest');

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn secondary xs';
    editBtn.textContent = t('optEdit');

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn danger xs';
    delBtn.textContent = t('optDelete');
    // 仅剩 1 条服务商且未填 Key 时才禁用；只要填了 Key 即可点击删除其 API Key
    delBtn.disabled = currentSettings.providers.length <= 1 && !masked;

    const testMsg = document.createElement('div');
    testMsg.className = 'provider-test-msg status-text hidden';

    testBtn.addEventListener('click', async () => {
      testMsg.classList.remove('hidden');
      const urlCheck = validateApiBaseUrl(p.baseUrl);
      if (!urlCheck.ok) {
        setStatus(testMsg, urlCheck.error, 'err');
        return;
      }
      const granted = await ensureOriginPermission(p.baseUrl);
      if (!granted) {
        setStatus(testMsg, t('optErrNoPermission'), 'err');
        return;
      }
      const keyRes = await getDecryptedProviderKey(p.id);
      if (keyRes.status === 'locked') {
        setStatus(testMsg, t('optErrVaultLocked'), 'err');
        return;
      }
      if (keyRes.status !== 'ok' || !keyRes.apiKey) {
        setStatus(testMsg, t('optErrProviderNoKey'), 'err');
        return;
      }
      testBtn.disabled = true;
      setStatus(testMsg, t('optTesting'), 'muted');
      try {
        const res = await testLlmConnection(p, keyRes.apiKey);
        setStatus(testMsg, res.message, res.ok ? 'ok' : 'err');
      } finally {
        testBtn.disabled = false;
      }
    });

    editBtn.addEventListener('click', () => openEditor(p));

    delBtn.addEventListener('click', async () => {
      const removedOrigin = extractOriginPattern(p.baseUrl);
      if (currentSettings.providers.length <= 1) {
        // 仅剩 1 条默认服务商时，点击“删除”直接清空该服务商的 API Key 并回收对应域名权限
        if (!currentVault.maskedKeys[p.id]) return;
        currentVault = await removeProviderApiKey(p.id);
        if (removedOrigin) {
          chrome.permissions.remove({ origins: [removedOrigin] }).catch(() => {});
        }
        if (editingProviderId === p.id) {
          deleteKeyBtn.classList.add('hidden');
          setStatus(editorStatusEl, t('optKeyCleared'), 'ok');
        }
        renderProviderList();
        renderVaultStatus();
        return;
      }

      const nextProviders = currentSettings.providers.filter((item) => item.id !== p.id);
      currentSettings = await saveSettings({
        providers: nextProviders,
        activeProviderId:
          currentSettings.activeProviderId === p.id
            ? nextProviders[0].id
            : currentSettings.activeProviderId,
      });
      currentVault = await removeProviderApiKey(p.id);
      // 若无其他 Provider 复用该接口域名，主动回收可选 Host 权限
      if (
        removedOrigin &&
        !nextProviders.some((item) => extractOriginPattern(item.baseUrl) === removedOrigin)
      ) {
        chrome.permissions.remove({ origins: [removedOrigin] }).catch(() => {});
      }
      if (editingProviderId === p.id) closeEditor();
      renderProviderList();
      renderVaultStatus();
    });

    ops.appendChild(testBtn);
    ops.appendChild(editBtn);
    ops.appendChild(delBtn);

    main.appendChild(left);
    main.appendChild(ops);
    row.appendChild(main);
    row.appendChild(testMsg);
    providerListEl.appendChild(row);
  }
}

function openEditor(provider?: ProviderConfig) {
  editingProviderId = provider ? provider.id : null;
  editorTitleEl.textContent = provider
    ? t('optEditProviderTitle', [provider.name])
    : t('optNewProviderTitle');

  edNameEl.value = provider?.name || '';
  edModelEl.value = provider?.model || '';
  edBaseUrlEl.value = provider?.baseUrl || '';
  edApiKeyEl.value = '';
  edThinkingModeEl.value = provider?.thinkingMode || 'none';
  edTimeoutMsEl.value = String(provider?.timeoutMs || 15000);
  edCustomExtraJsonEl.value = provider?.customExtraJson || '';
  edUseJsonFormatEl.checked = provider ? provider.useJsonResponseFormat : true;
  edCustomExtraWrap.classList.toggle('hidden', edThinkingModeEl.value !== 'custom');
  deleteKeyBtn.classList.toggle('hidden', !(provider && currentVault.maskedKeys[provider.id]));

  setStatus(editorStatusEl, '', 'muted');
  editorEl.classList.remove('hidden');
  edNameEl.focus();
}

function closeEditor() {
  editingProviderId = null;
  edApiKeyEl.value = '';
  deleteKeyBtn.classList.add('hidden');
  editorEl.classList.add('hidden');
}

function renderVaultStatus() {
  vaultModeSelectEl.value = currentVault.mode;
  vaultPassphraseWrap.classList.toggle('hidden', currentVault.mode !== 'passphrase');

  if (currentVault.mode === 'passphrase') {
    vaultMiniBadgeEl.textContent = currentVault.isUnlocked
      ? t('optVaultBadgeUnlocked')
      : t('optVaultBadgeLocked');
    vaultMiniBadgeEl.className = currentVault.isUnlocked ? 'pill' : 'pill warn';
    unlockVaultBtn.classList.toggle('hidden', currentVault.isUnlocked);
    lockVaultBtn.classList.toggle('hidden', !currentVault.isUnlocked);
  } else {
    vaultMiniBadgeEl.textContent = 'AES-GCM-256';
    vaultMiniBadgeEl.className = 'pill';
    unlockVaultBtn.classList.add('hidden');
    lockVaultBtn.classList.add('hidden');
  }
}

async function renderRulesSummary() {
  const summary = await getRulesSummary();
  langBadgeEl.textContent = t('optLangBadge', [summary.lang]);
  rulesSummaryTextEl.textContent = t('optRulesSummary', [
    String(summary.builtinCount),
    String(summary.remoteCount),
    String(summary.learnedCount),
  ]);
  clearLearnedRulesBtn.classList.toggle('hidden', summary.learnedCount === 0);

  if (summary.remoteUpdatedAt) {
    const dt = new Date(summary.remoteUpdatedAt).toLocaleString();
    rulesUpdatedTextEl.textContent = t('optRulesUpdatedAt', [summary.remoteLang || summary.lang, dt]);
    clearRemoteRulesBtn.classList.remove('hidden');
  } else {
    rulesUpdatedTextEl.textContent = t('optRulesNotFetched');
    clearRemoteRulesBtn.classList.add('hidden');
  }
}

async function init() {
  applyAllI18n();
  currentSettings = await getSettings();
  currentVault = await getVaultStatus();

  enableProviderFallbackEl.checked = currentSettings.enableProviderFallback;
  skipLlmEl.checked = currentSettings.skipLlmWhenLocalFoundOfficial;
  enableFloatingBallEl.checked = currentSettings.enableFloatingBall;
  showDomainOnBadgeEl.checked = currentSettings.showDomainOnBadge;
  showThirdPartyBadgeEl.checked = currentSettings.showThirdPartyBadge;

  renderProviderList();
  renderVaultStatus();
  await renderRulesSummary();
}

// Provider events
addProviderBtn.addEventListener('click', () => openEditor());
closeEditorBtn.addEventListener('click', closeEditor);
cancelEditorBtn.addEventListener('click', closeEditor);

deleteKeyBtn.addEventListener('click', async () => {
  if (!editingProviderId) return;
  currentVault = await removeProviderApiKey(editingProviderId);
  edApiKeyEl.value = '';
  deleteKeyBtn.classList.add('hidden');
  renderProviderList();
  renderVaultStatus();
  setStatus(editorStatusEl, t('optKeyCleared'), 'ok');
});

edThinkingModeEl.addEventListener('change', () => {
  edCustomExtraWrap.classList.toggle('hidden', edThinkingModeEl.value !== 'custom');
});

document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const presets = getPresets();
    const preset = presets[btn.dataset.preset || ''];
    if (!preset) return;
    edNameEl.value = preset.name;
    edBaseUrlEl.value = preset.baseUrl;
    edModelEl.value = preset.model;
    edThinkingModeEl.value = preset.thinkingMode;
    edCustomExtraWrap.classList.toggle('hidden', preset.thinkingMode !== 'custom');
  });
});

saveProviderBtn.addEventListener('click', async () => {
  const name = edNameEl.value.trim() || t('optCustomProvider');
  const baseUrl = edBaseUrlEl.value.trim();
  const model = edModelEl.value.trim();
  const rawKey = edApiKeyEl.value.trim();
  const thinkingMode = edThinkingModeEl.value as ThinkingMode;
  const customExtraJson = edCustomExtraJsonEl.value.trim();

  if (!baseUrl || !model) {
    setStatus(editorStatusEl, t('optErrEmptyBaseOrModel'), 'err');
    return;
  }
  const urlCheck = validateApiBaseUrl(baseUrl);
  if (!urlCheck.ok) {
    setStatus(editorStatusEl, urlCheck.error, 'err');
    return;
  }
  if (thinkingMode === 'custom' && customExtraJson) {
    try {
      JSON.parse(customExtraJson);
    } catch {
      setStatus(editorStatusEl, t('optErrInvalidExtraJson'), 'err');
      return;
    }
  }

  await ensureOriginPermission(baseUrl);

  const id = editingProviderId || `p-${Date.now().toString(36)}`;
  const nextConfig: ProviderConfig = {
    id,
    name,
    baseUrl,
    model,
    thinkingMode,
    customExtraJson,
    useJsonResponseFormat: edUseJsonFormatEl.checked,
    timeoutMs: Math.max(3000, Number(edTimeoutMsEl.value) || 15000),
  };

  try {
    saveProviderBtn.disabled = true;
    if (rawKey) {
      currentVault = await saveProviderApiKey(id, rawKey);
    }

    const exists = currentSettings.providers.some((p) => p.id === id);
    const nextProviders = exists
      ? currentSettings.providers.map((p) => (p.id === id ? nextConfig : p))
      : [...currentSettings.providers, nextConfig];

    currentSettings = await saveSettings({
      providers: nextProviders,
      activeProviderId: exists ? currentSettings.activeProviderId : id,
    });

    closeEditor();
    renderProviderList();
    renderVaultStatus();
  } catch (err) {
    setStatus(editorStatusEl, err instanceof Error ? err.message : t('optErrSaveFailed'), 'err');
  } finally {
    saveProviderBtn.disabled = false;
  }
});

enableProviderFallbackEl.addEventListener('change', async () => {
  currentSettings = await saveSettings({
    enableProviderFallback: enableProviderFallbackEl.checked,
  });
});

// Remote cache events
updateRulesBtn.addEventListener('click', async () => {
  const tpl = CLOUD_CONFIG.remoteRulesUrlTemplate.trim();
  if (!tpl) {
    const summary = await getRulesSummary();
    setStatus(rulesStatusMsgEl, t('optRulesComingSoon', [String(summary.builtinCount)]), 'muted');
    return;
  }

  const targetUrl = resolveRemoteRulesUrl(tpl, getNormalizedLang());
  const granted = await ensureOriginPermission(targetUrl);
  if (!granted) {
    setStatus(rulesStatusMsgEl, t('optErrNoPermission'), 'err');
    return;
  }

  updateRulesBtn.disabled = true;
  setStatus(rulesStatusMsgEl, t('optRulesFetching'), 'muted');
  try {
    const cache = await refreshRemoteRules(tpl);
    await renderRulesSummary();
    setStatus(
      rulesStatusMsgEl,
      t('optRulesUpdatedOk', [String(cache.rules.length), cache.lang]),
      'ok',
    );
  } catch (err) {
    setStatus(rulesStatusMsgEl, err instanceof Error ? err.message : t('optRulesUpdateFailed'), 'err');
  } finally {
    updateRulesBtn.disabled = false;
  }
});

clearRemoteRulesBtn.addEventListener('click', async () => {
  await clearRemoteRulesCache();
  await renderRulesSummary();
  const summary = await getRulesSummary();
  setStatus(rulesStatusMsgEl, t('optRulesCleared', [String(summary.builtinCount)]), 'ok');
});

clearLearnedRulesBtn.addEventListener('click', async () => {
  await clearLearnedRules();
  await renderRulesSummary();
  setStatus(rulesStatusMsgEl, t('optLearnedCleared'), 'ok');
});

// Preference toggles
enableFloatingBallEl.addEventListener('change', async () => {
  const wantEnable = enableFloatingBallEl.checked;
  if (wantEnable) {
    const granted = await chrome.permissions.request({
      origins: [...SEARCH_ENGINE_ORIGINS],
    });
    if (!granted) {
      enableFloatingBallEl.checked = false;
      setStatus(prefStatusMsgEl, t('optFabNoPerm'), 'err');
      return;
    }
  }
  currentSettings = await saveSettings({ enableFloatingBall: wantEnable });
  await chrome.runtime.sendMessage({
    type: 'SYNC_FAB_REGISTRATION',
    enabled: wantEnable,
  });
  if (!wantEnable) {
    // 关闭悬浮球时主动回收搜索页可选权限，保持最小权限面
    chrome.permissions.remove({ origins: [...SEARCH_ENGINE_ORIGINS] }).catch(() => {});
  }
  setStatus(prefStatusMsgEl, wantEnable ? t('optFabEnabled') : t('optFabDisabled'), 'ok');
});

const bindToggle = (
  el: HTMLInputElement,
  key: 'skipLlmWhenLocalFoundOfficial' | 'showDomainOnBadge' | 'showThirdPartyBadge',
) => {
  el.addEventListener('change', async () => {
    currentSettings = await saveSettings({ [key]: el.checked });
    setStatus(prefStatusMsgEl, t('optSaved'), 'ok');
  });
};

bindToggle(skipLlmEl, 'skipLlmWhenLocalFoundOfficial');
bindToggle(showDomainOnBadgeEl, 'showDomainOnBadge');
bindToggle(showThirdPartyBadgeEl, 'showThirdPartyBadge');

// Feedback (text-only)
copyFeedbackBtn.addEventListener('click', async () => {
  const text = feedbackContentInputEl.value.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(feedbackStatusMsgEl, t('optFeedbackCopied'), 'ok');
  } catch {
    setStatus(feedbackStatusMsgEl, t('optFeedbackCopyFailed'), 'err');
  }
});

submitFeedbackBtn.addEventListener('click', async () => {
  const content = feedbackContentInputEl.value.trim();
  if (content.length < 4 || content.length > 400) {
    setStatus(feedbackStatusMsgEl, t('optFeedbackInvalidLen'), 'err');
    return;
  }

  const fbEndpoint = CLOUD_CONFIG.feedbackEndpoint.trim();
  if (fbEndpoint) {
    if (!(await ensureOriginPermission(fbEndpoint))) {
      setStatus(feedbackStatusMsgEl, t('optErrNoPermission'), 'err');
      return;
    }
    submitFeedbackBtn.disabled = true;
    try {
      const res = await submitUserFeedback(content);
      if (res.ok) {
        feedbackContentInputEl.value = '';
        copyFeedbackBtn.classList.add('hidden');
        setStatus(feedbackStatusMsgEl, t('optFeedbackOk'), 'ok');
      } else if (res.reason === 'rate_limited') {
        setStatus(feedbackStatusMsgEl, t('optFeedbackRateLimited'), 'err');
      } else if (res.reason === 'cooldown') {
        setStatus(feedbackStatusMsgEl, t('optFeedbackCooldown'), 'err');
      } else {
        setStatus(feedbackStatusMsgEl, t('optFeedbackFailed'), 'err');
      }
    } finally {
      submitFeedbackBtn.disabled = false;
    }
    return;
  }

  const issuesUrl = CLOUD_CONFIG.githubIssuesUrl.trim();
  if (issuesUrl && /^https?:\/\//i.test(issuesUrl)) {
    const sep = issuesUrl.includes('?') ? '&' : '?';
    const targetUrl = `${issuesUrl}${sep}title=${encodeURIComponent('[SafeDownload Feedback]')}&body=${encodeURIComponent(content)}`;
    await chrome.tabs.create({ url: targetUrl });
    setStatus(feedbackStatusMsgEl, t('optFeedbackGithubOpened'), 'ok');
    return;
  }

  copyFeedbackBtn.classList.remove('hidden');
  setStatus(feedbackStatusMsgEl, t('optFeedbackComingSoon'), 'muted');
});

// Vault encryption mode
vaultModeSelectEl.addEventListener('change', () => {
  vaultPassphraseWrap.classList.toggle('hidden', vaultModeSelectEl.value !== 'passphrase');
});

applyVaultModeBtn.addEventListener('click', async () => {
  const targetMode = vaultModeSelectEl.value as SecretMode;
  const pwd = vaultPassphraseInputEl.value;
  try {
    applyVaultModeBtn.disabled = true;
    currentVault = await switchVaultMode(targetMode, pwd);
    vaultPassphraseInputEl.value = '';
    renderVaultStatus();
    setStatus(
      vaultStatusMsgEl,
      targetMode === 'passphrase' ? t('optVaultSwitchedPass') : t('optVaultSwitchedDevice'),
      'ok',
    );
  } catch (err) {
    setStatus(vaultStatusMsgEl, err instanceof Error ? err.message : t('optSwitchFailed'), 'err');
  } finally {
    applyVaultModeBtn.disabled = false;
  }
});

unlockVaultBtn.addEventListener('click', async () => {
  const pwd = vaultPassphraseInputEl.value;
  if (!pwd) {
    setStatus(vaultStatusMsgEl, t('optVaultEnterPass'), 'err');
    return;
  }
  const ok = await unlockVaultWithPassphrase(pwd);
  if (!ok) {
    setStatus(vaultStatusMsgEl, t('toastWrongPassphrase'), 'err');
    return;
  }
  vaultPassphraseInputEl.value = '';
  currentVault = await getVaultStatus();
  renderVaultStatus();
  setStatus(vaultStatusMsgEl, t('optVaultUnlockedOk'), 'ok');
});

lockVaultBtn.addEventListener('click', async () => {
  await lockVaultSession();
  currentVault = await getVaultStatus();
  renderVaultStatus();
  setStatus(vaultStatusMsgEl, t('optVaultLockedOk'), 'ok');
});

clearAllKeysBtn.addEventListener('click', async () => {
  await clearAllStoredKeys();
  currentVault = await getVaultStatus();
  renderProviderList();
  renderVaultStatus();
  setStatus(vaultStatusMsgEl, t('optVaultClearedOk'), 'ok');
});

init();

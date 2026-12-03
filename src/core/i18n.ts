import { FALLBACK_MESSAGES, FallbackLocale } from './i18n-fallback';

function applySubstitutions(template: string, substitutions?: string | string[]): string {
  if (!substitutions) return template;
  const args = Array.isArray(substitutions) ? substitutions : [substitutions];
  return template.replace(/\$(\d+)/g, (_match, numStr: string) => {
    const idx = Number(numStr) - 1;
    return idx >= 0 && idx < args.length ? args[idx] : '';
  });
}

/**
 * 将浏览器 UI 语言规范化为缓存分表键：zh-CN / zh-TW / en / ja / ko 等
 */
export function getNormalizedLang(): string {
  let raw = 'en';
  try {
    raw = chrome?.i18n?.getUILanguage?.() || navigator.language || 'en';
  } catch {
    raw = 'en';
  }

  const lower = raw.toLowerCase().replace('_', '-');
  if (lower.startsWith('zh-tw') || lower.startsWith('zh-hk') || lower.startsWith('zh-hant')) {
    return 'zh-TW';
  }
  if (lower.startsWith('zh')) {
    return 'zh-CN';
  }
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('ko')) return 'ko';
  if (lower.startsWith('de')) return 'de';
  if (lower.startsWith('fr')) return 'fr';
  if (lower.startsWith('es')) return 'es';
  return 'en';
}

export function t(key: string, substitutions?: string | string[]): string {
  try {
    const msg = chrome?.i18n?.getMessage(key, substitutions);
    if (msg) return msg;
  } catch {
    // 忽略非扩展上下文回退
  }

  const lang = getNormalizedLang();
  const localeKey: FallbackLocale =
    lang === 'zh-CN' || lang === 'zh-TW' ? lang : 'en';
  const template =
    FALLBACK_MESSAGES[localeKey][key] ?? FALLBACK_MESSAGES.en[key];
  if (template) {
    return applySubstitutions(template, substitutions);
  }
  return key;
}

export function isZhLocale(): boolean {
  return getNormalizedLang().startsWith('zh');
}

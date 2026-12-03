import { parse } from 'tldts';

/**
 * 托管平台 / 官方应用商店域名：需要保留前 2 级路径，以便区分真官方仓库与伪造仓库
 */
const MULTI_TENANT_HOSTS = new Set([
  'github.com',
  'gitlab.com',
  'gitee.com',
  'sourceforge.net',
  'apps.microsoft.com',
  'apps.apple.com',
  'play.google.com',
  'chromewebstore.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
  'npmjs.com',
  'pypi.org',
  'hub.docker.com',
  'store.steampowered.com',
]);

export interface ParsedDomainInfo {
  normalizedUrl: string;
  host: string;
  rootDomain: string;
  displayTarget: string;
  isPunycode: boolean;
}

export function parseDomainInfo(rawUrl: string): ParsedDomainInfo | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }

    const host = url.hostname.toLowerCase();
    const parsed = parse(host, { allowPrivateDomains: true });
    const rootDomain = (parsed.domain || host).toLowerCase();
    const isPunycode = host.split('.').some((part) => part.startsWith('xn--'));

    let displayTarget = host;
    if (MULTI_TENANT_HOSTS.has(host) || MULTI_TENANT_HOSTS.has(rootDomain)) {
      const segments = url.pathname
        .split('/')
        .filter(Boolean)
        .slice(0, 2);
      if (segments.length > 0) {
        displayTarget = `${host}/${segments.join('/')}`;
      }
    }

    return {
      normalizedUrl: url.href,
      host,
      rootDomain,
      displayTarget: displayTarget.slice(0, 90),
      isPunycode,
    };
  } catch {
    return null;
  }
}

export function isOfficialRepoHost(hostOrTarget: string): boolean {
  const lower = hostOrTarget.toLowerCase();
  const hostOnly = lower.split('/')[0];
  return MULTI_TENANT_HOSTS.has(hostOnly);
}

import { SearchEngine } from '../types';

export function detectSearchEngine(urlStr: string): SearchEngine | null {
  try {
    const url = new URL(urlStr);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();

    if (/^(www\.)?google\.[a-z.]+$/.test(host) && path.startsWith('/search')) {
      return 'google';
    }

    if ((host === 'www.bing.com' || host === 'cn.bing.com') && path.startsWith('/search')) {
      return 'bing';
    }

    if (host === 'www.baidu.com' && (path === '/s' || path.startsWith('/s/'))) {
      return 'baidu';
    }

    if (
      (host === 'duckduckgo.com' || host === 'www.duckduckgo.com') &&
      Boolean(url.searchParams.get('q'))
    ) {
      return 'duckduckgo';
    }

    return null;
  } catch {
    return null;
  }
}

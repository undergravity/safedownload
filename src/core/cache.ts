import { LlmCompactResponse } from '../types';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 分钟
const MAX_CACHE_ENTRIES = 100;

interface CacheEntry {
  value: LlmCompactResponse;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();

export function buildQueryCacheKey(
  query: string,
  targets: Array<{ id: string; displayTarget: string; isAd: boolean }>,
): string {
  const normalizedQuery = query.trim().toLowerCase();
  const signature = targets
    .map((t) => `${t.id}:${t.displayTarget}:${t.isAd ? 1 : 0}`)
    .join('|');
  return `${normalizedQuery}::${signature}`;
}

export function getCachedLlmResult(key: string): LlmCompactResponse | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  // 刷新访问顺序，保持标准 O(1) LRU 淘汰
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.value;
}

export function setCachedLlmResult(key: string, value: LlmCompactResponse): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

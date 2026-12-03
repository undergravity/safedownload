import { SearchEngine } from '../types';
import { extractBaiduResults } from './baidu';
import { extractBingResults } from './bing';
import { detectSearchEngine } from './detect';
import { extractDuckDuckGoResults } from './duckduckgo';
import { ExtractedNode, extractGoogleResults } from './google';

export { detectSearchEngine };

export function extractCurrentSearchPage(): {
  engine: SearchEngine;
  query: string;
  nodes: ExtractedNode[];
} | null {
  const engine = detectSearchEngine(window.location.href);
  if (!engine) return null;

  if (engine === 'google') {
    const { query, nodes } = extractGoogleResults();
    return { engine, query, nodes };
  }
  if (engine === 'bing') {
    const { query, nodes } = extractBingResults();
    return { engine, query, nodes };
  }
  if (engine === 'duckduckgo') {
    const { query, nodes } = extractDuckDuckGoResults();
    return { engine, query, nodes };
  }
  const { query, nodes } = extractBaiduResults();
  return { engine, query, nodes };
}

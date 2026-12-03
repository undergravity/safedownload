import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const localeMap = [
  ['en', 'en'],
  ['zh_CN', 'zh-CN'],
  ['zh_TW', 'zh-TW'],
];

const dict = {};
const keyLists = [];

for (const [dirName, keyName] of localeMap) {
  const filePath = join(root, 'public', '_locales', dirName, 'messages.json');
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  const flat = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (!v || typeof v.message !== 'string') {
      throw new Error(`Invalid message entry ${dirName}:${k}`);
    }
    flat[k] = v.message;
  }
  dict[keyName] = flat;
  keyLists.push(Object.keys(flat).sort());
}

if (
  JSON.stringify(keyLists[0]) !== JSON.stringify(keyLists[1]) ||
  JSON.stringify(keyLists[1]) !== JSON.stringify(keyLists[2])
) {
  throw new Error('Locale keys mismatch between en / zh_CN / zh_TW');
}

const outPath = join(root, 'src', 'core', 'i18n-fallback.ts');
const content = `// Auto-generated from public/_locales/*/messages.json via scripts/sync-i18n-fallback.mjs\nexport type FallbackLocale = 'en' | 'zh-CN' | 'zh-TW';\n\nexport const FALLBACK_MESSAGES: Record<FallbackLocale, Record<string, string>> = ${JSON.stringify(dict, null, 2)};\n`;

writeFileSync(outPath, content, 'utf8');
console.log(`Synced i18n-fallback.ts (${keyLists[0].length} keys x 3 locales)`);

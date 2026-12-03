<div align="center">

# SafeDownload

**Instant, on-demand official website detector for search engine results (Chrome & Microsoft Edge)**

English | [简体中文](./README.zh-CN.md)

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-f59e0b.svg)](./LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-0284c7.svg)](./wxt.config.ts)

</div>

---

## Why SafeDownload?

When searching for software downloads on **Google, Bing, Baidu, or DuckDuckGo**, search results are frequently polluted with SEO-hijacked clone sites, bundled "high-speed downloaders", and lookalike ads.

**SafeDownload** adds clean, high-contrast badges directly next to each search result link on the first page so you can spot the **real official website**, **official repository/store**, or **ads / suspicious impersonators** in a split second — with **zero background tracking** and **strictly local encrypted API keys**.

---

## Key Features

- **On-Demand Only (Zero Resident Overhead)**
  - Minimal Manifest V3 permissions (`activeTab`, `scripting`, `storage`, `optional_host_permissions`).
  - Runs only when you click the toolbar icon or press `Alt+Shift+S`.
  - Optional **right-edge auto-hide floating button** (dynamically registered on search pages only; turning it off immediately unregisters the script and revokes search-page host permissions).
- **Two-Stage Ultra-Fast Detection**
  - **L0 Local + Learned + Optional Cloud Allowlist (0–10 ms)**: Ships with **504** built-in official software domains & repos (ASCII word-boundary & path-boundary matched), plus local self-learning cache for AI-verified sites (30-day auto-TTL + free-hosting anti-poisoning filter). Skips AI automatically (`0ms`, `0` token cost) when an official site is found locally.
  - **L1 Fast Non-Thinking OpenAI-Compatible AI (~0.4–0.9 s)**: Works with DeepSeek, Qwen, OpenAI, SiliconFlow, OpenRouter, or local Ollama. Supports **multiple providers/keys, per-provider latency test, one-click key removal, automatic fallback**, and ultra-compact JSON output (`{"o":[],"r":[],"s":[]}`).
- **Clean, Adaptive Page UI**
  - Isolated via Shadow DOM with shared `CSSStyleSheet` and a two-phase Read/Write renderer (zero layout thrashing).
  - Link badges automatically adapt to the **actual page background luminance** (light or dark), while the corner toast and Options page follow your browser theme. Clicking outside the toast automatically dismisses it.
- **Security & Privacy First**
  - API keys are stored strictly in local `chrome.storage.local` (never `storage.sync`), encrypted via native Web Crypto **AES-GCM-256**, and decrypted lazily inside the isolated Background Service Worker only.
  - Optional **Master Passphrase Lock** (`600,000` PBKDF2-SHA256 iterations + memory-only `chrome.storage.session` unlock + brute-force backoff).
  - Enforces **HTTPS** for remote API endpoints (`http://` allowed for `localhost` / `127.0.0.1` only).
  - Community software-request submission sends only the sanitized short software name and locale — **never URLs or browsing history** — preventing domain poisoning.
- **Built-in Multilingual UI**
  - Full `en`, `zh_CN`, and `zh_TW` localization with automatic fallback.

---

## Supported Search Engines

- Google (`google.*`)
- Bing (`www.bing.com`, `cn.bing.com`)
- Baidu (`www.baidu.com`)
- DuckDuckGo (`duckduckgo.com`)

---

## Local Development & Build

Requires **Node.js 20+**.

```bash
# Install dependencies
npm install

# (Optional) Regenerate PNG icons
node scripts/generate-icons.mjs

# (Optional) Sync fallback i18n dictionary after editing public/_locales/*/messages.json
node scripts/sync-i18n-fallback.mjs

# TypeScript check
npm run typecheck

# Build for Chrome (Manifest V3) -> .output/chrome-mv3
npm run build

# Build for Microsoft Edge (Manifest V3) -> .output/edge-mv3
npm run build:edge

# Package release ZIPs
npm run zip
npm run zip:edge
```

### Load Unpacked in Chrome / Edge

1. Run `npm run build` (or `npm run build:edge` for Edge).
2. Open `chrome://extensions/` or `edge://extensions/`.
3. Enable **Developer mode**, click **Load unpacked**, and select:
   - Chrome: `.output/chrome-mv3`
   - Edge: `.output/edge-mv3`
4. Open a supported search results page and click the **SafeDownload** icon (or press `Alt+Shift+S`). Right-click the icon → **Options** to configure an OpenAI-compatible API key for lesser-known or newly released software.

---

## Optional Self-Hosted Cloud Allowlist Protocol

To enable remote language-specific allowlist updates or software-name collection, configure your own HTTPS endpoints in [`src/config/cloud.ts`](./src/config/cloud.ts) and rebuild.

`GET /rules/{lang}.json` expected response format:

```json
{
  "lang": "en",
  "updatedAt": 1700000000000,
  "rules": [
    {
      "keywords": ["7-zip", "7z"],
      "domains": ["7-zip.org"],
      "repos": ["github.com/ip7z/7zip"]
    }
  ]
}
```

---

## License

[PolyForm Noncommercial License 1.0.0](./LICENSE) — Source-available for personal, educational, and noncommercial use. Any commercial use, resale, paid redistribution, or commercial service embedding requires explicit written permission from the author.

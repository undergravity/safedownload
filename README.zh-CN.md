<div align="center">

# 安全下载助手 (SafeDownload)

**极速、按需触发、本地加密存储 Key 的搜索引擎真官网识别扩展（Chrome & Microsoft Edge）**

[English](./README.md) | 简体中文

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-f59e0b.svg)](./LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-0284c7.svg)](./wxt.config.ts)

</div>

---

## 为什么做 SafeDownload？

在 **Google、Bing、百度、DuckDuckGo** 搜索软件下载时，首页经常混杂山寨官网、高速下载器套壳与竞价广告。

**SafeDownload** 会在搜索结果首页的每条链接右侧直接贴上醒目标签，让你一眼分辨 **✓ 官网**、**📦 官方源**、**⚠ 广告** 与 **⚠ 疑似山寨** —— 全程 **零后台监控、零遥测**，API Key 仅在本机加密保存。

---

## 核心特性

- **按需触发，零常驻打扰**
  - 遵循 Manifest V3 最小权限原则（`activeTab`、`scripting`、`storage`、`optional_host_permissions`）。
  - 默认仅在你点击工具栏图标或按快捷键 `Alt+Shift+S` 时运行一次。
  - 设置页可选开启 **浏览器右边框贴边悬浮球**（仅对搜索页动态注册；关闭即注销并主动回收搜索页域名权限）。
- **两级极速识别（拒绝废话，直出结论）**
  - **L0 本地 + 本机自学习 + 可选云端白名单（0~10ms）**：内置 **504** 条高频软件真官网与官方仓库规则（全英文单词边界与仓库路径边界精确匹配），并支持将 AI 新识别出的官网自动持久化学习为本机缓存（30 天自动过期 + 免费托管域名防投毒过滤）。默认开启“本地命中真官网时跳过 AI”，0ms 出标、0 Token 消耗。
  - **L1 OpenAI 兼容极速非思考识别（~0.4–0.9s）**：兼容 DeepSeek / 通义千问 / OpenAI / 硅基流动 / OpenRouter / 本地 Ollama，支持 **多服务商 / 多 Key 管理、独立测速、一键删 Key、主服务商失败自动 Fallback**，仅输出紧凑 JSON（`{"o":[],"r":[],"s":[]}`）。
- **清爽自适应的网页体验**
  - 基于 Shadow DOM + 共享 `CSSStyleSheet` 样式隔离，采用 Read/Write 两阶段渲染消除强制同步回流。
  - 链接右侧徽章自动检测 **当前网页真实背景亮度** 切换明暗配色；右上角状态浮窗与设置页跟随浏览器明暗主题，点击页面外部自动收起。
- **隐私与安全优先**
  - API Key 仅存本机 `chrome.storage.local`（绝不使用 `storage.sync`），通过浏览器原生 Web Crypto **AES-GCM-256** 加密落盘，仅在隔离的 Background Service Worker 中按需惰性解密，严禁传入网页脚本。
  - 提供可选 **高安全主密码锁**（`600,000` 次 PBKDF2-SHA256 + `chrome.storage.session` 内存解锁 + 连续错误退避冷却）。
  - 远程 API 接口强制 **HTTPS**（仅 `localhost` / `127.0.0.1` 放行 HTTP）。
  - 未收录软件一键请求收录时，仅上传清洗后的短软件名与语言码，**绝不上传任何 URL 或搜索历史**，从源头杜绝域名投毒。
- **完整三语国际化**
  - 内置 `en`、`zh_CN`、`zh_TW` 全链路多语言词典与自动兜底机制，随浏览器语言切换。

---

## 已适配搜索引擎

- Google（`google.*`）
- Bing（`www.bing.com`、`cn.bing.com`）
- 百度（`www.baidu.com`）
- DuckDuckGo（`duckduckgo.com`）

---

## 本地开发与构建

环境要求：**Node.js 20+**

```bash
# 安装依赖
npm install

# （可选）重新生成 PNG 图标
node scripts/generate-icons.mjs

# （可选）修改 public/_locales/*/messages.json 后同步兜底词典
node scripts/sync-i18n-fallback.mjs

# TypeScript 类型检查
npm run typecheck

# 构建 Chrome (Manifest V3) -> .output/chrome-mv3
npm run build

# 构建 Microsoft Edge (Manifest V3) -> .output/edge-mv3
npm run build:edge

# 打包发布 Zip
npm run zip
npm run zip:edge
```

### 加载到 Chrome / Edge 使用

1. 运行 `npm run build`（Edge 可运行 `npm run build:edge`）。
2. 打开扩展管理页：`chrome://extensions/` 或 `edge://extensions/`。
3. 开启右上角 **开发者模式**，点击 **加载已解压的扩展程序**，选择目录：
   - Chrome: `.output/chrome-mv3`
   - Edge: `.output/edge-mv3`
4. 打开任意支持的搜索结果页，点击工具栏插件图标或按 `Alt+Shift+S` 即可识别。如需识别冷门或新发布软件，右键图标 → **选项** 配置任意 OpenAI 兼容 API Key 即可。

---

## 可选云端白名单协议

如需对接自有 HTTPS 云端分语言白名单或软件名收集服务，可在 [`src/config/cloud.ts`](./src/config/cloud.ts) 中填写对应接口地址后重新构建。

`GET /rules/{lang}.json` 期望返回格式：

```json
{
  "lang": "zh-CN",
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

## 开源协议

[PolyForm Noncommercial License 1.0.0](./LICENSE) — 源码完全公开，欢迎个人学习、审计与非商业用途免费使用；**严禁任何未经作者书面授权的商业用途**（包括但不限于商用二次分发、套壳收费或商业服务集成）。

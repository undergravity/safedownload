/**
 * 开发者发布端云服务配置（不对普通用户暴露输入框）。
 * 部署好自有 HTTPS 云端服务后，在此填入正式地址并重新打包发布即可。
 * 提示：填写自有域名后，建议同步将该域名加入 wxt.config.ts 的 host_permissions（如 "https://api.yourdomain.com/*"），
 * 以便用户点击“上传软件名”、“提交反馈”或“更新缓存库”时免额外权限弹窗。
 */
export const CLOUD_CONFIG = {
  /** 远程分语言白名单 JSON 地址模板（支持 {lang}），例如：'https://api.yourdomain.com/rules/{lang}.json' */
  remoteRulesUrlTemplate: '',
  /** 防投毒软件名收集接口（仅接收 { software, lang }），例如：'https://api.yourdomain.com/submit' */
  contributeEndpoint: '',
  /** 用户文字反馈收集接口（可选），例如：'https://api.yourdomain.com/feedback' */
  feedbackEndpoint: '',
  /** 开源仓库 Issues 地址（可选，未配 feedbackEndpoint 时提供一键跳转反馈），例如：'https://github.com/undergravity/safedownload/issues/new' */
  githubIssuesUrl: '',
} as const;

/**
 * localStorage 键名常量
 *
 * 说明：设置类配置（主题 / 强调色 / 字号 / 默认模型 / 默认智能体等）
 * 已迁移至服务端 user_settings 表（按登录账户入库），
 * localStorage 仅保留会话相关的临时态。
 */
export const STORAGE_KEYS = {
  /** 聊天输入框草稿 */
  draftInput: 'draftInput',

  /** 会话模型选择缓存 */
  sessionModels: 'sessionModels',
} as const;

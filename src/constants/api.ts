/**
 * API 路径常量
 */
export const API_PATHS = {
  /** 聊天接口 */
  chat: '/api/chat',

  /** 权限响应接口 */
  permissionResponse: '/api/permission-response',

  /** 会话列表接口 */
  sessions: '/api/sessions',

  /** 消息接口（编辑用户消息并重开对话） */
  messages: '/api/messages',

  /** 模型列表接口 */
  models: '/api/models',

  /** 自定义模型接口（按登录账户隔离） */
  customModels: '/api/custom-models',

  /** 自定义模型连接测试（真实请求 OpenAI 兼容 API） */
  customModelsTest: '/api/custom-models/test',

  /** 自定义智能体接口（按登录账户隔离） */
  customAgents: '/api/custom-agents',

  /** 当前登录用户身份 */
  me: '/api/me',

  /** 设置聚合读取 / 单项更新（按登录账户隔离） */
  settings: '/api/settings',

  /** 个人资料更新（写 users 主档） */
  profile: '/api/profile',

  /** 检查登录状态 */
  checkLogin: '/api/check-login',

  /** 保存环境变量配置 */
  saveEnvConfig: '/api/save-env-config',

  /** 数据库统计 */
  dbStats: '/api/db-stats',

  /** 清空数据库 */
  dbClear: '/api/db/clear',

  /** 报告列表 / 内容下载 */
  reports: '/api/reports',

  /** 手动生成报告 */
  reportsGenerate: '/api/reports/generate',

  /** 数据接入（data/inbox 导入） */
  dataIngest: '/api/data/ingest',

  /** 数据同步引擎（阶段 B） */
  syncRun: '/api/sync/run',
  syncSources: '/api/sync/sources',
  syncLog: '/api/sync/log'
} as const;

/**
 * 外部链接
 */
export const EXTERNAL_URLS = {
  /** CodeBuddy CLI 设置文档 */
  codebuddyCliDocs: 'https://www.codebuddy.ai/docs/zh/cli/settings'
} as const;

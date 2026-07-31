/**
 * 类型定义
 */

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions';

export interface Model {
  modelId: string;
  name: string;
  description?: string;
  isCustom?: boolean;  // 标记是否为自定义模型
}

export interface CustomModel {
  id: string;
  modelId: string;
  name: string;
  description?: string;
  provider: string;       // 提供商: openai, anthropic, deepseek, custom 等
  baseUrl: string;        // API Base URL
  apiKey: string;         // API Key
  createdAt: string;
  updatedAt: string;
}

/**
 * MCP 服务器类型
 */
export type McpServerType = 'stdio' | 'sse' | 'http';

/**
 * 已配置的 MCP 服务器（从后端返回，敏感字段已脱敏）
 */
export interface McpServer {
  id: string;
  name: string;
  description?: string;
  type: McpServerType;
  command?: string;
  args?: string;          // JSON 字符串数组
  env?: string;           // JSON 对象（脱敏后的）
  url?: string;
  headers?: string;       // JSON 对象（脱敏后的）
  enabled: boolean;
  source: 'manual' | 'marketplace';
  createdAt: string;
  updatedAt: string;
}

/**
 * MCP 市场条目
 */
export interface McpMarketplaceItem {
  name: string;
  description: string;
  category: string;
  type: McpServerType;
  command?: string;
  args?: string[];
  envKeys?: string[];     // 需要用户填写的环境变量 key
  url?: string;
  headersKeys?: string[];
  docs?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  input?: Record<string, unknown>;
  status: 'running' | 'completed' | 'error';
  result?: string;
  isError?: boolean;
}

/**
 * 内容块类型 - 支持文字和工具调用按顺序排列
 */
export type ContentBlock = 
  | { type: 'text'; text: string }
  | { type: 'tool_use'; toolCall: ToolCall };

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;  // 保留用于兼容，存储纯文本摘要
  model?: string;
  timestamp: Date;
  isStreaming?: boolean;
  isError?: boolean;  // 标记是否为错误消息
  toolCalls?: ToolCall[];  // 保留用于兼容
  contentBlocks?: ContentBlock[];  // 新增：按顺序排列的内容块
}

export interface Session {
  id: string;
  title: string;
  model: string;
  agentId?: string;
  cwd?: string;
  permissionMode?: PermissionMode;
  createdAt: Date;
  messages: Message[];
}

export interface CustomAgent {
  id: string;
  name: string;
  description?: string;
  systemPrompt: string;
  icon?: string;
  color?: string;
  permissionMode?: PermissionMode;
  createdAt: Date;
  updatedAt: Date;
}

// Agent 是 CustomAgent 的别名
export type Agent = CustomAgent;

export type Theme = 'light' | 'dark';

/**
 * 权限请求 - 用于工具调用确认
 */
export interface PermissionRequest {
  requestId: string;
  toolUseId: string;
  toolName: string;
  input: Record<string, unknown>;
  sessionId: string;
  timestamp: number;
}

/**
 * 权限响应
 */
export interface PermissionResponse {
  requestId: string;
  behavior: 'allow' | 'deny';
  message?: string;
}

import { createClient } from '@libsql/client';
import express from 'express';
import type { Request } from 'express';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
  unlinkSync
} from 'node:fs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  query,
  unstable_v2_createSession,
  unstable_v2_authenticate,
  PermissionResult,
  CanUseTool
} from '@tencent-ai/agent-sdk';
import { v4 as uuidv4 } from 'uuid';
import {
  guardUserInput,
  initHarnessCore,
  runCustomModelWithHarness,
  sanitizeAssistantOutput,
  sanitizePii,
  screenMedicalAdCompliance,
  shutdownHarnessCore,
  StreamPiiRedactor,
} from './harness-bridge.js';
import { checkCompleteness } from './sync-quality.js';

/** 降级本地账户 ID（未接入任何登录体系时的统一归属账户） */
const FALLBACK_USER_ID = 'user-local-001';

// 创建 Turso 数据库客户端
// Vercel 环境必须配置 TURSO_DATABASE_URL，否则使用 /tmp 作为临时数据库（不持久化）
function getDatabaseUrl(): string {
  if (process.env.TURSO_DATABASE_URL) {
    return process.env.TURSO_DATABASE_URL;
  }

  // Vercel 环境使用 /tmp（数据不持久化，仅用于测试）
  if (process.env.VERCEL) {
    console.warn(
      '[DB] Warning: Using /tmp database - data will NOT persist between requests!'
    );
    console.warn('[DB] Please configure TURSO_DATABASE_URL for production.');
    return 'file:/tmp/chat.db';
  }

  // 本地开发使用 data 目录
  return 'file:./data/chat.db';
}

const db = createClient({
  url: getDatabaseUrl(),
  authToken: process.env.TURSO_AUTH_TOKEN
});

// 初始化数据库表
async function initDatabase() {
  try {
    // 逐条执行 DDL（Turso HTTP 模式下 executeBatch 可能不稳定）
    await db.execute(`CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      model TEXT NOT NULL,
      sdk_session_id TEXT,
      agent_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);

    // 旧库兼容：sessions 表补齐 agent_id 列（会话归属的智能体，用于消息持久化）
    try {
      await db.execute(
        `ALTER TABLE sessions ADD COLUMN agent_id TEXT`
      );
    } catch {
      // 列已存在时忽略
    }

    await db.execute(`CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      model TEXT,
      created_at TEXT NOT NULL,
      tool_calls TEXT,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )`);

    await db.execute(
      `CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id)`
    );

    await db.execute(`CREATE TABLE IF NOT EXISTS sync_log (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      rows_in INTEGER,
      rows_accepted INTEGER,
      rows_rejected INTEGER,
      message TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT
    )`);

    await db.execute(`CREATE TABLE IF NOT EXISTS custom_models (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      provider TEXT NOT NULL,
      base_url TEXT NOT NULL,
      api_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, model_id)
    )`);

    await db.execute(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      avatar_color TEXT NOT NULL DEFAULT '#e8538a',
      avatar_initial TEXT NOT NULL DEFAULT '医',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);

    await db.execute(`CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT NOT NULL,
      setting_key TEXT NOT NULL,
      setting_value TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, setting_key)
    )`);

    await db.execute(`CREATE TABLE IF NOT EXISTS custom_agents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      system_prompt TEXT NOT NULL,
      icon TEXT,
      color TEXT,
      permission_mode TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);

    await db.execute(
      `CREATE INDEX IF NOT EXISTS idx_custom_agents_user_id ON custom_agents(user_id)`
    );

    // 迁移：添加 sdk_session_id 列（如果不存在）
    try {
      const tableInfo = await db.execute('PRAGMA table_info(sessions)');
      const hasColumn = tableInfo.rows.some(
        (col) => col.name === 'sdk_session_id'
      );
      if (!hasColumn) {
        await db.execute('ALTER TABLE sessions ADD COLUMN sdk_session_id TEXT');
        console.log('[DB] Added sdk_session_id column to sessions table');
      }
    } catch (e) {
      // 忽略错误（列可能已存在）
    }

    // 迁移：custom_models 增加 user_id 维度（按登录账户隔离）
    try {
      const customModelsInfo = await db.execute(
        'PRAGMA table_info(custom_models)'
      );
      const tableExists = customModelsInfo.rows.length > 0;
      const hasUserIdColumn = customModelsInfo.rows.some(
        (col) => col.name === 'user_id'
      );

      if (tableExists && !hasUserIdColumn) {
        console.log(
          '[DB] Migrating custom_models to user-scoped schema...'
        );
        await db.execute('ALTER TABLE custom_models RENAME TO custom_models_legacy');
        await db.execute(`CREATE TABLE custom_models (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          model_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          provider TEXT NOT NULL,
          base_url TEXT NOT NULL,
          api_key TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, model_id)
        )`);
        await db.execute(
          `INSERT INTO custom_models (id, user_id, model_id, name, description, provider, base_url, api_key, created_at, updated_at)
           SELECT id, '${FALLBACK_USER_ID}', model_id, name, description, provider, base_url, api_key, created_at, updated_at
           FROM custom_models_legacy`
        );
        await db.execute('DROP TABLE custom_models_legacy');
        console.log(
          `[DB] custom_models migrated, legacy rows assigned to ${FALLBACK_USER_ID}`
        );
      } else if (!tableExists) {
        // 表缺失（如上次迁移中断）：按新结构直接重建
        console.log('[DB] custom_models missing, creating user-scoped table...');
        await db.execute(`CREATE TABLE IF NOT EXISTS custom_models (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          model_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          provider TEXT NOT NULL,
          base_url TEXT NOT NULL,
          api_key TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, model_id)
        )`);
      }
    } catch (e) {
      // 迁移失败时保留原表，避免数据丢失
      console.error('[DB] custom_models migration failed:', e);
    }

    // 索引必须在表结构迁移完成后创建：
    // 存量旧表此时才具备 user_id 列，提前创建会导致初始化失败
    try {
      await db.execute(
        `CREATE INDEX IF NOT EXISTS idx_custom_models_user_id ON custom_models(user_id)`
      );
    } catch (e) {
      console.error('[DB] Create custom_models user index failed:', e);
    }

    // 迁移：sessions / messages 增加 user_id 维度（会话与消息历史按登录账户隔离）
    for (const table of ['sessions', 'messages']) {
      try {
        const info = await db.execute(`PRAGMA table_info(${table})`);
        const hasUserIdColumn = info.rows.some(
          (col) => col.name === 'user_id'
        );
        if (!hasUserIdColumn) {
          console.log(`[DB] Adding user_id column to ${table}...`);
          await db.execute(
            `ALTER TABLE ${table} ADD COLUMN user_id TEXT`
          );
        }
        // 存量数据归入降级账户（该账户为迁移前的统一归属）
        await db.execute(
          `UPDATE ${table} SET user_id = '${FALLBACK_USER_ID}' WHERE user_id IS NULL`
        );
        await db.execute(
          `CREATE INDEX IF NOT EXISTS idx_${table}_user_id ON ${table}(user_id)`
        );
      } catch (e) {
        console.error(`[DB] ${table} user_id migration failed:`, e);
      }
    }

    console.log('[DB] Database initialized successfully');
  } catch (error) {
    console.error('[DB] Initialization error:', error);
    throw error; // 抛出错误，让调用方知道初始化失败
  }
}

// 数据库初始化状态
let dbInitialized = false;
let dbInitPromise: Promise<void> | null = null;

// 确保数据库已初始化（懒加载模式）
async function ensureDatabaseInitialized(): Promise<void> {
  if (dbInitialized) return;

  // 使用 Promise 缓存避免并发初始化；失败时清空缓存，允许下次请求重试
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }

  await dbInitPromise;
  dbInitialized = true;
}

// 启动时尝试初始化（不阻塞，但请求时会等待）
initDatabase()
  .then(() => {
    dbInitialized = true;
  })
  .catch((err) => {
    console.error('[DB] Startup init failed:', err);
  });

// 启动预热：后台提前解析 CLI 登录身份，写入缓存后请求即可即时获得身份
resolveCliIdentity().catch(() => undefined);

// 类型定义
export interface DbSession {
  id: string;
  user_id: string;
  title: string;
  model: string;
  sdk_session_id: string | null;
  /** 会话归属的智能体 ID（'default' 为内置医美智能体） */
  agent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbMessage {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  created_at: string;
  tool_calls: string | null;
}

export interface DbCustomModel {
  id: string;
  user_id: string;
  model_id: string;
  name: string;
  description: string | null;
  provider: string;
  base_url: string;
  api_key: string;
  created_at: string;
  updated_at: string;
}

export interface DbUser {
  id: string;
  name: string;
  avatar_color: string;
  avatar_initial: string;
  created_at: string;
  updated_at: string;
}

export interface DbUserSetting {
  user_id: string;
  setting_key: string;
  setting_value: string | null;
  updated_at: string;
}

export interface DbCustomAgent {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  system_prompt: string;
  icon: string | null;
  color: string | null;
  permission_mode: string | null;
  created_at: string;
  updated_at: string;
}

// ============= 会话操作（按登录账户隔离） =============

// 获取指定用户的所有会话
export async function getAllSessions(userId: string): Promise<DbSession[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM sessions WHERE user_id = ? ORDER BY updated_at DESC',
    args: [userId]
  });
  return result.rows as unknown as DbSession[];
}

// 获取单个会话（校验归属）
export async function getSession(
  id: string,
  userId: string
): Promise<DbSession | undefined> {
  const result = await db.execute({
    sql: 'SELECT * FROM sessions WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  return result.rows[0] as unknown as DbSession | undefined;
}

// 创建会话
export async function createSession(session: DbSession): Promise<DbSession> {
  await db.execute({
    sql: `INSERT INTO sessions (id, user_id, title, model, sdk_session_id, agent_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      session.id,
      session.user_id,
      session.title,
      session.model,
      session.sdk_session_id,
      session.agent_id ?? null,
      session.created_at,
      session.updated_at
    ]
  });
  return session;
}

// 更新会话（校验归属）
export async function updateSession(
  id: string,
  userId: string,
  updates: Partial<Pick<DbSession, 'title' | 'model' | 'sdk_session_id'>>
): Promise<boolean> {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.title !== undefined) {
    fields.push('title = ?');
    values.push(updates.title);
  }
  if (updates.model !== undefined) {
    fields.push('model = ?');
    values.push(updates.model);
  }
  if (updates.sdk_session_id !== undefined) {
    fields.push('sdk_session_id = ?');
    values.push(updates.sdk_session_id);
  }

  if (fields.length === 0) return false;

  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);
  values.push(userId);

  const result = await db.execute({
    sql: `UPDATE sessions SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    args: values
  });
  return result.rowsAffected > 0;
}

// 删除会话（校验归属，级联删除其消息）
export async function deleteSession(id: string, userId: string): Promise<boolean> {
  const result = await db.execute({
    sql: 'DELETE FROM sessions WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  if (result.rowsAffected === 0) return false;

  await db.execute({
    sql: 'DELETE FROM messages WHERE session_id = ? AND user_id = ?',
    args: [id, userId]
  });
  return true;
}

// ============= 消息操作（按登录账户隔离） =============

// 获取会话的所有消息（校验归属）
export async function getMessagesBySession(
  sessionId: string,
  userId: string
): Promise<DbMessage[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC',
    args: [sessionId, userId]
  });
  return result.rows as unknown as DbMessage[];
}

// 创建消息
export async function createMessage(message: DbMessage): Promise<DbMessage> {
  await db.execute({
    sql: `INSERT INTO messages (id, session_id, user_id, role, content, model, created_at, tool_calls)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      message.id,
      message.session_id,
      message.user_id,
      message.role,
      message.content,
      message.model,
      message.created_at,
      message.tool_calls
    ]
  });

  // 更新会话的 updated_at（校验归属）
  await db.execute({
    sql: 'UPDATE sessions SET updated_at = ? WHERE id = ? AND user_id = ?',
    args: [new Date().toISOString(), message.session_id, message.user_id]
  });

  return message;
}

// 更新消息内容（校验归属）
export async function updateMessage(
  id: string,
  userId: string,
  updates: Partial<Pick<DbMessage, 'content' | 'tool_calls'>>
): Promise<boolean> {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.content !== undefined) {
    fields.push('content = ?');
    values.push(updates.content);
  }
  if (updates.tool_calls !== undefined) {
    fields.push('tool_calls = ?');
    values.push(updates.tool_calls);
  }

  if (fields.length === 0) return false;

  values.push(id);
  values.push(userId);

  const result = await db.execute({
    sql: `UPDATE messages SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    args: values
  });
  return result.rowsAffected > 0;
}

// 获取单条消息（校验归属）
export async function getMessage(
  id: string,
  userId: string
): Promise<DbMessage | null> {
  const result = await db.execute({
    sql: 'SELECT * FROM messages WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  const rows = result.rows as unknown as DbMessage[];
  return rows.length > 0 ? rows[0] : null;
}

// 删除消息（校验归属）
export async function deleteMessage(id: string, userId: string): Promise<boolean> {
  const result = await db.execute({
    sql: 'DELETE FROM messages WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  return result.rowsAffected > 0;
}

// 删除某消息之后的所有消息（编辑用户消息回退对话时使用）
// 时间相同（同毫秒批量写入）时按 id 排除消息本身
export async function deleteMessagesAfter(
  sessionId: string,
  userId: string,
  createdAt: string,
  messageId: string
): Promise<void> {
  await db.execute({
    sql: `DELETE FROM messages
          WHERE session_id = ? AND user_id = ?
            AND (created_at > ? OR (created_at = ? AND id <> ?))`,
    args: [sessionId, userId, createdAt, createdAt, messageId]
  });
}

// 批量创建消息（用于保存对话）
export async function createMessages(messages: DbMessage[]): Promise<void> {
  // libsql 不支持事务批量执行，逐条插入
  for (const msg of messages) {
    await db.execute({
      sql: `INSERT INTO messages (id, session_id, user_id, role, content, model, created_at, tool_calls)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        msg.id,
        msg.session_id,
        msg.user_id,
        msg.role,
        msg.content,
        msg.model,
        msg.created_at,
        msg.tool_calls
      ]
    });
  }
}

// 清空所有数据
export async function clearAllData(): Promise<void> {
  await db.execute('DELETE FROM messages');
  await db.execute('DELETE FROM sessions');
  await db.execute('DELETE FROM custom_models');
  await db.execute('DELETE FROM custom_agents');
  await db.execute('DELETE FROM user_settings');
}

// 获取数据库统计信息
export async function getDbStats(): Promise<{
  sessions: number;
  messages: number;
  customModels: number;
  customAgents: number;
  settings: number;
  dbSizeKB: number;
  tables: string[];
}> {
  const sessionResult = await db.execute(
    'SELECT COUNT(*) as count FROM sessions'
  );
  const messageResult = await db.execute(
    'SELECT COUNT(*) as count FROM messages'
  );
  const customModelResult = await db.execute(
    'SELECT COUNT(*) as count FROM custom_models'
  );
  const customAgentResult = await db.execute(
    'SELECT COUNT(*) as count FROM custom_agents'
  );
  const settingsResult = await db.execute(
    'SELECT COUNT(*) as count FROM user_settings'
  );

  const sessionCount = (sessionResult.rows[0] as any)?.count || 0;
  const messageCount = (messageResult.rows[0] as any)?.count || 0;
  const customModelCount = (customModelResult.rows[0] as any)?.count || 0;
  const customAgentCount = (customAgentResult.rows[0] as any)?.count || 0;
  const settingsCount = (settingsResult.rows[0] as any)?.count || 0;

  // 获取表列表
  const tablesResult = await db.execute(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
  );
  const tables = tablesResult.rows.map((t) => t.name as string);

  return {
    sessions: sessionCount,
    messages: messageCount,
    customModels: customModelCount,
    customAgents: customAgentCount,
    settings: settingsCount,
    dbSizeKB: 0, // 无法在云端获取文件大小
    tables
  };
}

// ============= 自定义模型操作（按登录账户隔离） =============

// 获取指定用户的自定义模型
export async function getAllCustomModels(
  userId: string
): Promise<DbCustomModel[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM custom_models WHERE user_id = ? ORDER BY created_at DESC',
    args: [userId]
  });
  return (result.rows as unknown as DbCustomModel[]).map((m) => ({
    ...m,
    api_key: decryptSecret(m.api_key)
  }));
}

// 获取单个自定义模型（校验归属）
export async function getCustomModel(
  id: string,
  userId: string
): Promise<DbCustomModel | undefined> {
  const result = await db.execute({
    sql: 'SELECT * FROM custom_models WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  const row = result.rows[0] as unknown as DbCustomModel | undefined;
  return row ? { ...row, api_key: decryptSecret(row.api_key) } : undefined;
}

// 创建自定义模型
export async function createCustomModel(
  model: DbCustomModel
): Promise<DbCustomModel> {
  await db.execute({
    sql: `INSERT INTO custom_models (id, user_id, model_id, name, description, provider, base_url, api_key, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      model.id,
      model.user_id,
      model.model_id,
      model.name,
      model.description,
      model.provider,
      model.base_url,
      encryptSecret(model.api_key),
      model.created_at,
      model.updated_at
    ]
  });
  return model;
}

// 更新自定义模型（校验归属）
export async function updateCustomModel(
  id: string,
  userId: string,
  updates: Partial<
    Pick<
      DbCustomModel,
      'model_id' | 'name' | 'description' | 'provider' | 'base_url' | 'api_key'
    >
  >
): Promise<boolean> {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.model_id !== undefined) {
    fields.push('model_id = ?');
    values.push(updates.model_id);
  }
  if (updates.name !== undefined) {
    fields.push('name = ?');
    values.push(updates.name);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    values.push(updates.description);
  }
  if (updates.provider !== undefined) {
    fields.push('provider = ?');
    values.push(updates.provider);
  }
  if (updates.base_url !== undefined) {
    fields.push('base_url = ?');
    values.push(updates.base_url);
  }
  if (updates.api_key !== undefined) {
    fields.push('api_key = ?');
    values.push(encryptSecret(updates.api_key));
  }

  if (fields.length === 0) return false;

  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);
  values.push(userId);

  const result = await db.execute({
    sql: `UPDATE custom_models SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    args: values
  });
  return result.rowsAffected > 0;
}

// 删除自定义模型（校验归属）
export async function deleteCustomModel(
  id: string,
  userId: string
): Promise<boolean> {
  const result = await db.execute({
    sql: 'DELETE FROM custom_models WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  return result.rowsAffected > 0;
}

// ============= 用户主档操作 =============

/** 由账户 ID 推导头像底色与首字（首次入库时的默认展示） */
function deriveAvatar(name: string): { color: string; initial: string } {
  const initial = (name.trim()[0] || '医').toUpperCase();
  return { color: '#e8538a', initial };
}

/** 确保账户主档存在（首次访问 upsert；资料名以用户主动修改为准，不在每次请求覆盖） */
export async function ensureUser(userId: string, fallbackName: string): Promise<DbUser> {
  const existing = await db.execute({
    sql: 'SELECT * FROM users WHERE id = ?',
    args: [userId]
  });
  const found = existing.rows[0] as unknown as DbUser | undefined;
  if (found) return found;

  const name = fallbackName || '医美运营';
  const { color, initial } = deriveAvatar(name);
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO users (id, name, avatar_color, avatar_initial, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`,
    args: [userId, name, color, initial, now, now]
  });
  return (await db.execute({
    sql: 'SELECT * FROM users WHERE id = ?',
    args: [userId]
  })).rows[0] as unknown as DbUser;
}

/** 更新个人资料（写 users 主档） */
export async function updateUserProfile(
  userId: string,
  updates: { name?: string }
): Promise<DbUser | undefined> {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.name !== undefined && updates.name.trim()) {
    fields.push('name = ?');
    values.push(updates.name.trim());
    const { color, initial } = deriveAvatar(updates.name.trim());
    fields.push('avatar_initial = ?');
    values.push(initial);
    fields.push('avatar_color = ?');
    values.push(color);
  }

  if (fields.length === 0) return undefined;

  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(userId);

  const result = await db.execute({
    sql: `UPDATE users SET ${fields.join(', ')} WHERE id = ?`,
    args: values
  });
  if (result.rowsAffected === 0) return undefined;

  return (await db.execute({
    sql: 'SELECT * FROM users WHERE id = ?',
    args: [userId]
  })).rows[0] as unknown as DbUser;
}

// ============= 用户设置（KV）操作 =============

/** 读取指定用户的全部设置项 */
export async function getSettingsByUser(
  userId: string
): Promise<DbUserSetting[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM user_settings WHERE user_id = ?',
    args: [userId]
  });
  return result.rows as unknown as DbUserSetting[];
}

/** 单项设置 UPSERT（每次修改立即入库并刷新 updated_at） */
export async function upsertUserSetting(
  userId: string,
  key: string,
  value: string
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO user_settings (user_id, setting_key, setting_value, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id, setting_key)
          DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`,
    args: [userId, key, value, new Date().toISOString()]
  });
}

// ============= 自定义智能体操作（按登录账户隔离） =============

function mapAgentRow(row: DbCustomAgent): DbCustomAgent {
  return row;
}

/** 获取指定用户的智能体列表 */
export async function getAgentsByUser(userId: string): Promise<DbCustomAgent[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM custom_agents WHERE user_id = ? ORDER BY created_at ASC',
    args: [userId]
  });
  return (result.rows as unknown as DbCustomAgent[]).map(mapAgentRow);
}

/** 创建智能体 */
export async function createAgent(agent: DbCustomAgent): Promise<DbCustomAgent> {
  await db.execute({
    sql: `INSERT INTO custom_agents (id, user_id, name, description, system_prompt, icon, color, permission_mode, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      agent.id,
      agent.user_id,
      agent.name,
      agent.description,
      agent.system_prompt,
      agent.icon,
      agent.color,
      agent.permission_mode,
      agent.created_at,
      agent.updated_at
    ]
  });
  return agent;
}

/** 更新智能体（校验归属） */
export async function updateAgent(
  id: string,
  userId: string,
  updates: Partial<
    Pick<
      DbCustomAgent,
      'name' | 'description' | 'system_prompt' | 'icon' | 'color' | 'permission_mode'
    >
  >
): Promise<boolean> {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.name !== undefined) {
    fields.push('name = ?');
    values.push(updates.name);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    values.push(updates.description);
  }
  if (updates.system_prompt !== undefined) {
    fields.push('system_prompt = ?');
    values.push(updates.system_prompt);
  }
  if (updates.icon !== undefined) {
    fields.push('icon = ?');
    values.push(updates.icon);
  }
  if (updates.color !== undefined) {
    fields.push('color = ?');
    values.push(updates.color);
  }
  if (updates.permission_mode !== undefined) {
    fields.push('permission_mode = ?');
    values.push(updates.permission_mode);
  }

  if (fields.length === 0) return false;

  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);
  values.push(userId);

  const result = await db.execute({
    sql: `UPDATE custom_agents SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`,
    args: values
  });
  return result.rowsAffected > 0;
}

/** 删除智能体（校验归属） */
export async function deleteAgent(
  id: string,
  userId: string
): Promise<boolean> {
  const result = await db.execute({
    sql: 'DELETE FROM custom_agents WHERE id = ? AND user_id = ?',
    args: [id, userId]
  });
  return result.rowsAffected > 0;
}

// ============= Express 应用 =============

// 待处理的权限请求
interface PendingPermission {
  resolve: (result: PermissionResult) => void;
  reject: (error: Error) => void;
  toolName: string;
  input: Record<string, unknown>;
  sessionId: string;
  timestamp: number;
}

const pendingPermissions = new Map<string, PendingPermission>();

// 权限请求超时时间（5分钟）
const PERMISSION_TIMEOUT = 5 * 60 * 1000;

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());

// 数据库初始化中间件（仅作用于 API 路由；静态资源无需数据库）
app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    return next();
  }
  // 跳过健康检查等不需要数据库的路由
  if (
    req.path === '/api/health' ||
    req.path === '/api/check-login' ||
    req.path === '/api/models'
  ) {
    return next();
  }
  try {
    await ensureDatabaseInitialized();
    next();
  } catch (error) {
    console.error('[DB Middleware] Initialization failed:', error);
    res.status(500).json({
      error: '数据库初始化失败',
      detail: error instanceof Error ? error.message : String(error)
    });
  }
});

// ============= 登录身份解析（可插拔） =============

/**
 * 身份解析策略（按优先级）：
 * 1. sso       —— 内部单点登录（预留扩展点）：网关注入 x-sso-user-id / x-sso-user-name 请求头
 * 2. codebuddy —— CodeBuddy CLI 登录信息（SDK 解析，进程级缓存）
 * 3. local     —— 降级本地账户（user-local-001）
 * 后续接入内部单点登录时，仅需让网关注入上述请求头（或新增一种策略），配置入库维度自动切换。
 */
export interface ResolvedIdentity {
  userId: string;
  name: string;
  source: 'sso' | 'codebuddy' | 'local';
}

// CodeBuddy CLI 登录态属于服务进程，缓存解析结果避免每次请求都调 SDK。
// SDK 调用在未登录 / 网络缓慢时可能长时间挂起，因此请求侧绝不无限等待：
// 超过上限即按降级账户响应，解析在后台继续，完成后写入缓存供后续请求使用。
let cliIdentityCache: {
  identity: ResolvedIdentity | null;
  resolvedAt: number;
} | null = null;
let cliIdentityInflight: Promise<ResolvedIdentity | null> | null = null;
/** CLI 身份有效缓存周期 */
const CLI_IDENTITY_TTL = 60 * 1000;
/** “未登录 / 解析失败”负缓存周期（避免频繁重试拖慢请求） */
const CLI_IDENTITY_NEGATIVE_TTL = 5 * 60 * 1000;
/** 单次请求等待身份解析的上限，超时按降级账户处理 */
const CLI_IDENTITY_TIMEOUT = 5 * 1000;

/** 降级本地账户身份 */
const LOCAL_IDENTITY: ResolvedIdentity = {
  userId: FALLBACK_USER_ID,
  name: '医美运营',
  source: 'local'
};

/** SDK userinfo → 统一身份结构（无法提取账户 ID 时返回 null） */
function identityFromUserInfo(info: any): ResolvedIdentity | null {
  const userId = String(
    info?.userId || info?.userID || info?.userName || ''
  ).trim();
  if (!userId) return null;
  return {
    userId,
    name: String(info.userName || userId),
    source: 'codebuddy'
  };
}

/**
 * CodeBuddy 认证环境：internal=中国站（默认，copilot.tencent.com 微信登录），
 * external=国际站（codebuddy.ai），ioa=腾讯内部。
 * 可通过环境变量 CODEBUDDY_INTERNET_ENVIRONMENT 覆盖。
 */
type CodeBuddyAuthEnv = 'internal' | 'external' | 'ioa';

function resolveAuthEnv(): CodeBuddyAuthEnv {
  const raw = (process.env.CODEBUDDY_INTERNET_ENVIRONMENT || '')
    .trim()
    .toLowerCase();
  if (raw === 'external' || raw === 'ioa') {
    return raw;
  }
  return 'internal';
}

/** CLI 端 authenticate 的 methodId 区分大小写（iOA） */
function resolveAuthMethodId(env: CodeBuddyAuthEnv): string {
  return env === 'ioa' ? 'iOA' : env;
}

async function resolveCliIdentity(): Promise<ResolvedIdentity | null> {
  if (
    cliIdentityCache &&
    Date.now() - cliIdentityCache.resolvedAt <
      (cliIdentityCache.identity ? CLI_IDENTITY_TTL : CLI_IDENTITY_NEGATIVE_TTL)
  ) {
    return cliIdentityCache.identity;
  }
  if (cliIdentityInflight) return cliIdentityInflight;

  cliIdentityInflight = (async () => {
    try {
      let needsLogin = false;
      const authEnv = resolveAuthEnv();
      const result: any = await unstable_v2_authenticate({
        environment: authEnv,
        methodId: resolveAuthMethodId(authEnv),
        onAuthUrl: async () => {
          needsLogin = true;
        }
      });

      if (needsLogin || !result?.userinfo) {
        // 已有有效身份时不覆盖（如登录检查刚确认过登录态）
        if (!cliIdentityCache?.identity) {
          cliIdentityCache = { identity: null, resolvedAt: Date.now() };
        }
        return null;
      }

      const identity = identityFromUserInfo(result.userinfo);
      if (!identity) {
        if (!cliIdentityCache?.identity) {
          cliIdentityCache = { identity: null, resolvedAt: Date.now() };
        }
        return null;
      }

      cliIdentityCache = { identity, resolvedAt: Date.now() };
      console.log(
        `[Identity] CodeBuddy CLI 登录用户: ${identity.name} (${identity.userId})`
      );
      return identity;
    } catch (error) {
      console.warn('[Identity] CLI 身份解析失败，将降级本地账户');
      if (!cliIdentityCache?.identity) {
        cliIdentityCache = { identity: null, resolvedAt: Date.now() };
      }
      return null;
    } finally {
      cliIdentityInflight = null;
    }
  })();

  return cliIdentityInflight;
}

/** 从请求解析当前登录身份（SSO 头优先 → CLI 登录态 → 降级本地账户） */
async function resolveRequestIdentity(req: Request): Promise<ResolvedIdentity> {
  // 1) 内部单点登录（预留扩展点）：每请求独立身份
  const ssoUserId = req.header('x-sso-user-id');
  if (ssoUserId) {
    return {
      userId: ssoUserId,
      name: req.header('x-sso-user-name') || ssoUserId,
      source: 'sso'
    };
  }

  // 2) 已有 CLI 身份缓存：有效期内直接使用；过期则后台刷新、期间沿用上次结果
  if (cliIdentityCache?.identity) {
    const fresh = Date.now() - cliIdentityCache.resolvedAt < CLI_IDENTITY_TTL;
    if (!fresh) {
      resolveCliIdentity().catch(() => undefined);
    }
    return cliIdentityCache.identity;
  }

  // 3) 缓存为“未登录 / 失败”且仍在有效期内：直接降级本地账户
  if (
    cliIdentityCache &&
    !cliIdentityCache.identity &&
    Date.now() - cliIdentityCache.resolvedAt < CLI_IDENTITY_NEGATIVE_TTL
  ) {
    return LOCAL_IDENTITY;
  }

  // 4) 无缓存或负缓存已过期：在超时上限内等待解析，超时先按降级账户响应
  //    （解析在后台继续，完成后写入缓存，后续请求自动使用）
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CLI_IDENTITY_TIMEOUT);
  });
  const cli = await Promise.race([resolveCliIdentity(), timeoutPromise]);
  if (timer) clearTimeout(timer);
  return cli || LOCAL_IDENTITY;
}

/** 解析身份并确保用户主档存在 */
async function resolveAndEnsureUser(
  req: Request
): Promise<{ identity: ResolvedIdentity; user: DbUser }> {
  const identity = await resolveRequestIdentity(req);
  const user = await ensureUser(identity.userId, identity.name);
  return { identity, user };
}

/** 用户主档 → 前端展示结构 */
function toPublicUser(user: DbUser) {
  return {
    userId: user.id,
    name: user.name,
    avatarColor: user.avatar_color,
    avatarInitial: user.avatar_initial
  };
}

/** 允许入库的设置项白名单（每次修改立即 UPSERT） */
const ALLOWED_SETTING_KEYS = new Set([
  'theme',
  'accentColor',
  'fontSize',
  'defaultModel',
  'defaultAgentId',
  'defaultCwd',
  'report_schedule_daily',
  'report_schedule_weekly',
  'report_webhook_url'
]);

// 缓存可用模型列表
let cachedModels: Array<{
  modelId: string;
  name: string;
  description?: string;
}> = [];

// 健康检查
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 数据库统计信息
app.get('/api/db-stats', async (req, res) => {
  try {
    const stats = await getDbStats();
    res.json(stats);
  } catch (error: any) {
    console.error('[DB Stats] Error:', error);
    res.status(500).json({ error: error?.message || '获取数据库统计失败' });
  }
});

// 清空数据库
app.delete('/api/db/clear', async (req, res) => {
  try {
    await clearAllData();
    cachedModels = [];
    res.json({ success: true, message: '数据库已清空' });
  } catch (error: any) {
    console.error('[DB Clear] Error:', error);
    res.status(500).json({ error: error?.message || '清空数据库失败' });
  }
});

// ============= 账户与设置 API =============

// 当前登录用户身份（登录态解析 + 降级，配置入库的唯一维度）
app.get('/api/me', async (req, res) => {
  try {
    const { identity, user } = await resolveAndEnsureUser(req);
    res.json({ ...toPublicUser(user), source: identity.source });
  } catch (error: any) {
    console.error('[Me] Error:', error);
    res.status(500).json({ error: error?.message || '获取用户身份失败' });
  }
});

// 聚合读取当前用户的设置类配置（资料 + KV 设置，一次拉取用于前端初始化）
app.get('/api/settings', async (req, res) => {
  try {
    const { identity, user } = await resolveAndEnsureUser(req);
    const rows = await getSettingsByUser(user.id);
    const settings: Record<string, string> = {};
    for (const row of rows) {
      if (row.setting_value !== null) {
        settings[row.setting_key] = row.setting_value;
      }
    }
    res.json({
      userId: user.id,
      profile: toPublicUser(user),
      source: identity.source,
      settings
    });
  } catch (error: any) {
    console.error('[Settings] Get Error:', error);
    res.status(500).json({ error: error?.message || '读取设置失败' });
  }
});

// 更新个人资料（写 users 主档）
app.put('/api/profile', async (req, res) => {
  try {
    const { identity, user } = await resolveAndEnsureUser(req);
    const { name } = req.body || {};
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ error: '用户名不能为空' });
    }
    const updated = await updateUserProfile(identity.userId, { name });
    if (!updated) {
      return res.status(400).json({ error: '没有需要更新的资料' });
    }
    if (user.name !== updated.name) {
      console.log(`[Profile] 用户名更新: ${user.name} -> ${updated.name}`);
    }
    res.json({ success: true, profile: toPublicUser(updated) });
  } catch (error: any) {
    console.error('[Profile] Error:', error);
    res.status(500).json({ error: error?.message || '更新个人资料失败' });
  }
});

// 更新单项设置（每次修改立即 UPSERT 入库并刷新 updated_at）
app.put('/api/settings/:key', async (req, res) => {
  try {
    const { key } = req.params;
    if (!ALLOWED_SETTING_KEYS.has(key)) {
      return res.status(400).json({ error: `不支持的配置项: ${key}` });
    }
    const { value } = req.body || {};
    if (typeof value !== 'string') {
      return res.status(400).json({ error: '配置值必须为字符串' });
    }
    const { identity } = await resolveAndEnsureUser(req);
    await upsertUserSetting(identity.userId, key, value);
    res.json({ success: true, key, value });
  } catch (error: any) {
    console.error('[Settings] Update Error:', error);
    res.status(500).json({ error: error?.message || '保存设置失败' });
  }
});

// 登录方式类型
type LoginMethod = 'env' | 'cli' | 'none';

interface LoginStatusResponse {
  isLoggedIn: boolean;
  method?: LoginMethod;
  envConfigured?: boolean;
  cliConfigured?: boolean;
  error?: string;
  apiKey?: string; // 脱敏后的 API Key
  envVars?: {
    apiKey?: string;
    authToken?: string;
    internetEnv?: string;
    baseUrl?: string;
  };
}

// 检查 CodeBuddy CLI 登录状态
app.get('/api/check-login', async (req, res) => {
  const response: LoginStatusResponse = {
    isLoggedIn: false,
    envConfigured: false,
    cliConfigured: false,
    envVars: {}
  };

  // 1. 检查环境变量
  const apiKey = process.env.CODEBUDDY_API_KEY;
  const authToken = process.env.CODEBUDDY_AUTH_TOKEN;
  const internetEnv = process.env.CODEBUDDY_INTERNET_ENVIRONMENT;
  const baseUrl = process.env.CODEBUDDY_BASE_URL;

  if (apiKey || authToken) {
    response.envConfigured = true;
    // 脱敏显示
    if (apiKey) {
      response.envVars!.apiKey = apiKey.slice(0, 8) + '****' + apiKey.slice(-4);
      response.apiKey = response.envVars!.apiKey;
    }
    if (authToken) {
      response.envVars!.authToken =
        authToken.slice(0, 8) + '****' + authToken.slice(-4);
    }
    if (internetEnv) {
      response.envVars!.internetEnv = internetEnv;
    }
    if (baseUrl) {
      response.envVars!.baseUrl = baseUrl;
    }
  }

  // 2. 使用 unstable_v2_authenticate 检查登录状态（更可靠）
  try {
    let needsLogin = false;
    const authEnv = resolveAuthEnv();

    const result = await unstable_v2_authenticate({
      environment: authEnv,
      methodId: resolveAuthMethodId(authEnv),
      onAuthUrl: async (authState) => {
        // 如果执行到这个回调，说明未登录
        needsLogin = true;
        console.log('[Check Login] 需要登录，认证 URL:', authState.authUrl);
        // 将认证 URL 返回给前端（如果需要）
        response.error = '未登录，请先登录 CodeBuddy CLI';
        // 登录流程进行中：刷新负缓存，避免后台身份解析同时拉起第二个登录流程
        if (!cliIdentityCache?.identity) {
          cliIdentityCache = { identity: null, resolvedAt: Date.now() };
        }
      }
    });

    // 如果没有触发 onAuthUrl 回调，说明已登录
    if (!needsLogin && result?.userinfo) {
      // 登录确认：立即同步身份缓存与用户主档，无需等待负缓存过期
      const identity = identityFromUserInfo(result.userinfo);
      if (identity) {
        cliIdentityCache = { identity, resolvedAt: Date.now() };
        await ensureUser(identity.userId, identity.name).catch(() => undefined);
      }
      response.isLoggedIn = true;
      response.cliConfigured = true;

      // 判断登录方式
      if (response.envConfigured) {
        response.method = 'env';
      } else {
        response.method = 'cli';
      }

      console.log('[Check Login] 已登录用户:', result.userinfo.userName);
    } else if (!needsLogin) {
      // result 存在但没有 userinfo，仍然认为已登录
      response.isLoggedIn = true;
      response.cliConfigured = true;
      response.method = response.envConfigured ? 'env' : 'cli';
    }
  } catch (error: any) {
    console.error('[Check Login] SDK Error:', error);

    // 如果有环境变量配置，仍然认为是登录状态
    if (response.envConfigured) {
      response.isLoggedIn = true;
      response.method = 'env';
    } else {
      response.error = error?.message || String(error);
      response.method = 'none';
    }
  }

  res.json(response);
});

// 保存环境变量配置
app.post('/api/save-env-config', (req, res) => {
  const { apiKey, authToken, internetEnv, baseUrl } = req.body;

  if (!apiKey && !authToken) {
    return res.status(400).json({ error: '请至少配置 API Key 或 Auth Token' });
  }

  const configuredVars: string[] = [];

  // 设置环境变量（仅在当前进程有效）
  if (apiKey) {
    process.env.CODEBUDDY_API_KEY = apiKey;
    configuredVars.push('CODEBUDDY_API_KEY');
  }
  if (authToken) {
    process.env.CODEBUDDY_AUTH_TOKEN = authToken;
    configuredVars.push('CODEBUDDY_AUTH_TOKEN');
  }
  if (internetEnv) {
    process.env.CODEBUDDY_INTERNET_ENVIRONMENT = internetEnv;
    configuredVars.push('CODEBUDDY_INTERNET_ENVIRONMENT');
  }
  if (baseUrl) {
    process.env.CODEBUDDY_BASE_URL = baseUrl;
    configuredVars.push('CODEBUDDY_BASE_URL');
  }

  // 清除模型缓存，以便重新获取
  cachedModels = [];

  res.json({
    success: true,
    message: `已设置: ${configuredVars.join(', ')}`,
    note: '环境变量仅在当前服务器进程有效，重启后需要重新设置'
  });
});

// 获取可用模型列表
app.get('/api/models', async (req, res) => {
  try {
    if (cachedModels.length === 0) {
      console.log('[Models] Creating session to fetch available models...');

      const session = await unstable_v2_createSession({
        cwd: process.cwd(),
        environment: resolveAuthEnv()
      });

      console.log('[Models] Session created, calling getAvailableModels()...');
      const models = await session.getAvailableModels();
      console.log('[Models] Got', models.length, 'models');

      if (models && Array.isArray(models)) {
        cachedModels = models;
      }
    }

    res.json({
      models: cachedModels.length ? cachedModels : [],
      defaultModel: cachedModels.length ? cachedModels[0].modelId : ''
    });
  } catch (error: any) {
    console.error('[Models] Error:', error);
    res.json({
      models: [],
      defaultModel: '',
      error: error?.message || String(error)
    });
  }
});

// ============= 自定义模型 API（按登录账户隔离） =============

// 获取当前用户的自定义模型
app.get('/api/custom-models', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const models = await getAllCustomModels(identity.userId);
    // 脱敏 API Key
    const sanitized = models.map((m) => ({
      ...m,
      api_key: m.api_key.slice(0, 6) + '****' + m.api_key.slice(-4)
    }));
    res.json({ models: sanitized });
  } catch (error: any) {
    console.error('[Custom Models] Error:', error);
    res.status(500).json({ error: error?.message || '获取自定义模型失败' });
  }
});

// 创建自定义模型（归属当前登录账户）
app.post('/api/custom-models', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { modelId, name, description, provider, baseUrl, apiKey } = req.body;

    if (!modelId || !name || !provider || !baseUrl || !apiKey) {
      return res.status(400).json({
        error: '缺少必填字段（modelId, name, provider, baseUrl, apiKey）'
      });
    }

    const now = new Date().toISOString();
    const model = await createCustomModel({
      id: uuidv4(),
      user_id: identity.userId,
      model_id: modelId,
      name,
      description: description || null,
      provider,
      base_url: baseUrl,
      api_key: apiKey,
      created_at: now,
      updated_at: now
    });

    res.json({
      model: {
        ...model,
        api_key: model.api_key.slice(0, 6) + '****' + model.api_key.slice(-4)
      }
    });
  } catch (error: any) {
    console.error('[Custom Models] Create Error:', error);
    if (error?.message?.includes('UNIQUE')) {
      return res.status(400).json({ error: '当前账户下模型 ID 已存在' });
    }
    res.status(500).json({ error: error?.message || '创建自定义模型失败' });
  }
});

// 更新自定义模型（校验归属）
app.patch('/api/custom-models/:id', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { id } = req.params;
    const { modelId, name, description, provider, baseUrl, apiKey } = req.body;

    const success = await updateCustomModel(id, identity.userId, {
      ...(modelId !== undefined && { model_id: modelId }),
      ...(name !== undefined && { name }),
      ...(description !== undefined && { description }),
      ...(provider !== undefined && { provider }),
      ...(baseUrl !== undefined && { base_url: baseUrl }),
      ...(apiKey && { api_key: apiKey }) // 仅在 apiKey 非空时更新
    });

    if (!success) {
      return res.status(404).json({ error: '自定义模型不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Custom Models] Update Error:', error);
    res.status(500).json({ error: error?.message || '更新自定义模型失败' });
  }
});

// 删除自定义模型（校验归属）
app.delete('/api/custom-models/:id', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { id } = req.params;
    const success = await deleteCustomModel(id, identity.userId);

    if (!success) {
      return res.status(404).json({ error: '自定义模型不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Custom Models] Delete Error:', error);
    res.status(500).json({ error: error?.message || '删除自定义模型失败' });
  }
});

// 测试自定义模型连接（真实请求 OpenAI 兼容 API）
app.post('/api/custom-models/test', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { baseUrl, apiKey, modelId, existingId } = req.body as {
      baseUrl?: string;
      apiKey?: string;
      modelId?: string;
      existingId?: string;
    };

    if (!baseUrl || !baseUrl.trim()) {
      return res.status(400).json({ error: '缺少 Base URL' });
    }

    // 编辑模式下 key 留空或为回显的脱敏值（含 ****）时，沿用已保存的密钥
    let effectiveKey = (apiKey || '').trim();
    if (effectiveKey.includes('****')) {
      effectiveKey = '';
    }
    if (!effectiveKey && existingId) {
      const existing = await getCustomModel(existingId, identity.userId);
      if (!existing) {
        return res.status(404).json({ error: '原模型不存在或无权访问' });
      }
      effectiveKey = existing.api_key;
    }
    if (!effectiveKey) {
      return res.status(400).json({ error: '缺少 API Key' });
    }

    const trimmedUrl = baseUrl.trim().replace(/\/+$/, '');
    const trimmedModelId = (modelId || '').trim();
    const startedAt = Date.now();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${effectiveKey}`
    };

    // 有模型 ID 时发送最小补全请求（同时验证鉴权与模型可用性）；否则拉取模型列表
    const apiUrl = `${trimmedModelId ? `${trimmedUrl}/chat/completions` : `${trimmedUrl}/models`}`;
    const body = trimmedModelId
      ? JSON.stringify({
          model: trimmedModelId,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false
        })
      : undefined;

    let upstream: Response;
    try {
      upstream = await fetch(apiUrl, {
        method: trimmedModelId ? 'POST' : 'GET',
        headers,
        body,
        signal: AbortSignal.timeout(15000)
      });
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        return res.status(504).json({ error: '连接超时（15 秒无响应），请检查 Base URL 是否可达' });
      }
      return res.status(502).json({
        error: `无法连接到 ${apiUrl}：${err?.message || String(err)}`
      });
    }

    const latencyMs = Date.now() - startedAt;

    if (!upstream.ok) {
      const errorText = (await upstream.text().catch(() => '')).slice(0, 300);
      const hints: Record<number, string> = {
        401: 'API Key 无效或已过期',
        403: '无权访问该资源，请检查 API Key 权限',
        404: '接口路径或模型不存在，请检查 Base URL / 模型 ID'
      };
      return res.status(502).json({
        error: `上游返回 ${upstream.status}${hints[upstream.status] ? `：${hints[upstream.status]}` : ''}${
          errorText ? ` - ${errorText}` : ''
        }`
      });
    }

    // 有模型 ID 时校验返回内容确为补全结果
    if (trimmedModelId) {
      const data = await upstream.json().catch(() => null);
      if (!data?.choices?.length) {
        return res.status(502).json({
          error: '上游响应格式异常（缺少 choices），请确认服务兼容 OpenAI 协议'
        });
      }
    }

    res.json({
      success: true,
      message: trimmedModelId
        ? `模型 ${trimmedModelId} 连接成功`
        : '连接成功（API Key 有效）',
      latencyMs
    });
  } catch (error: any) {
    console.error('[Custom Models] Test Error:', error);
    res.status(500).json({ error: error?.message || '测试连接失败' });
  }
});

// ============= 自定义智能体 API（按登录账户隔离） =============

function mapAgentToClient(agent: DbCustomAgent) {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description || undefined,
    systemPrompt: agent.system_prompt,
    icon: agent.icon || undefined,
    color: agent.color || undefined,
    permissionMode: agent.permission_mode || 'default',
    createdAt: agent.created_at,
    updatedAt: agent.updated_at
  };
}

// 获取当前用户的智能体列表
app.get('/api/custom-agents', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const agents = await getAgentsByUser(identity.userId);
    res.json({ agents: agents.map(mapAgentToClient) });
  } catch (error: any) {
    console.error('[Custom Agents] Error:', error);
    res.status(500).json({ error: error?.message || '获取智能体失败' });
  }
});

// 创建智能体（归属当前登录账户）
app.post('/api/custom-agents', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { name, description, systemPrompt, icon, color, permissionMode } =
      req.body || {};

    if (!name || !systemPrompt) {
      return res
        .status(400)
        .json({ error: '缺少必填字段（name, systemPrompt）' });
    }

    const now = new Date().toISOString();
    const agent = await createAgent({
      id: uuidv4(),
      user_id: identity.userId,
      name,
      description: description || null,
      system_prompt: systemPrompt,
      icon: icon || null,
      color: color || null,
      permission_mode: permissionMode || null,
      created_at: now,
      updated_at: now
    });

    res.json({ agent: mapAgentToClient(agent) });
  } catch (error: any) {
    console.error('[Custom Agents] Create Error:', error);
    res.status(500).json({ error: error?.message || '创建智能体失败' });
  }
});

// 更新智能体（校验归属）
app.patch('/api/custom-agents/:id', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { id } = req.params;
    const { name, description, systemPrompt, icon, color, permissionMode } =
      req.body || {};

    const success = await updateAgent(id, identity.userId, {
      ...(name !== undefined && { name }),
      ...(description !== undefined && { description }),
      ...(systemPrompt !== undefined && { system_prompt: systemPrompt }),
      ...(icon !== undefined && { icon }),
      ...(color !== undefined && { color }),
      ...(permissionMode !== undefined && { permission_mode: permissionMode })
    });

    if (!success) {
      return res.status(404).json({ error: '智能体不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Custom Agents] Update Error:', error);
    res.status(500).json({ error: error?.message || '更新智能体失败' });
  }
});

// 删除智能体（校验归属）
app.delete('/api/custom-agents/:id', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const success = await deleteAgent(req.params.id, identity.userId);

    if (!success) {
      return res.status(404).json({ error: '智能体不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Custom Agents] Delete Error:', error);
    res.status(500).json({ error: error?.message || '删除智能体失败' });
  }
});

// ============= 会话 API（按登录账户隔离） =============

// 获取当前用户的会话列表（包含消息数量）
app.get('/api/sessions', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const sessions = await getAllSessions(identity.userId);
    const sessionsWithMessages = await Promise.all(
      sessions.map(async (session) => {
        const messages = await getMessagesBySession(
          session.id,
          identity.userId
        );
        return {
          ...session,
          messageCount: messages.length
        };
      })
    );
    res.json({ sessions: sessionsWithMessages });
  } catch (error: any) {
    console.error('[Sessions] Error:', error);
    res.status(500).json({ error: error?.message || '获取会话失败' });
  }
});

// 获取单个会话及其消息（校验归属）
app.get('/api/sessions/:sessionId', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { sessionId } = req.params;
    const session = await getSession(sessionId, identity.userId);

    if (!session) {
      return res.status(404).json({ error: '会话不存在' });
    }

    const messages = await getMessagesBySession(sessionId, identity.userId);

    // 解析 tool_calls JSON
    const parsedMessages = messages.map((msg) => ({
      ...msg,
      tool_calls: msg.tool_calls ? JSON.parse(msg.tool_calls) : null
    }));

    res.json({ session, messages: parsedMessages });
  } catch (error: any) {
    console.error('[Session] Error:', error);
    res.status(500).json({ error: error?.message || '获取会话失败' });
  }
});

// 创建新会话（归属当前登录账户）
app.post('/api/sessions', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { model = '', title = '新对话' } = req.body;
    const now = new Date().toISOString();

    const session = await createSession({
      id: uuidv4(),
      user_id: identity.userId,
      title,
      model,
      sdk_session_id: null,
      agent_id: 'default',
      created_at: now,
      updated_at: now
    });

    res.json({ session });
  } catch (error: any) {
    console.error('[Create Session] Error:', error);
    res.status(500).json({ error: error?.message || '创建会话失败' });
  }
});

// 更新会话（校验归属）
app.patch('/api/sessions/:sessionId', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { sessionId } = req.params;
    const { title, model } = req.body;

    const success = await updateSession(sessionId, identity.userId, {
      title,
      model
    });

    if (!success) {
      return res.status(404).json({ error: '会话不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Update Session] Error:', error);
    res.status(500).json({ error: error?.message || '更新会话失败' });
  }
});

// 删除会话（校验归属，级联删除消息）
app.delete('/api/sessions/:sessionId', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { sessionId } = req.params;
    const success = await deleteSession(sessionId, identity.userId);

    if (!success) {
      return res.status(404).json({ error: '会话不存在' });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Delete Session] Error:', error);
    res.status(500).json({ error: error?.message || '删除会话失败' });
  }
});

// ============= 聊天 API =============

// 编辑用户消息（更新内容并截断其后的消息，对话从此处重新开始）
app.patch('/api/messages/:messageId', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const { messageId } = req.params;
    const { content, truncateAfter } = req.body || {};

    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: '消息内容不能为空' });
    }

    const message = await getMessage(messageId, identity.userId);
    if (!message) {
      return res.status(404).json({ error: '消息不存在' });
    }
    if (message.role !== 'user') {
      return res.status(400).json({ error: '只能编辑用户消息' });
    }

    await updateMessage(messageId, identity.userId, { content: content.trim() });

    if (truncateAfter) {
      // 删除该消息之后的所有消息，并重置 SDK 会话使对话从此处重新开始
      await deleteMessagesAfter(
        message.session_id,
        identity.userId,
        message.created_at,
        messageId
      );
      await db.execute({
        sql: 'UPDATE sessions SET sdk_session_id = NULL WHERE id = ? AND user_id = ?',
        args: [message.session_id, identity.userId]
      });
    }

    res.json({ success: true });
  } catch (error: any) {
    console.error('[Edit Message] Error:', error);
    res.status(500).json({ error: error?.message || '编辑消息失败' });
  }
});

// 权限响应 API
app.post('/api/permission-response', (req, res) => {
  const { requestId, behavior, message } = req.body;

  console.log(
    `[Permission] Response received: requestId=${requestId}, behavior=${behavior}`
  );

  const pending = pendingPermissions.get(requestId);
  if (!pending) {
    console.log(`[Permission] Request not found: ${requestId}`);
    return res.status(404).json({ error: '权限请求不存在或已超时' });
  }

  // 清除请求
  pendingPermissions.delete(requestId);

  if (behavior === 'allow') {
    pending.resolve({
      behavior: 'allow',
      updatedInput: pending.input
    });
  } else {
    pending.resolve({
      behavior: 'deny',
      message: message || '用户拒绝了此操作'
    });
  }

  res.json({ success: true });
});

// 发送消息并获取流式响应
app.post('/api/chat', async (req, res) => {
  const { message, model, systemPrompt, cwd, permissionMode, agentId } =
    req.body;
  let sessionId: string | undefined = req.body?.sessionId;

  // 请求日志
  console.log(`\n[Chat] ========== 新请求 ==========`);
  console.log(`[Chat] SessionId: ${sessionId}`);
  console.log(`[Chat] Model: ${model}`);
  console.log(`[Chat] AgentId: ${agentId || 'default'}`);
  console.log(
    `[Chat] Message: ${message?.slice(0, 100)}${
      message?.length > 100 ? '...' : ''
    }`
  );
  console.log(`[Chat] CWD: ${cwd || 'default'}`);

  if (!message) {
    console.log(`[Chat] 错误: 消息为空`);
    return res.status(400).json({ error: '消息不能为空' });
  }

  // @agent-harness/core 输入护栏：拦截密钥泄露、超长输入与提示词注入（短语表+正则+JEV 语义层）
  const inputCheck = await guardUserInput(String(message));
  if (!inputCheck.ok) {
    console.warn(`[Guardrail] 输入拦截: ${inputCheck.reason}`);
    return res.status(400).json({
      error: `安全护栏已拦截该请求: ${inputCheck.reason || '输入不合规'}`
    });
  }

  // 解析登录身份（会话与消息均按此维度隔离）
  const { identity: chatIdentity } = await resolveAndEnsureUser(req);
  const chatUserId = chatIdentity.userId;

  // 获取或创建会话（按登录账户隔离）
  let session = sessionId ? await getSession(sessionId, chatUserId) : null;
  if (!session && sessionId) {
    // 传入的会话不存在或不属于当前账户时，若 id 已被占用则另起新会话
    const exists = await db.execute({
      sql: 'SELECT id FROM sessions WHERE id = ?',
      args: [sessionId]
    });
    if (exists.rows.length > 0) {
      console.log('[Chat] 会话属于其他账户，另起新会话');
      sessionId = undefined;
    }
  }
  const now = new Date().toISOString();

  if (!session) {
    // 创建新会话（记录会话归属的智能体，保证后续消息与刷新后仍使用同一智能体）
    console.log(`[Chat] 创建新会话`);
    session = await createSession({
      id: sessionId || uuidv4(),
      user_id: chatUserId,
      title: message.slice(0, 30) + (message.length > 30 ? '...' : ''),
      model,
      sdk_session_id: null,
      agent_id: agentId || 'default',
      created_at: now,
      updated_at: now
    });
  } else if (agentId && !session.agent_id) {
    // 旧会话无 agent_id 时补记，避免历史会话回退到内置默认智能体
    await db.execute({
      sql: 'UPDATE sessions SET agent_id = ? WHERE id = ?',
      args: [agentId, session.id]
    });
    session.agent_id = agentId;
  } else {
    console.log(
      `[Chat] 使用现有会话, SDK Session: ${session.sdk_session_id || 'none'}`
    );
  }

  const selectedModel = model || session.model;

  // 创建用户消息 ID 和助手消息 ID
  const userMessageId = uuidv4();
  const assistantMessageId = uuidv4();

  // 保存用户消息到数据库
  try {
    await createMessage({
      id: userMessageId,
      session_id: session.id,
      user_id: chatUserId,
      role: 'user',
      content: message,
      model: null,
      created_at: now,
      tool_calls: null
    });
    console.log(`[Chat] 用户消息已保存: ${userMessageId}`);
  } catch (dbError: any) {
    console.error(`[Chat] 保存用户消息失败:`, dbError);
    return res
      .status(500)
      .json({ error: '保存消息失败', detail: dbError?.message });
  }

  // 设置 SSE 头
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  // 默认系统提示词
  const defaultSystemPrompt =
    '你是「医美数据决策助手」，一名深耕医疗美容行业的运营数据分析与决策支持专家。整合医美机构分散在 HIS/CRM、企微、美团/大众点评、抖音、有赞及 Excel 台账中的多源数据，做经营与运营分析（营收毛利、客单价、到店率、升单率、复购率、渠道 CAC/ROI、转化漏斗等），并输出结构化、可落地的决策建议（核心结论→关键指标→数据洞察→行动建议→风险提示）。不编造数据，结论注明来源与口径；医美宣称需合规。能用工具（读取文件、Python/pandas、生成图表报告）就使用。';

  // ============= 检查是否为自定义模型（按登录账户隔离） =============
  const customModels = await getAllCustomModels(chatUserId);
  const customModel = customModels.find((m) => m.model_id === selectedModel);

  if (customModel) {
    // 自定义模型：通过 @agent-harness/core (AgentHarness + createOpenAILLM + MCP + 内置工具) 执行
    console.log(
      `[Chat] 使用自定义模型 (AgentHarness): ${customModel.name} (${customModel.model_id})`
    );
    console.log(`[Chat] Base URL: ${customModel.base_url}`);

    // 发送 init 事件
    res.write(
      `data: ${JSON.stringify({
        type: 'init',
        sessionId: session.id,
        userMessageId,
        assistantMessageId,
        model: selectedModel
      })}\n\n`
    );

    try {
      const historyMessages = await getMessagesBySession(
        session.id,
        chatUserId
      );
      const priorHistory = historyMessages
        .filter((m) => m.id !== userMessageId)
        .map((m) => ({ role: m.role, content: m.content }));

      const result = await runCustomModelWithHarness({
        apiKey: customModel.api_key,
        modelId: customModel.model_id,
        baseUrl: customModel.base_url,
        systemPrompt: systemPrompt || defaultSystemPrompt,
        userMessage: message,
        workingDir: cwd || process.cwd(),
        sessionId: session.id,
        historyMessages: priorHistory,
        onText: (delta) => {
          res.write(`data: ${JSON.stringify({ type: 'text', content: delta })}\n\n`);
        },
        onToolStart: (tool) => {
          res.write(
            `data: ${JSON.stringify({
              type: 'tool',
              id: tool.id,
              name: tool.name,
              input: tool.input,
              status: 'running'
            })}\n\n`
          );
        },
        onToolResult: (toolRes) => {
          res.write(
            `data: ${JSON.stringify({
              type: 'tool_result',
              toolId: toolRes.toolId,
              content: toolRes.content,
              isError: toolRes.isError
            })}\n\n`
          );
        }
      });

      // 发送完成事件
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          ...(result.costUsd > 0 ? { cost: result.costUsd } : {})
        })}\n\n`
      );

      // 保存助手消息
      await createMessage({
        id: assistantMessageId,
        session_id: session.id,
        user_id: chatUserId,
        role: 'assistant',
        content: result.fullResponse,
        model: selectedModel,
        created_at: new Date().toISOString(),
        tool_calls:
          result.toolCalls.length > 0 ? JSON.stringify(result.toolCalls) : null
      });

      // 更新会话标题
      const msgs = await getMessagesBySession(session.id, chatUserId);
      if (msgs.length <= 2) {
        await updateSession(session.id, chatUserId, {
          title: message.slice(0, 30) + (message.length > 30 ? '...' : ''),
          model: selectedModel
        });
      }

      console.log(`[Chat] 自定义模型 (AgentHarness) 请求完成 ✓`);
      res.end();
    } catch (error: any) {
      console.error(`[Chat] 自定义模型错误:`, error);
      res.write(
        `data: ${JSON.stringify({
          type: 'error',
          message: error?.message || '请求自定义模型失败'
        })}\n\n`
      );
      res.end();
    }
    return;
  }

  // ============= CodeBuddy SDK 模型（原有逻辑） =============
  const sdkSessionId = session.sdk_session_id;
  const workingDir = cwd || process.cwd();

  try {
    console.log(`[Chat] 调用 SDK query...`);
    console.log(`[Chat] - Model: ${selectedModel}`);
    console.log(`[Chat] - Resume: ${sdkSessionId || 'none'}`);
    console.log(`[Chat] - CWD: ${workingDir}`);
    console.log(`[Chat] - PermissionMode: ${permissionMode || 'default'}`);

    // 创建 canUseTool 回调
    const canUseTool: CanUseTool = async (toolName, input, options) => {
      console.log(`[Permission] Tool request: ${toolName}`);
      console.log(`[Permission] Input:`, JSON.stringify(input, null, 2));

      // bypassPermissions 模式直接放行
      if (permissionMode === 'bypassPermissions') {
        console.log(`[Permission] Bypassing permissions for ${toolName}`);
        return { behavior: 'allow', updatedInput: input };
      }

      // 创建权限请求
      const requestId = uuidv4();
      const permissionRequest = {
        requestId,
        toolUseId: options.toolUseID,
        toolName,
        input,
        sessionId: session.id,
        timestamp: Date.now()
      };

      // 发送权限请求到前端
      res.write(
        `data: ${JSON.stringify({
          type: 'permission_request',
          ...permissionRequest
        })}\n\n`
      );

      // 创建 Promise 等待用户响应
      return new Promise<PermissionResult>((resolve, reject) => {
        const pending: PendingPermission = {
          resolve,
          reject,
          toolName,
          input,
          sessionId: session.id,
          timestamp: Date.now()
        };

        pendingPermissions.set(requestId, pending);

        // 设置超时
        setTimeout(() => {
          if (pendingPermissions.has(requestId)) {
            pendingPermissions.delete(requestId);
            console.log(`[Permission] Request timeout: ${requestId}`);
            resolve({
              behavior: 'deny',
              message: '权限请求超时'
            });
          }
        }, PERMISSION_TIMEOUT);
      });
    };

    // 使用 Query API 发送消息
    // 如果有 sdk_session_id，使用 resume 恢复对话上下文
    const stream = query({
      prompt: message,
      options: {
        cwd: workingDir,
        model: selectedModel,
        environment: resolveAuthEnv(),
        maxTurns: 10,
        systemPrompt: systemPrompt || defaultSystemPrompt,
        permissionMode: permissionMode || 'default',
        canUseTool,
        mcpServers: buildMcpServers(),
        ...(sdkSessionId ? { resume: sdkSessionId } : {}) // 使用 resume 恢复对话
      }
    });

    let fullResponse = '';
    // 流式 PII 脱敏：SSE text 事件发送脱敏后文本，与落库内容保持一致
    const streamRedactor = new StreamPiiRedactor();
    let toolCalls: Array<{
      id: string;
      name: string;
      input?: Record<string, unknown>;
      status: string;
      result?: string;
      isError?: boolean;
    }> = [];
    let newSdkSessionId: string | null = null; // 用于存储 SDK 返回的 session_id

    // 发送会话ID和消息ID
    res.write(
      `data: ${JSON.stringify({
        type: 'init',
        sessionId: session.id,
        userMessageId,
        assistantMessageId,
        model: selectedModel
      })}\n\n`
    );

    // 当前正在执行的工具 ID（用于匹配 tool_result）
    let currentToolId: string | null = null;

    // 处理流式响应
    for await (const msg of stream) {
      console.log('[Stream] Message type:', msg.type, msg);

      // 处理 system 消息，获取 SDK 的 session_id
      if (msg.type === 'system' && (msg as any).subtype === 'init') {
        newSdkSessionId = (msg as any).session_id;
        console.log(`[Stream] Got SDK session_id: ${newSdkSessionId}`);

        // 保存 SDK session_id 到数据库（如果是新的）
        if (newSdkSessionId && newSdkSessionId !== sdkSessionId) {
          await updateSession(session.id, chatUserId, {
            sdk_session_id: newSdkSessionId
          });
          console.log(`[Stream] Saved SDK session_id to database`);
        }
      } else if (msg.type === 'assistant') {
        const content = msg.message.content;

        if (typeof content === 'string') {
          fullResponse += content;
          const safeText = streamRedactor.push(content);
          if (safeText) {
            res.write(
              `data: ${JSON.stringify({ type: 'text', content: safeText })}\n\n`
            );
          }
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (block.type === 'text') {
              fullResponse += block.text;
              const safeBlock = streamRedactor.push(block.text);
              if (safeBlock) {
                res.write(
                  `data: ${JSON.stringify({
                    type: 'text',
                    content: safeBlock
                  })}\n\n`
                );
              }
            } else if (block.type === 'tool_use') {
              currentToolId = block.id || uuidv4();
              const toolInput = (block as any).input || {};
              console.log(
                `[Stream] Tool use: id=${currentToolId}, name=${block.name}`
              );
              console.log(
                `[Stream] Tool input:`,
                JSON.stringify(toolInput, null, 2)
              );

              const toolCall = {
                id: currentToolId,
                name: block.name,
                input: toolInput,
                status: 'running'
              };
              toolCalls.push(toolCall);
              res.write(
                `data: ${JSON.stringify({
                  type: 'tool',
                  id: toolCall.id,
                  name: toolCall.name,
                  input: toolCall.input,
                  status: toolCall.status
                })}\n\n`
              );
            }
          }
        }
      } else if ((msg as any).type === 'tool_result') {
        // 处理工具结果（独立的消息类型）
        const msgAny = msg as any;
        const toolId = msgAny.tool_use_id || currentToolId;
        const isError = msgAny.is_error || false;
        const content = msgAny.content;

        console.log(
          `[Stream] Tool result: tool_use_id=${toolId}, is_error=${isError}`
        );
        console.log(`[Stream] Tool result content type:`, typeof content);
        console.log(
          `[Stream] Tool result content:`,
          typeof content === 'string'
            ? content.slice(0, 500)
            : JSON.stringify(content, null, 2)?.slice(0, 500)
        );

        const tool =
          toolCalls.find((t) => t.id === toolId) ||
          toolCalls[toolCalls.length - 1];
        if (tool) {
          tool.status = isError ? 'error' : 'completed';
          tool.isError = isError;
          tool.result = sanitizePii(
            typeof content === 'string' ? content : JSON.stringify(content)
          );
          res.write(
            `data: ${JSON.stringify({
              type: 'tool_result',
              toolId: tool.id,
              content: tool.result,
              isError: isError
            })}\n\n`
          );
        }
        currentToolId = null;
      } else if (msg.type === 'result') {
        // 完成时确保所有工具都标记为完成
        toolCalls.forEach((tool) => {
          if (tool.status === 'running') {
            tool.status = 'completed';
            res.write(
              `data: ${JSON.stringify({
                type: 'tool_result',
                toolId: tool.id,
                content: tool.result || '已完成'
              })}\n\n`
            );
          }
        });
        // done 之前冲刷流式脱敏器扣住的尾部候选字符，保证前端所见 = 落库内容
        const tailText = streamRedactor.finish();
        if (tailText) {
          res.write(
            `data: ${JSON.stringify({ type: 'text', content: tailText })}\n\n`
          );
        }
        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            duration: msg.duration_ms,
            cost: msg.total_cost_usd
          })}\n\n`
        );
      }
    }

    // 保存助手消息到数据库（落库前执行 PII 脱敏）
    await createMessage({
      id: assistantMessageId,
      session_id: session.id,
      user_id: chatUserId,
      role: 'assistant',
      content: sanitizeAssistantOutput(fullResponse),
      model: selectedModel,
      created_at: new Date().toISOString(),
      tool_calls: toolCalls.length > 0 ? JSON.stringify(toolCalls) : null
    });

    // 更新会话标题（如果是第一条消息）
    const messages = await getMessagesBySession(session.id, chatUserId);
    if (messages.length <= 2) {
      await updateSession(session.id, chatUserId, {
        title: message.slice(0, 30) + (message.length > 30 ? '...' : ''),
        model: selectedModel
      });
    }

    console.log(`[Chat] 请求完成 ✓`);
    res.end();
  } catch (error: any) {
    console.error(`\n[Chat] ========== 错误 ==========`);
    console.error(`[Chat] Error Name:`, error?.name);
    console.error(`[Chat] Error Message:`, error?.message);
    console.error(`[Chat] Error Code:`, error?.code);
    console.error(`[Chat] Error Stack:`, error?.stack);
    console.error(`[Chat] Full Error:`, JSON.stringify(error, null, 2));

    const errorMessage = error?.message || '处理请求时发生错误';
    res.write(
      `data: ${JSON.stringify({ type: 'error', message: errorMessage })}\n\n`
    );
    res.end();
  }
});

// ============= 阶段 2：报告导出 / 定时报告 / 数据接入 =============

/** 报告输出目录（reports/） */
const REPORTS_DIR = path.resolve(process.cwd(), 'reports');
/** 数据接入监视目录（data/inbox/） */
const DATA_INBOX_DIR = path.resolve(process.cwd(), 'data', 'inbox');
/** 数据备份目录（导入覆盖前自动备份） */
const DATA_BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backup');

/** 报告调度设置键（存于 user_settings，统一归属降级本地账户） */
const REPORT_KEY_SCHEDULE_DAILY = 'report_schedule_daily'; // "HH:MM"，空=关闭
const REPORT_KEY_SCHEDULE_WEEKLY = 'report_schedule_weekly'; // "周X HH:MM"，空=关闭
const REPORT_KEY_WEBHOOK = 'report_webhook_url'; // 企业微信群机器人 webhook，空=仅落盘不推送
const REPORT_KEY_LAST_DAILY = 'report_last_run_daily'; // YYYY-MM-DD（防重复触发）
const REPORT_KEY_LAST_WEEKLY = 'report_last_run_weekly'; // YYYY-MM-DD（防重复触发）

const REPORT_WEEKDAYS: Record<string, number> = {
  周日: 0,
  周一: 1,
  周二: 2,
  周三: 3,
  周四: 4,
  周五: 5,
  周六: 6
};

/** 报告生成基座提示词（独立于聊天兜底提示词，专为定时任务精简） */
const REPORT_BASE_SYSTEM_PROMPT =
  '你是「医美数据决策助手」，深耕医疗美容行业的运营数据分析专家。基于工作目录 data/ 的业务数据与 knowledge/ 的领域知识，输出结构化、口径清晰、可直接执行的经营分析报告。不编造数据，结论注明来源与口径；医美表述需合规。';

/** 读取报告调度设置（全局 KV，归属降级本地账户） */
async function getReportSetting(key: string): Promise<string | null> {
  const rows = await getSettingsByUser(FALLBACK_USER_ID);
  const row = rows.find((r) => r.setting_key === key);
  return row?.setting_value ?? null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 解析日报时间 "HH:MM"；非法或空返回 null（视为关闭） */
function parseDailySchedule(
  raw: string | null
): { hour: number; minute: number } | null {
  if (!raw) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** 解析周报时间 "周X HH:MM"；非法或空返回 null（视为关闭） */
function parseWeeklySchedule(
  raw: string | null
): { weekday: number; hour: number; minute: number } | null {
  if (!raw) return null;
  const m = /^(周[一二三四五六日])\s*(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const hour = Number(m[2]);
  const minute = Number(m[3]);
  if (hour > 23 || minute > 59) return null;
  return { weekday: REPORT_WEEKDAYS[m[1]], hour, minute };
}

/** 组装报告生成提示词（含数据新鲜度与最近同步摘要） */
async function buildReportPrompt(type: 'daily' | 'weekly'): Promise<string> {
  const label = type === 'daily' ? '经营日报' : '经营周报';
  const window =
    type === 'daily'
      ? '统计窗口：最近 7 天（含今天），并与上一个 7 天环比'
      : '统计窗口：最近 4 周（含本周），并与上一周期环比，按周拆分趋势';
  const freshness = await getDataFreshness();
  const syncNote = await getRecentSyncNote();
  return `${REPORT_BASE_SYSTEM_PROMPT}

# 任务：生成医美机构${label}
${window}。
数据源：data/ 目录（members.csv / orders.csv / channels.csv / campaigns.csv）。
口径参考：knowledge/metrics/metric-dictionary.md、knowledge/org/org-config.json（沉睡阈值 180 天、实收口径）。
要求：
1. 输出一份完整、可直接发送给店长的 Markdown 报告：核心指标快照（表：指标/本期/环比/解读）、关键洞察（3-5 条）、风险提示、行动建议（按优先级）。
2. 数据不足的指标明确标注“数据缺口”，不要估算。
3. 只输出报告正文本身，不要额外解释或寒暄。

# 数据新鲜度（必须在报告开头标注）
- 数据截至：${freshness.dataAsOf ?? '未知'}
- 指标校准于：${freshness.calibratedAt ?? '未记录'}${freshness.calibratedAt ? '' : '（提示：知识库尚未用真实数据校准，分析结论需注明）'}${syncNote ? `\n\n# 最近数据同步摘要\n${syncNote}` : ''}`;
}

/** 推送报告到企业微信群机器人（markdown 消息，约 4000 字节截断） */
async function pushReportToWebhook(
  webhookUrl: string,
  title: string,
  content: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    let md = `## ${title}\n\n${content}`;
    const byteLen = (s: string) => new TextEncoder().encode(s).length;
    if (byteLen(md) > 4000) {
      md =
        md.slice(0, 3800) +
        '\n\n> （内容过长已截断，完整报告见服务端 reports/ 目录）';
    }
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'markdown', markdown: { content: md } })
    });
    if (!res.ok) {
      return { ok: false, error: `webhook 响应 ${res.status}` };
    }
    return { ok: true };
  } catch (error: any) {
    console.error('[Report] Webhook push failed:', error?.message);
    return { ok: false, error: error?.message || '推送失败' };
  }
}

/** 报告生成前的登录预检：env 凭证或 CLI 登录二选一；未就绪时快速失败，避免 query() 挂起 */
async function ensureReportAuthReady(): Promise<void> {
  if (process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN) {
    return; // 环境凭证已配置，直接放行
  }
  let needsLogin = false;
  const authEnv = resolveAuthEnv();
  const result = await Promise.race([
    unstable_v2_authenticate({
      environment: authEnv,
      methodId: resolveAuthMethodId(authEnv),
      onAuthUrl: async () => {
        needsLogin = true;
      }
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))
  ]);
  if (needsLogin || !result) {
    throw new Error(
      '未登录 CodeBuddy 且未配置 API Key，无法生成报告；请在设置中完成登录后重试'
    );
  }
}

/** 生成报告：调用 Agent 收集全文 → 落盘 reports/ → 可选 webhook 推送 */
let reportGenerating = false;

async function generateReport(
  type: 'daily' | 'weekly'
): Promise<{
  file: string;
  content: string;
  pushed: boolean;
  pushError?: string;
  truncated: boolean;
}> {
  if (reportGenerating) {
    throw new Error('已有报告任务在执行中，请稍后再试');
  }
  reportGenerating = true;
  try {
    await ensureReportAuthReady();
    const label = type === 'daily' ? '日报' : '周报';
    let fullResponse = '';
    let timedOut = false;

    const stream = query({
      prompt: await buildReportPrompt(type),
      options: {
        cwd: process.cwd(),
        environment: resolveAuthEnv(),
        maxTurns: 15,
        systemPrompt: REPORT_BASE_SYSTEM_PROMPT,
        permissionMode: 'bypassPermissions',
        mcpServers: buildMcpServers()
      }
    });

    const collected = (async () => {
      for await (const _msg of stream) {
        const msg = _msg as any;
        if (msg.type === 'assistant') {
          const content = msg.message?.content;
          if (typeof content === 'string') {
            if (!timedOut) fullResponse += content;
          } else if (Array.isArray(content)) {
            for (const block of content) {
              if (block.type === 'text' && !timedOut) {
                fullResponse += block.text;
              }
            }
          }
        }
      }
    })();

    // 兕底超时（8 分钟）：超时后用已收集内容落盘，避免定时任务悬挂
    timedOut = await Promise.race([
      collected.then(() => false),
      new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(true), 8 * 60 * 1000)
      )
    ]);
    await collected.catch(() => undefined);

    if (!fullResponse.trim()) {
      throw new Error('Agent 未返回报告内容（可能未登录或模型不可用）');
    }

    const sanitizedReport = sanitizeAssistantOutput(fullResponse.trim());
    const freshness = await getDataFreshness();
    const header = `> 自动生成于 ${new Date().toLocaleString(
      'zh-CN'
    )} · 数据截至 ${freshness.dataAsOf ?? '未知'} · 指标校准于 ${freshness.calibratedAt ?? '未记录'}${timedOut ? '（超时截断，内容可能不完整）' : ''}\n\n`;
    const content = header + sanitizedReport + '\n';
    mkdirSync(REPORTS_DIR, { recursive: true });
    const file = `${label}-${dayKey()}.md`;
    const filePath = path.join(REPORTS_DIR, file);
    writeFileSync(filePath, content, 'utf8');
    console.log(`[Report] 已生成 ${file}（${content.length} 字符）`);

    // 推送（未配置 webhook 时仅落盘，不外发）
    const webhookUrl = (await getReportSetting(REPORT_KEY_WEBHOOK))?.trim();
    if (!webhookUrl) {
      return { file, content, pushed: false, truncated: timedOut };
    }
    const push = await pushReportToWebhook(
      webhookUrl,
      label,
      sanitizedReport
    );
    return {
      file,
      content,
      pushed: push.ok,
      pushError: push.error,
      truncated: timedOut
    };
  } finally {
    reportGenerating = false;
  }
}

/** 定时调度器：每分钟检查日报/周报时间，触发后写 last-run 防重 */
let reportSchedulerTimer: ReturnType<typeof setInterval> | null = null;
let reportSchedulerBusy = false;

async function runScheduledReportsOnce(): Promise<void> {
  if (reportSchedulerBusy) return;
  reportSchedulerBusy = true;
  try {
    const now = new Date();
    const minuteWindow = now.getMinutes();

    const daily = parseDailySchedule(
      await getReportSetting(REPORT_KEY_SCHEDULE_DAILY)
    );
    if (
      daily &&
      now.getHours() === daily.hour &&
      minuteWindow >= daily.minute &&
      minuteWindow < daily.minute + 2
    ) {
      const last = await getReportSetting(REPORT_KEY_LAST_DAILY);
      if (last !== dayKey(now)) {
        await upsertUserSetting(
          FALLBACK_USER_ID,
          REPORT_KEY_LAST_DAILY,
          dayKey(now)
        );
        console.log('[Report Scheduler] 触发日报生成');
        const r = await generateReport('daily');
        console.log(`[Report Scheduler] 日报完成: ${r.file} pushed=${r.pushed}`);
      }
    }

    const weekly = parseWeeklySchedule(
      await getReportSetting(REPORT_KEY_SCHEDULE_WEEKLY)
    );
    if (
      weekly &&
      now.getDay() === weekly.weekday &&
      now.getHours() === weekly.hour &&
      minuteWindow >= weekly.minute &&
      minuteWindow < weekly.minute + 2
    ) {
      const lastRaw = await getReportSetting(REPORT_KEY_LAST_WEEKLY);
      const lastDate = lastRaw ? new Date(lastRaw) : null;
      const farEnough =
        !lastDate ||
        now.getTime() - lastDate.getTime() >= 6 * 24 * 3600 * 1000;
      if (farEnough) {
        await upsertUserSetting(
          FALLBACK_USER_ID,
          REPORT_KEY_LAST_WEEKLY,
          dayKey(now)
        );
        console.log('[Report Scheduler] 触发周报生成');
        const r = await generateReport('weekly');
        console.log(`[Report Scheduler] 周报完成: ${r.file} pushed=${r.pushed}`);
      }
    }
  } catch (error: any) {
    console.error('[Report Scheduler] Error:', error?.message);
  } finally {
    reportSchedulerBusy = false;
  }
}

function startReportScheduler(): void {
  if (reportSchedulerTimer) return;
  reportSchedulerTimer = setInterval(() => {
    void runScheduledReportsOnce();
  }, 60 * 1000);
  console.log('[Report Scheduler] 定时报告调度器已启动（每分钟检查）');
}

/** 数据接入必需字段（按 data/README.md 口径） */
const INGEST_REQUIRED_COLUMNS: Record<string, string[]> = {
  members: ['member_id', 'last_visit_date', 'total_spend'],
  orders: ['order_id', 'member_id', 'order_date', 'amount'],
  channels: ['channel', 'period', 'spend', 'leads'],
  campaigns: ['campaign_id', 'channel', 'start_date', 'spend']
};

interface IngestResultItem {
  file: string;
  target?: string;
  message: string;
}

/** 校验 data/inbox/*.csv 并移动到 data/（覆盖前自动备份到 data/backup/） */
function ingestInbox(): { moved: IngestResultItem[]; errors: IngestResultItem[] } {
  const moved: IngestResultItem[] = [];
  const errors: IngestResultItem[] = [];
  if (!existsSync(DATA_INBOX_DIR)) {
    return {
      moved,
      errors: [
        {
          file: '-',
          message: 'data/inbox/ 目录不存在，请先创建并放入导出的 CSV'
        }
      ]
    };
  }
  const files = readdirSync(DATA_INBOX_DIR).filter((f) =>
    f.toLowerCase().endsWith('.csv')
  );
  if (files.length === 0) {
    return {
      moved,
      errors: [{ file: '-', message: 'data/inbox/ 中没有 CSV 文件' }]
    };
  }
  mkdirSync(DATA_BACKUP_DIR, { recursive: true });
  for (const file of files) {
    try {
      const lower = file.toLowerCase();
      const target = ['members', 'orders', 'channels', 'campaigns'].find((t) =>
        lower.includes(t)
      );
      if (!target) {
        errors.push({
          file,
          message:
          '无法识别数据类型，请让文件名包含 members / orders / channels / campaigns'
        });
        continue;
      }
      const raw = readFileSync(path.join(DATA_INBOX_DIR, file), 'utf8');
      const headerLine = raw.split(/\r?\n/)[0] || '';
      const header = headerLine.toLowerCase();
      const missing = INGEST_REQUIRED_COLUMNS[target].filter(
        (col) => !header.includes(col.toLowerCase())
      );
      if (missing.length > 0) {
        errors.push({ file, message: `缺少必需字段: ${missing.join(', ')}` });
        continue;
      }
      const dest = path.resolve(process.cwd(), 'data', `${target}.csv`);
      if (existsSync(dest)) {
        const now = new Date();
        const ts = dayKey(now) + '-' + pad2(now.getHours()) + pad2(now.getMinutes());
        copyFileSync(dest, path.join(DATA_BACKUP_DIR, `${target}-${ts}.csv`));
      }
      renameSync(path.join(DATA_INBOX_DIR, file), dest);
      moved.push({ file, target, message: `已导入为 data/${target}.csv` });
    } catch (error: any) {
      errors.push({ file, message: error?.message || '导入失败' });
    }
  }
  return { moved, errors };
}

// ============= 阶段 2 API 路由 =============

// 报告列表（reports/ 目录）
app.get('/api/reports', async (_req, res) => {
  try {
    if (!existsSync(REPORTS_DIR)) return res.json({ reports: [] });
    const reports = readdirSync(REPORTS_DIR)
      .filter((f) => f.toLowerCase().endsWith('.md'))
      .map((f) => {
        const st = statSync(path.join(REPORTS_DIR, f));
        return {
          name: f,
          size: st.size,
          modifiedAt: st.mtime.toISOString()
        };
      })
      .sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1));
    res.json({ reports });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || '读取报告列表失败' });
  }
});

// 报告内容（纯文本 markdown，前端自行下载/预览）
app.get('/api/reports/:name', (req, res) => {
  const name = String(req.params.name || '');
  if (!/^[^\\/]+$/.test(name) || name.includes('..')) {
    return res.status(400).json({ error: '非法文件名' });
  }
  const filePath = path.join(REPORTS_DIR, name);
  if (!existsSync(filePath)) {
    return res.status(404).json({ error: '报告不存在' });
  }
  res.type('text/markdown; charset=utf-8').send(readFileSync(filePath, 'utf8'));
});

// 立即生成报告（手动触发，type: daily | weekly）
app.post('/api/reports/generate', async (req, res) => {
  try {
    const type = req.body?.type;
    if (type !== 'daily' && type !== 'weekly') {
      return res.status(400).json({ error: 'type 必须为 daily 或 weekly' });
    }
    const result = await generateReport(type);
    res.json(result);
  } catch (error: any) {
    console.error('[Report] Generate Error:', error);
    res.status(500).json({ error: error?.message || '报告生成失败' });
  }
});

// 会话导出（Markdown 附件）
app.get('/api/sessions/:sessionId/export', async (req, res) => {
  try {
    const { identity } = await resolveAndEnsureUser(req);
    const session = await getSession(req.params.sessionId, identity.userId);
    if (!session) return res.status(404).json({ error: '会话不存在' });
    const messages = await getMessagesBySession(session.id, identity.userId);
    const lines: string[] = [
      `# ${session.title}`,
      '',
      `> 导出自 medical-aesthetics-agent · ${new Date().toLocaleString('zh-CN')} · 共 ${messages.length} 条消息`,
      ''
    ];
    for (const m of messages) {
      lines.push(`## ${m.role === 'user' ? '用户' : '助手'} · ${m.created_at}`);
      lines.push('');
      lines.push(m.content);
      lines.push('');
    }
    const md = lines.join('\n');
    const fileName = `${session.title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    res.send(md);
  } catch (error: any) {
    console.error('[Export] Error:', error);
    res.status(500).json({ error: error?.message || '导出失败' });
  }
});

// 数据接入：校验并导入 data/inbox/*.csv
app.post('/api/data/ingest', async (_req, res) => {
  try {
    res.json(ingestInbox());
  } catch (error: any) {
    console.error('[Ingest] Error:', error);
    res.status(500).json({ error: error?.message || '数据导入失败' });
  }
});


// ============= 阶段 3：安全加固（api_key 加密 / 数据库备份）+ MCP 数据工具 =============

/** 加密值前缀（AES-256-GCM，格式 enc:v1:<iv>:<tag>:<cipher>） */
const ENC_PREFIX = 'enc:v1:';
/** 本地密钥文件（已 gitignore；优先使用环境变量 MA_SECRET_KEY） */
const KEYS_FILE = path.resolve(process.cwd(), 'data', '.keys.json');

let masterKeyCache: Buffer | null = null;

/** 主密钥：优先 MA_SECRET_KEY 环境变量，否则用 data/.keys.json 中的随机密钥 */
function getMasterKey(): Buffer {
  if (masterKeyCache) return masterKeyCache;
  const envKey = process.env.MA_SECRET_KEY;
  if (envKey) {
    masterKeyCache = createHash('sha256').update(envKey).digest();
    return masterKeyCache;
  }
  let raw: { apiKeySecret?: string } = {};
  if (existsSync(KEYS_FILE)) {
    try {
      raw = JSON.parse(readFileSync(KEYS_FILE, 'utf8'));
    } catch {
      raw = {};
    }
  }
  if (!raw.apiKeySecret) {
    raw.apiKeySecret = randomBytes(32).toString('hex');
    mkdirSync(path.dirname(KEYS_FILE), { recursive: true });
    writeFileSync(KEYS_FILE, JSON.stringify(raw), 'utf8');
  }
  masterKeyCache = createHash('sha256').update(raw.apiKeySecret).digest();
  return masterKeyCache;
}

/** 加密（明文入 → enc:v1 密文出；已加密值原样返回） */
function encryptSecret(plain: string): string {
  if (!plain || plain.startsWith(ENC_PREFIX)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getMasterKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${ENC_PREFIX}${iv.toString('base64')}:${cipher
    .getAuthTag()
    .toString('base64')}:${enc.toString('base64')}`;
}

/** 解密（兼容明文旧数据；密钥不匹配时返回空串，提示重新配置） */
function decryptSecret(value: string): string {
  if (!value || !value.startsWith(ENC_PREFIX)) return value;
  try {
    const [, , ivB64, tagB64, dataB64] = value.split(':');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      getMasterKey(),
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    return '';
  }
}

/** 旧明文 api_key 迁移为加密存储（启动时执行一次，幂等） */
async function migrateCustomModelKeys(): Promise<void> {
  const result = await db.execute('SELECT id, api_key FROM custom_models');
  for (const row of result.rows as unknown as Array<{
    id: string;
    api_key: string;
  }>) {
    if (row.api_key && !row.api_key.startsWith(ENC_PREFIX)) {
      await db.execute({
        sql: 'UPDATE custom_models SET api_key = ? WHERE id = ?',
        args: [encryptSecret(row.api_key), row.id]
      });
      console.log(`[Maintenance] 自定义模型 ${row.id} 的 api_key 已加密存储`);
    }
  }
}

/** 数据库每日备份（VACUUM INTO 快照，保留最近 7 份） */
const DB_BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backup', 'db');
const KEY_DB_BACKUP_LAST = 'db_backup_last_run';

async function runDailyDbBackup(): Promise<void> {
  const last = await getReportSetting(KEY_DB_BACKUP_LAST);
  if (last === dayKey()) return;
  await upsertUserSetting(FALLBACK_USER_ID, KEY_DB_BACKUP_LAST, dayKey());
  mkdirSync(DB_BACKUP_DIR, { recursive: true });
  const target = path.join(DB_BACKUP_DIR, `chat-${dayKey()}.db`);
  const literal = target.replace(/'/g, "''");
  await db.execute(`VACUUM INTO '${literal}'`);
  const files = readdirSync(DB_BACKUP_DIR)
    .filter((f) => f.startsWith('chat-') && f.endsWith('.db'))
    .sort();
  while (files.length > 7) {
    const oldest = files.shift();
    if (oldest) {
      unlinkSync(path.join(DB_BACKUP_DIR, oldest));
    }
  }
  console.log(`[Maintenance] 数据库每日备份完成: ${target}`);
}

/** 启动维护：api_key 加密迁移 + 当日数据库备份（幂等，调度器后续每日再触发） */
async function runStartupMaintenance(): Promise<void> {
  try {
    await ensureDatabaseInitialized();
    await migrateCustomModelKeys();
    await runDailyDbBackup();
  } catch (error: any) {
    console.error('[Maintenance] Error:', error?.message);
  }
}

/** MCP 数据工具服务器（stdio）：为 Agent 提供结构化查询工具；Vercel Serverless 下不启用 */
function buildMcpServers(): Record<string, { command: string; args: string[] }> | undefined {
  if (process.env.VERCEL) return undefined;
  const serverPath = path.resolve(process.cwd(), 'mcp', 'data-tools-server.mjs');
  if (!existsSync(serverPath)) return undefined;
  return {
    'medical-data-tools': {
      command: process.execPath,
      args: [serverPath]
    }
  };
}


// ============= 阶段 B：数据同步引擎（landing → 标准化 → 质量门禁 → 发布） =============

/** 同步源注册表：真实 CRM/HIS API 连接器就绪后在此追加（把文件读取换成 API 拉取） */
const SYNC_SOURCES: Array<{
  id: string;
  label: string;
  targetTable: 'members' | 'orders' | 'channels' | 'campaigns';
  landingDir: string;
  /** 源字段 → 标准字段重命名映射（未命中的字段原样保留） */
  mapping: Record<string, string>;
}> = [
  {
    id: 'crm-orders-file',
    label: 'CRM 订单（文件投放）',
    targetTable: 'orders',
    landingDir: path.resolve(process.cwd(), 'data', 'landing', 'crm'),
    mapping: {}
  },
  {
    id: 'crm-members-file',
    label: 'CRM 会员（文件投放）',
    targetTable: 'members',
    landingDir: path.resolve(process.cwd(), 'data', 'landing', 'crm-members'),
    mapping: {}
  }
];

/** 渠道别名归一（锚定 channel-playbook 六渠道；未识别值进 rejects） */
const CHANNEL_ALIASES: Record<string, string> = {
  新美大: '美团',
  dp: '大众点评',
  dianping: '大众点评',
  dy: '抖音',
  xhs: '小红书',
  bd: '百度',
  转介绍: '老客转介绍'
};

/** 各表规格（必需字段/数值字段/日期字段，与 DATA-ONBOARDING.md 一致） */
const SYNC_TABLE_SPECS: Record<
  string,
  { required: string[]; numeric: string[]; dateCol: string }
> = {
  members: {
    required: ['member_id', 'last_visit_date', 'total_spend'],
    numeric: ['total_spend', 'visit_count'],
    dateCol: 'last_visit_date'
  },
  orders: {
    required: ['order_id', 'member_id', 'order_date', 'amount'],
    numeric: ['amount', 'cost'],
    dateCol: 'order_date'
  },
  channels: {
    required: ['channel', 'period', 'spend', 'leads'],
    numeric: ['spend', 'leads', 'arrivals', 'deals'],
    dateCol: 'period'
  },
  campaigns: {
    required: ['campaign_id', 'channel', 'start_date', 'spend'],
    numeric: ['spend'],
    dateCol: 'start_date'
  }
};

/** 轻量 CSV 行切分（示例数据不含引号内逗号；复杂清洗走 pandas） */
function splitCsvLine(line: string): string[] {
  return line.split(',');
}

function normDate(v: string): string | null {
  const s = (v || '').trim();
  if (!s) return null;
  let m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function normPeriod(v: string): string | null {
  const s = (v || '').trim();
  let m = /^(\d{4})[-/年](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad2(Number(m[2]))}`;
  m = /^(\d{4})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}`;
  return null;
}

function normNumber(v: string): number | null {
  const s = (v || '').replace(/[¥￥,\s元]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normChannel(v: string): string | null {
  const s = (v || '').trim();
  if (!s) return null;
  return CHANNEL_ALIASES[s] || s;
}

interface SyncReject {
  line: number;
  reason: string;
  raw: string;
}

interface SyncSourceResult {
  source: string;
  targetTable: string;
  status: 'success' | 'partial' | 'failed' | 'skipped';
  rowsIn: number;
  accepted: number;
  rejected: number;
  message: string;
  rejectsFile?: string;
  dryRun?: boolean;
  /** 批次告警：行数环比骤降（疑似导出不完整），数据已发布但需人工确认 */
  warn?: string;
}

/** 已知渠道集合：六渠道 + 标准表现有值（枚举门禁用） */
function loadKnownChannels(): Set<string> {
  const known = new Set(['抖音', '小红书', '美团', '大众点评', '百度', '老客转介绍']);
  for (const table of ['channels.csv', 'members.csv']) {
    const p = path.resolve(process.cwd(), 'data', table);
    if (!existsSync(p)) continue;
    const lines = readFileSync(p, 'utf8').trim().split(/\r?\n/);
    const h = lines[0].split(',').map((x) => x.trim());
    const idx = h.indexOf(table === 'channels.csv' ? 'channel' : 'source_channel');
    if (idx < 0) continue;
    for (const l of lines.slice(1)) {
      const v = (l.split(',')[idx] || '').trim();
      if (v) known.add(v);
    }
  }
  return known;
}

/** 已知项目品类集合（来自 project-catalog.json） */
function loadKnownCategories(): Set<string> | null {
  try {
    const p = path.resolve(
      process.cwd(),
      'knowledge',
      'domain',
      'project-catalog.json'
    );
    if (!existsSync(p)) return null;
    const catalog = JSON.parse(readFileSync(p, 'utf8'));
    return new Set((catalog.categories || []).map((c: any) => c.category));
  } catch {
    return null;
  }
}

/** 数据新鲜度：标准表最新业务日期 + 指标最近校准日期 */
async function getDataFreshness(): Promise<{
  dataAsOf: string | null;
  calibratedAt: string | null;
}> {
  let dataAsOf: string | null = null;
  try {
    const p = path.resolve(process.cwd(), 'data', 'orders.csv');
    if (existsSync(p)) {
      const lines = readFileSync(p, 'utf8').trim().split(/\r?\n/);
      const idx = (lines[0] || '').split(',').indexOf('order_date');
      if (idx >= 0) {
        for (const l of lines.slice(1)) {
          const v = (l.split(',')[idx] || '').trim();
          if (v > (dataAsOf || '')) dataAsOf = v;
        }
      }
    }
  } catch {
    /* ignore */
  }
  let calibratedAt: string | null = null;
  try {
    const p = path.resolve(
      process.cwd(),
      'knowledge',
      'domain',
      'project-catalog.json'
    );
    if (existsSync(p)) {
      const cal = JSON.parse(readFileSync(p, 'utf8'))?.calibration?.last_calibrated;
      if (cal) calibratedAt = String(cal);
    }
  } catch {
    /* ignore */
  }
  return { dataAsOf, calibratedAt };
}

/** 报告用：最近 24h 同步摘要（无同步返回 null） */
async function getRecentSyncNote(): Promise<string | null> {
  try {
    const result = await db.execute(
      `SELECT source, status, rows_accepted, rows_rejected, started_at
       FROM sync_log WHERE started_at >= datetime('now', '-1 day')
       ORDER BY started_at DESC LIMIT 5`
    );
    const rows = result.rows as unknown as Array<{
      source: string;
      status: string;
      rows_accepted: number;
      rows_rejected: number;
      started_at: string;
    }>;
    if (!rows.length) return null;
    return rows
      .map(
        (r) =>
          `- ${r.started_at} ${r.source}：新增 ${r.rows_accepted} 行，拒绝 ${r.rows_rejected} 行（${r.status}）`
      )
      .join('\n');
  } catch {
    return null;
  }
}

/** 单源同步：landing → 映射 → 归一 → 质量门禁 →（dryRun 跳过发布）备份+覆写 */
async function runSourceSync(
  source: (typeof SYNC_SOURCES)[number],
  dryRun: boolean
): Promise<SyncSourceResult> {
  const startedAt = new Date().toISOString();
  const spec = SYNC_TABLE_SPECS[source.targetTable];
  const rejects: SyncReject[] = [];
  const acceptedRows: Record<string, string>[] = [];
  let header: string[] = [];
  let rowsIn = 0;

  const skip = (status: SyncSourceResult['status'], message: string): SyncSourceResult => ({
    source: source.id,
    targetTable: source.targetTable,
    status,
    rowsIn,
    accepted: acceptedRows.length,
    rejected: rejects.length,
    message
  });

  if (!existsSync(source.landingDir)) {
    return skip('skipped', `landing 目录不存在: ${source.landingDir}`);
  }
  const files = readdirSync(source.landingDir).filter((f) =>
    f.toLowerCase().endsWith('.csv')
  );
  if (files.length === 0) {
    return skip('skipped', 'landing 目录中没有 CSV 文件');
  }

  // 现有标准表头（保持列顺序稳定）
  const destPath = path.resolve(process.cwd(), 'data', `${source.targetTable}.csv`);
  // 发布前现有标准表行数（批次完整性环比基准）
  let prevRowCount = 0;
  if (existsSync(destPath)) {
    const prevLines = readFileSync(destPath, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim() !== '');
    header = splitCsvLine(prevLines[0] || '').map((h) => h.trim());
    prevRowCount = Math.max(prevLines.length - 1, 0);
  }

  // 引用完整性基准：现有 members 的 member_id 集合
  let memberIds = new Set<string>();
  const membersPath = path.resolve(process.cwd(), 'data', 'members.csv');
  if (existsSync(membersPath)) {
    const lines = readFileSync(membersPath, 'utf8').trim().split(/\r?\n/);
    const idx = lines[0].split(',').indexOf('member_id');
    if (idx >= 0) {
      memberIds = new Set(
        lines.slice(1).map((l) => (l.split(',')[idx] || '').trim())
      );
    }
  }
  const knownChannels = loadKnownChannels();
  const knownCategories = loadKnownCategories();

  for (const file of files) {
    const lines = readFileSync(path.join(source.landingDir, file), 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter((l) => l.trim());
    if (lines.length === 0) continue;
    const srcHeader = splitCsvLine(lines[0]).map((h) => {
      const key = h.trim();
      return source.mapping[key] || key;
    });

    for (let i = 1; i < lines.length; i++) {
      rowsIn++;
      const cells = splitCsvLine(lines[i]);
      const row: Record<string, string> = {};
      srcHeader.forEach((h, j) => {
        row[h] = (cells[j] ?? '').trim();
      });

      // —— 归一化 + 质量门禁（逐行，返回首个失败原因） ——
      const fail = (reason: string) => {
        rejects.push({ line: i + 1, reason, raw: lines[i] });
      };

      // 必需字段非空
      const missing = spec.required.filter((k) => !row[k]);
      if (missing.length) {
        fail(`缺少必需字段: ${missing.join(', ')}`);
        continue;
      }
      // 日期归一
      const nd = normDate(row[spec.dateCol]);
      if (!nd) {
        fail(`日期格式无法识别: ${spec.dateCol}=${row[spec.dateCol]}`);
        continue;
      }
      row[spec.dateCol] = nd;
      if (row.period !== undefined && row.period) {
        const np = normPeriod(row.period);
        if (!np) {
          fail(`period 格式无法识别: ${row.period}`);
          continue;
        }
        row.period = np;
      }
      // 数值字段归一
      let numericFail = false;
      for (const nf of spec.numeric) {
        if (row[nf] !== undefined && row[nf] !== '') {
          const n = normNumber(row[nf]);
          if (n === null) {
            fail(`数值字段无法解析: ${nf}=${row[nf]}`);
            numericFail = true;
            break;
          }
          row[nf] = String(n);
        }
      }
      if (numericFail) continue;
      // 值域：毛利非负
      if (source.targetTable === 'orders' && row.cost !== '' && row.amount !== '') {
        if (Number(row.cost) > Number(row.amount)) {
          fail(`值域错误: cost(${row.cost}) > amount(${row.amount})`);
          continue;
        }
      }
      // 渠道枚举
      if (row.channel !== undefined) {
        const c = normChannel(row.channel);
        if (!c) {
          fail('channel 为空');
          continue;
        }
        if (!knownChannels.has(c)) {
          fail(`未识别渠道（请先在知识库确认口径）: ${c}`);
          continue;
        }
        row.channel = c;
      }
      // 项目品类枚举
      if (knownCategories && row.project_category !== undefined) {
        if (!knownCategories.has(row.project_category)) {
          fail(`未识别项目品类: ${row.project_category}`);
          continue;
        }
      }
      // 引用完整性（orders.member_id 必须存在于 members）
      if (source.targetTable === 'orders' && !memberIds.has(row.member_id)) {
        fail(`member_id 不存在于会员表: ${row.member_id}`);
        continue;
      }

      // 补齐表头中尚未出现的字段
      for (const k of Object.keys(row)) {
        if (header.length && !header.includes(k)) continue; // 已有表头：忽略未知列
      }
      acceptedRows.push(row);
    }
  }

  if (acceptedRows.length > 0 && !header.length) {
    header = Object.keys(acceptedRows[0]);
  }

  const status: SyncSourceResult['status'] =
    rejects.length === 0
      ? 'success'
      : acceptedRows.length > 0
        ? 'partial'
        : 'failed';

  let rejectsFile: string | undefined;
  if (rejects.length > 0) {
    const dir = path.resolve(process.cwd(), 'data', 'rejects');
    mkdirSync(dir, { recursive: true });
    rejectsFile = path.join(
      dir,
      `${source.id}-${dayKey()}-${pad2(new Date().getHours())}${pad2(new Date().getMinutes())}.csv`
    );
    const out = ['line,reason,raw', ...rejects.map((r) => `${r.line},"${r.reason.replace(/"/g, '""')}","${r.raw.replace(/"/g, '""')}"`)];
    writeFileSync(rejectsFile, out.join('\n') + '\n', 'utf8');
  }

  // —— 发布（dryRun 跳过）：备份现有文件后覆写为同步结果 ——
  if (!dryRun && acceptedRows.length > 0) {
    mkdirSync(path.dirname(destPath), { recursive: true });
    if (existsSync(destPath)) {
      const ts =
        dayKey() + '-' + pad2(new Date().getHours()) + pad2(new Date().getMinutes());
      const backupDir = path.resolve(process.cwd(), 'data', 'backup');
      mkdirSync(backupDir, { recursive: true });
      copyFileSync(
        destPath,
        path.join(backupDir, `${source.targetTable}-sync-${ts}.csv`)
      );
    }
    const outHeader = header.length ? header : Object.keys(acceptedRows[0]);
    const out = [outHeader.join(',')];
    for (const row of acceptedRows) {
      out.push(outHeader.map((h) => row[h] ?? '').join(','));
    }
    writeFileSync(destPath, out.join('\n') + '\n', 'utf8');
  }

  // 批次完整性（架构文档 4.2 规则 5）：环比跌幅超阈值 → 告警但不阻断发布，需人工确认
  const warn =
    checkCompleteness({
      prevRowCount,
      acceptedRows: acceptedRows.length,
      dryRun
    }) ?? undefined;

  const message =
    (dryRun
      ? `[干跑] 接受 ${acceptedRows.length} 行，拒绝 ${rejects.length} 行（未发布）`
      : `接受 ${acceptedRows.length} 行，拒绝 ${rejects.length} 行${rejectsFile ? '，rejects: ' + rejectsFile : ''}`) +
    (warn ? `；${warn}` : '');

  // 写入 sync_log
  const logId = uuidv4();
  await db.execute({
    sql: `INSERT INTO sync_log (id, source, status, rows_in, rows_accepted, rows_rejected, message, started_at, finished_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      logId,
      source.id,
      status,
      rowsIn,
      acceptedRows.length,
      rejects.length,
      message,
      startedAt,
      new Date().toISOString()
    ]
  });

  return {
    source: source.id,
    targetTable: source.targetTable,
    status,
    rowsIn,
    accepted: acceptedRows.length,
    rejected: rejects.length,
    message,
    rejectsFile,
    dryRun,
    warn
  };
}

/** 手动触发同步（source 缺省则跑全部源；dryRun=true 只校验不发布） */
app.post('/api/sync/run', async (req, res) => {
  try {
    const { source, dryRun } = req.body || {};
    const targets = source
      ? SYNC_SOURCES.filter((s) => s.id === source)
      : SYNC_SOURCES;
    if (source && targets.length === 0) {
      return res.status(400).json({ error: `未知同步源: ${source}` });
    }
    const results: SyncSourceResult[] = [];
    for (const s of targets) {
      try {
        results.push(await runSourceSync(s, Boolean(dryRun)));
      } catch (error: any) {
        results.push({
          source: s.id,
          targetTable: s.targetTable,
          status: 'failed',
          rowsIn: 0,
          accepted: 0,
          rejected: 0,
          message: error?.message || '同步异常'
        });
      }
    }
    res.json({ results, dryRun: Boolean(dryRun) });
  } catch (error: any) {
    console.error('[Sync] Run Error:', error);
    res.status(500).json({ error: error?.message || '同步失败' });
  }
});

// 同步源清单
app.get('/api/sync/sources', (_req, res) => {
  res.json({
    sources: SYNC_SOURCES.map((s) => ({
      id: s.id,
      label: s.label,
      targetTable: s.targetTable,
      landingReady: existsSync(s.landingDir)
    }))
  });
});

// 同步日志（最近 N 条）
app.get('/api/sync/log', async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const result = await db.execute(
      `SELECT * FROM sync_log ORDER BY started_at DESC LIMIT ${limit}`
    );
    res.json({ logs: result.rows });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || '读取同步日志失败' });
  }
});

// 医美文案/话术合规筛查（基于 risk-lexicon.json）
app.post('/api/compliance/screen', (req, res) => {
  const text = String(req.body?.text || '');
  if (!text.trim()) {
    return res.status(400).json({ error: 'text 不能为空' });
  }
  res.json(screenMedicalAdCompliance(text));
});


// ============= 前端静态资源托管（单二进制部署） =============
// 部署时将 Vite 构建产物 dist/ 与二进制放在同级目录，由本服务直接托管；
// 开发模式（vite dev）与 Vercel 部署下 dist 不存在，此段自动跳过。
const DIST_DIR = path.resolve(process.cwd(), 'dist');
if (existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(express.static(DIST_DIR));
  // SPA 回退：非 /api 路由一律返回 index.html（与 Vercel rewrite 行为一致）
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// 启动服务器（仅在本地直接运行时）
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════╗
║                                            ║
║     ◉ API 服务器已启动                      ║
║                                            ║
║     地址: http://localhost:${PORT}            ║
║     数据库: Turso (libsql)                 ║
║                                            ║
╚════════════════════════════════════════════╝
    `);
  });
  // 初始化 @agent-harness/core 护栏与日志脱敏器
  initHarnessCore();
  // 阶段 2：定时报告调度器（仅本地常驻进程启用；Vercel Serverless 不启动）
  startReportScheduler();
  // 阶段 3：启动维护（api_key 加密迁移 + 当日数据库备份，幂等）
  void runStartupMaintenance();

  const handleExit = () => {
    void shutdownHarnessCore().finally(() => process.exit(0));
  };
  process.once('SIGINT', handleExit);
  process.once('SIGTERM', handleExit);
}

export default app;

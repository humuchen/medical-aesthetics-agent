#!/usr/bin/env node
/**
 * 医美数据工具 MCP Server（stdio）
 * 为 Agent 提供结构化查询工具，替代逐个阅读 CSV 原文；真实渠道/CRM 连接器（美团、企微等）
 * 按同一协议扩展（在 server/main.ts 的 buildMcpServers 里追加配置即可）。
 *
 * 协议：MCP stdio（newline-delimited JSON-RPC 2.0），无第三方依赖。
 * 工具：data_summary / query_members / query_orders / query_channels / query_campaigns
 *
 * 注意：轻量 CSV 解析按逗号直切（示例数据不含引号包裹的逗号）；
 * 真实业务数据含引号/换行时，先走「报告与自动化 → 数据接入」校验归一后再用。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data'
);

const FILES = {
  members: 'members.csv',
  orders: 'orders.csv',
  channels: 'channels.csv',
  campaigns: 'campaigns.csv'
};

/** 轻量 CSV 解析 */
function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length === 0) return [];
  const header = lines[0].split(',').map((h) => h.trim());
  return lines
    .slice(1)
    .filter((l) => l.trim())
    .map((line) => {
      const cells = line.split(',');
      const row = {};
      header.forEach((h, i) => {
        row[h] = (cells[i] ?? '').trim();
      });
      return row;
    });
}

function loadTable(name) {
  const file = FILES[name];
  if (!file || !existsSync(path.join(DATA_DIR, file))) return null;
  return parseCsv(readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

/** 过滤：字符串精确匹配（不区分大小写） */
function filterRows(rows, filters) {
  let out = rows;
  for (const [key, value] of Object.entries(filters || {})) {
    if (value === undefined || value === null || value === '') continue;
    if (key === 'limit') continue;
    out = out.filter(
      (r) => String(r[key] ?? '').toLowerCase() === String(value).toLowerCase()
    );
  }
  return out;
}

const TOOLS = [
  {
    name: 'data_summary',
    description:
      '返回 data/ 目录各表（members/orders/channels/campaigns）的行数与字段列表，用于分析前了解可用数据结构。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'query_members',
    description:
      '查询会员/客户档案，可按 store_id、is_vip、source_channel、tags 过滤，返回 JSON 数组（默认上限 50 行）。',
    inputSchema: {
      type: 'object',
      properties: {
        store_id: { type: 'string', description: '门店 ID，如 store-001' },
        is_vip: { type: 'string', description: 'true/false' },
        source_channel: { type: 'string' },
        tags: { type: 'string' },
        limit: { type: 'number', default: 50 }
      },
      additionalProperties: false
    },
    table: 'members'
  },
  {
    name: 'query_orders',
    description:
      '查询成交订单，可按 store_id、consultant、project_category、is_new_customer 过滤，返回 JSON 数组（默认上限 50 行）。',
    inputSchema: {
      type: 'object',
      properties: {
        store_id: { type: 'string' },
        consultant: { type: 'string' },
        project_category: { type: 'string' },
        is_new_customer: { type: 'string' },
        limit: { type: 'number', default: 50 }
      },
      additionalProperties: false
    },
    table: 'orders'
  },
  {
    name: 'query_channels',
    description: '查询各渠道投放数据（机构级：spend/leads/arrivals/deals），可按 channel 过滤。',
    inputSchema: {
      type: 'object',
      properties: { channel: { type: 'string' } },
      additionalProperties: false
    },
    table: 'channels'
  },
  {
    name: 'query_campaigns',
    description: '查询营销活动登记（机构级：投入/周期/转化/归属营收），可按 channel 过滤。',
    inputSchema: {
      type: 'object',
      properties: { channel: { type: 'string' } },
      additionalProperties: false
    },
    table: 'campaigns'
  }
];

function executeTool(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { error: `未知工具: ${name}` };
  const DATE_COLS = {
    members: 'last_visit_date',
    orders: 'order_date',
    channels: 'period',
    campaigns: 'start_date'
  };
  if (name === 'data_summary') {
    return Object.fromEntries(
      Object.entries(FILES).map(([key, file]) => {
        const rows = loadTable(key);
        return [
          key,
          rows
            ? (() => {
                const dateCol = DATE_COLS[key];
                let latest = null;
                if (rows.length && rows[0][dateCol] !== undefined) {
                  for (const r of rows) {
                    const v = (r[dateCol] || '').trim();
                    if (v > (latest || '')) latest = v;
                  }
                }
                return {
                  rows: rows.length,
                  columns: Object.keys(rows[0] || {}),
                  ...(latest ? { latest: latest } : {})
                };
              })()
            : { rows: 0, missing: true }
        ];
      })
    );
  }
  const rows = loadTable(tool.table);
  if (!rows) return { error: `数据文件缺失: ${tool.table}` };
  const limit = Math.min(Number(args?.limit) || 50, 200);
  return filterRows(rows, args).slice(0, limit);
}

// ============= MCP stdio（newline-delimited JSON-RPC 2.0） =============

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line) handleMessage(line);
  }
});
process.stdin.on('end', () => process.exit(0));

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleMessage(line) {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  if (req.jsonrpc !== '2.0' || typeof req.id === 'undefined') return; // 通知类消息忽略
  const { id, method, params } = req;
  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'medical-data-tools', version: '1.0.0' }
        }
      });
    } else if (method === 'tools/list') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema
          }))
        }
      });
    } else if (method === 'tools/call') {
      const { name, arguments: args } = params || {};
      const result = executeTool(name, args);
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          isError: Boolean(result?.error)
        }
      });
    } else {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      });
    }
  } catch (error) {
    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: error?.message || '内部错误' }
    });
  }
}

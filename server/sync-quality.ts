/**
 * 同步质量门禁与标准化引擎（纯函数为主，原子发布单独封装）。
 *
 * 承担 DATA-ONBOARDING.md / INTEGRATION-ARCHITECTURE.md 4.2 定义的 7 条逐行规则、
 * 增量 upsert 合并与批次完整性检查，供 server/main.ts runSourceSync 编排调用，
 * 也便于 tests/sync-quality.test.ts 直接单测。
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  parseCsv,
  parseCsvRecords,
  parseCsvRows,
  stringifyCsv,
  stringifyCsvLine
} from './csv.mjs';

export { parseCsv, parseCsvRecords, parseCsvRows, stringifyCsv, stringifyCsvLine };

/** 本期行数较现有标准表环比跌幅超过此值即告警（疑似导出不完整） */
export const COMPLETENESS_DROP_THRESHOLD = 0.3;

export type SyncMode = 'upsert' | 'replace';
export type SyncTableName = 'members' | 'orders' | 'channels' | 'campaigns';

export interface SyncTableSpec {
  table: SyncTableName;
  required: string[];
  numeric: string[];
  dateCol: string;
  /** 唯一自然键：upsert 模式按该键合并同键覆盖、保留未出现的历史行 */
  naturalKey: string[];
  /** 默认发布模式；人工 inbox 全量导入沿用 replace */
  mode: SyncMode;
}

/** 各表规格（必需字段/数值字段/日期字段/自然键，与 DATA-ONBOARDING.md 一致） */
export const SYNC_TABLE_SPECS: Record<SyncTableName, SyncTableSpec> = {
  members: {
    table: 'members',
    required: ['member_id', 'last_visit_date', 'total_spend'],
    numeric: ['total_spend', 'visit_count'],
    dateCol: 'last_visit_date',
    naturalKey: ['member_id'],
    mode: 'upsert'
  },
  orders: {
    table: 'orders',
    required: ['order_id', 'member_id', 'order_date', 'amount'],
    numeric: ['amount', 'cost'],
    dateCol: 'order_date',
    naturalKey: ['order_id'],
    mode: 'upsert'
  },
  channels: {
    table: 'channels',
    required: ['channel', 'period', 'spend', 'leads'],
    numeric: ['spend', 'leads', 'arrivals', 'deals'],
    dateCol: 'period',
    naturalKey: ['channel', 'period'],
    mode: 'upsert'
  },
  campaigns: {
    table: 'campaigns',
    required: ['campaign_id', 'channel', 'start_date', 'spend'],
    numeric: ['spend'],
    dateCol: 'start_date',
    naturalKey: ['campaign_id'],
    mode: 'upsert'
  }
};

/** 渠道别名归一（锚定 channel-playbook 六渠道；未识别值进 rejects） */
export const CHANNEL_ALIASES: Record<string, string> = {
  新美大: '美团',
  dp: '大众点评',
  dianping: '大众点评',
  dy: '抖音',
  xhs: '小红书',
  bd: '百度',
  转介绍: '老客转介绍'
};

/** 六渠道基准集合；实际门禁还叠加现有标准表中的渠道值 */
export const DEFAULT_KNOWN_CHANNELS = new Set([
  '抖音',
  '小红书',
  '美团',
  '大众点评',
  '百度',
  '老客转介绍'
]);

export type RowResult<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface RowValidationContext {
  spec: SyncTableSpec;
  /** 合法渠道集合；undefined 使用六渠道基准，null 表示跳过枚举门禁 */
  knownChannels?: Set<string> | null;
  /** 合法项目品类集合；null/undefined 表示跳过门禁 */
  knownCategories?: Set<string> | null;
  /** 现有 members 的 member_id 集合（orders 引用完整性） */
  memberIds?: Set<string> | null;
  channelAliases?: Record<string, string>;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** 日期归一：YYYY-MM-DD / YYYY/M/D / YYYY年M月D日 / YYYYMMDD → YYYY-MM-DD */
export function normDate(v: string): string | null {
  const s = (v || '').trim();
  if (!s) return null;
  let m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? `${m[1]}-${pad2(mo)}-${pad2(d)}` : null;
  }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }
  return null;
}

/** 月份归一：YYYY-MM / YYYY/M / YYYY年M月 / YYYYMM → YYYY-MM */
export function normPeriod(v: string): string | null {
  const s = (v || '').trim();
  let m = /^(\d{4})[-/年](\d{1,2})/.exec(s);
  if (m) {
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return `${m[1]}-${pad2(mo)}`;
  }
  m = /^(\d{4})(\d{2})$/.exec(s);
  if (m) {
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return `${m[1]}-${m[2]}`;
  }
  return null;
}

/** 数值归一：剥离 ¥￥, 空格与「元」后按 Number 解析 */
export function normNumber(v: string): number | null {
  const s = (v || '').replace(/[¥￥,\s元]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 渠道别名归一 */
export function normChannel(
  v: string,
  aliases: Record<string, string> = CHANNEL_ALIASES
): string | null {
  const s = (v || '').trim();
  if (!s) return null;
  return aliases[s] || s;
}

/** 逐行归一化：日期、period、数值字段与渠道别名；格式错误返回首个失败原因 */
export function normalizeRow(
  raw: Record<string, string>,
  ctx: Pick<RowValidationContext, 'spec' | 'channelAliases'>
): RowResult<Record<string, string>> {
  const row: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    row[k] = String(v ?? '').trim();
  }

  const isPeriodCol = ctx.spec.dateCol === 'period';
  const nd = isPeriodCol
    ? normPeriod(row[ctx.spec.dateCol])
    : normDate(row[ctx.spec.dateCol]);
  if (!nd) {
    return {
      ok: false,
      reason: `${isPeriodCol ? 'period ' : '日期'}格式无法识别: ${ctx.spec.dateCol}=${row[ctx.spec.dateCol]}`
    };
  }
  row[ctx.spec.dateCol] = nd;

  if (!isPeriodCol && row.period !== undefined && row.period) {
    const np = normPeriod(row.period);
    if (!np) return { ok: false, reason: `period 格式无法识别: ${row.period}` };
    row.period = np;
  }

  for (const nf of ctx.spec.numeric) {
    if (row[nf] !== undefined && row[nf] !== '') {
      const n = normNumber(row[nf]);
      if (n === null) {
        return { ok: false, reason: `数值字段无法解析: ${nf}=${row[nf]}` };
      }
      row[nf] = String(n);
    }
  }

  if (row.channel !== undefined) {
    const c = normChannel(row.channel, ctx.channelAliases);
    if (!c) return { ok: false, reason: 'channel 为空' };
    row.channel = c;
  }

  return { ok: true, value: row };
}

/**
 * 7 条逐行质量规则（必需非空 · 日期 · 数值 · cost<=amount · 渠道枚举 ·
 * 项目品类 · orders.member_id∈members），成功时返回归一后的行。
 */
export function validateRow(
  raw: Record<string, string>,
  ctx: RowValidationContext
): RowResult<Record<string, string>> {
  const trimmed: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    trimmed[k] = String(v ?? '').trim();
  }
  const missing = ctx.spec.required.filter((k) => !trimmed[k]);
  if (missing.length) {
    return { ok: false, reason: `缺少必需字段: ${missing.join(', ')}` };
  }

  const normalized = normalizeRow(trimmed, ctx);
  if (!normalized.ok) return normalized;
  const row = normalized.value;

  // 规则 4：毛利非负
  if (row.cost !== '' && row.amount !== '') {
    if (Number(row.cost) > Number(row.amount)) {
      return {
        ok: false,
        reason: `值域错误: cost(${row.cost}) > amount(${row.amount})`
      };
    }
  }

  // 规则 5：渠道枚举
  if (row.channel !== undefined && ctx.knownChannels !== null) {
    const known = ctx.knownChannels ?? DEFAULT_KNOWN_CHANNELS;
    if (!known.has(row.channel)) {
      return {
        ok: false,
        reason: `未识别渠道（请先在知识库确认口径）: ${row.channel}`
      };
    }
  }

  // 规则 6：项目品类枚举
  if (ctx.knownCategories && row.project_category !== undefined) {
    if (!ctx.knownCategories.has(row.project_category)) {
      return { ok: false, reason: `未识别项目品类: ${row.project_category}` };
    }
  }

  // 规则 7：引用完整性（执行顺序由源依赖拓扑保证：members 先于 orders）
  if (ctx.spec.table === 'orders' && ctx.memberIds) {
    if (!ctx.memberIds.has(row.member_id)) {
      return {
        ok: false,
        reason: `member_id 不存在于会员表: ${row.member_id}`
      };
    }
  }

  return { ok: true, value: row };
}

/** 现有表头 ∪ 本期字段并集（保留既有列顺序，新列按出现顺序追加） */
export function unionHeaders(
  baseHeader: readonly string[],
  ...rowSets: Array<ReadonlyArray<Record<string, string>>>
): string[] {
  const out = [...baseHeader];
  const seen = new Set(out);
  for (const set of rowSets) {
    for (const row of set) {
      for (const k of Object.keys(row)) {
        if (!seen.has(k)) {
          seen.add(k);
          out.push(k);
        }
      }
    }
  }
  return out;
}

function naturalRowKey(
  row: Record<string, string>,
  naturalKey: readonly string[]
): string {
  return naturalKey.map((k) => String(row[k] ?? '')).join('\u001f');
}

export interface MergeResult {
  rows: Record<string, string>[];
  header: string[];
  inserted: number;
  updated: number;
}

/**
 * 增量 upsert：按自然键合并本期 acceptedRows。
 * 同键本期覆盖（保留原位置），未出现的历史行保留；同批次内重复键以后者为准。
 */
export function mergeRows(
  existing: ReadonlyArray<Record<string, string>>,
  incoming: ReadonlyArray<Record<string, string>>,
  naturalKey: readonly string[],
  baseHeader: readonly string[] = []
): MergeResult {
  if (!naturalKey.length) throw new Error('mergeRows: naturalKey 不能为空');
  const rows = existing.map((r) => ({ ...r }));
  const keyToIndex = new Map<string, number>();
  rows.forEach((r, idx) => keyToIndex.set(naturalRowKey(r, naturalKey), idx));

  let inserted = 0;
  let updated = 0;
  for (const raw of incoming) {
    const row = { ...raw };
    const key = naturalRowKey(row, naturalKey);
    const idx = keyToIndex.get(key);
    if (idx === undefined) {
      keyToIndex.set(key, rows.length);
      rows.push(row);
      inserted++;
    } else {
      rows[idx] = row;
      updated++;
    }
  }

  return {
    rows,
    header: unionHeaders(baseHeader, existing, rows),
    inserted,
    updated
  };
}

export interface CompletenessCheckInput {
  /** 发布前现有标准表行数（0 = 首次同步，跳过检查） */
  prevRowCount: number;
  /**
   * 待发布有效行数：
   * - replace 模式为本期 acceptedRows；
   * - upsert 模式为合并后总行数（否则每天增量都会误报骤降）。
   */
  acceptedRows: number;
  /** 干跑模式不告警（数据未发布） */
  dryRun?: boolean;
  mode?: SyncMode;
}

/**
 * 评估批次完整性，返回告警文案（null = 无需告警）。
 * 触发条件：非干跑、有历史基准、待发布行数环比跌幅 > 阈值。
 * 告警不阻断发布（架构文档：整批告警，人工放行），但结果里必须可见。
 */
export function checkCompleteness(
  input: CompletenessCheckInput
): string | null {
  const { prevRowCount, acceptedRows, dryRun } = input;
  if (dryRun || prevRowCount <= 0 || acceptedRows <= 0) return null;
  const drop = (prevRowCount - acceptedRows) / prevRowCount;
  if (drop > COMPLETENESS_DROP_THRESHOLD) {
    return (
      `行数环比骤降：现有 ${prevRowCount} 行 → 本期 ${acceptedRows} 行，` +
      '疑似导出不完整，请人工确认'
    );
  }
  return null;
}

/** 失败重试：先执行一次，失败后最多重试 retries 次，仍失败则抛出最后一次异常 */
export async function runWithRetry<T>(
  fn: () => Promise<T>,
  retries = 1
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export interface PublishResult {
  backupFile?: string;
  tmpFile: string;
}

/**
 * 原子发布：写临时文件 → 备份现有标准表 → renameSync(tmp, destPath)。
 * 备份在 rename 前完成；任意步骤异常都会清理临时文件且不触碰 destPath。
 */
export function publishCsvAtomically(
  destPath: string,
  header: readonly string[],
  rows: ReadonlyArray<Record<string, string> | readonly string[]>,
  backupDir?: string
): PublishResult {
  mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpFile = `${destPath}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(tmpFile, stringifyCsv(header, rows), 'utf8');
    let backupFile: string | undefined;
    if (existsSync(destPath) && backupDir) {
      mkdirSync(backupDir, { recursive: true });
      const now = new Date();
      const ts =
        `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-` +
        `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
      backupFile = path.join(
        backupDir,
        `${path.basename(destPath, '.csv')}-sync-${ts}-${randomUUID().slice(0, 8)}.csv`
      );
      copyFileSync(destPath, backupFile);
    }
    renameSync(tmpFile, destPath);
    return { backupFile, tmpFile };
  } catch (error) {
    try {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    } catch {
      /* 临时文件清理失败不覆盖原始异常 */
    }
    throw error;
  }
}

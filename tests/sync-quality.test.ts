/**
 * 同步质量门禁单元测试：CSV 状态机解析、7 条逐行规则、增量 upsert、
 * 原子发布与批次完整性（架构文档 4.2 规则 5「完整性趋势」）。
 *
 * 规则约定（与实现注释一致）：
 * - 干跑不告警（数据未发布）；
 * - 首次同步无历史基准（prevRowCount=0）不告警；
 * - 零接受行不告警（全拒时 status=failed 已覆盖，避免重复告警）；
 * - 行数环比跌幅 > 阈值（30%）才告警，告警不阻断发布，需人工确认；
 * - upsert 模式用合并后总行数对比历史，避免每日增量误报骤降。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  COMPLETENESS_DROP_THRESHOLD,
  DEFAULT_KNOWN_CHANNELS,
  SYNC_TABLE_SPECS,
  checkCompleteness,
  mergeRows,
  normalizeRow,
  parseCsv,
  parseCsvRecords,
  publishCsvAtomically,
  runWithRetry,
  stringifyCsv,
  unionHeaders,
  validateRow
} from '../server/sync-quality';
import type { RowValidationContext } from '../server/sync-quality';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'sync-quality-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('checkCompleteness 批次完整性', () => {
  it('干跑不告警（数据未发布）', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 10, dryRun: true })
    ).toBeNull();
  });

  it('首次同步无基准（prevRowCount=0）不告警', () => {
    expect(
      checkCompleteness({ prevRowCount: 0, acceptedRows: 50 })
    ).toBeNull();
  });

  it('零接受行不告警（全拒时 status=failed 已覆盖）', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 0 })
    ).toBeNull();
  });

  it('行数持平或增长不告警', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 100 })
    ).toBeNull();
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 150 })
    ).toBeNull();
  });

  it('跌幅恰在阈值（30%）不告警：规则为 drop > threshold 才触发', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 70 })
    ).toBeNull();
  });

  it('跌幅略超阈值（31%）触发告警', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 69 })
    ).not.toBeNull();
  });

  it('告警文案包含前后行数与人工确认提示', () => {
    const warn = checkCompleteness({ prevRowCount: 100, acceptedRows: 50 });
    expect(warn).not.toBeNull();
    expect(warn).toContain('100');
    expect(warn).toContain('50');
    expect(warn).toContain('人工确认');
  });

  it('阈值常量为 0.3（与架构文档一致，调整需同步评审文档与测试）', () => {
    expect(COMPLETENESS_DROP_THRESHOLD).toBe(0.3);
  });

  it('upsert 模式按合并后总行数对比，增量 1 行不误报骤降', () => {
    const warn = checkCompleteness({
      prevRowCount: 100,
      acceptedRows: 101,
      mode: 'upsert'
    });
    expect(warn).toBeNull();
  });

  it('upsert 模式合并后总行数真的骤降时仍告警', () => {
    expect(
      checkCompleteness({ prevRowCount: 100, acceptedRows: 50, mode: 'upsert' })
    ).not.toBeNull();
  });
});

describe('CSV 状态机解析与序列化', () => {
  it('支持引号内逗号、双引号转义、BOM 与 CRLF', () => {
    const text =
      '\uFEFForder_id,project_name,amount\r\n' +
      'O001,"超声刀,双模式",3200\r\n' +
      'O002,"say ""hi""",1800\r\n';
    expect(parseCsv(text)).toEqual([
      { order_id: 'O001', project_name: '超声刀,双模式', amount: '3200' },
      { order_id: 'O002', project_name: 'say "hi"', amount: '1800' }
    ]);
  });

  it('支持引号内换行并保留准确起始行号', () => {
    const text =
      'order_id,note,amount\n' +
      'O001,"第一行\n第二行",100\n' +
      '\n' +
      'O002,"带\r\n换行",200\n';
    const { rows } = parseCsvRecords(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      line: 2,
      cells: ['O001', '第一行\n第二行', '100']
    });
    expect(rows[1]).toEqual({
      line: 5,
      cells: ['O002', '带\n换行', '200']
    });
  });

  it('序列化后再解析等价（含逗号/引号/换行）', () => {
    const header = ['order_id', 'note'];
    const rows = [
      { order_id: 'O001', note: '超声刀,双模式' },
      { order_id: 'O002', note: '两行\n说明 "特殊"' }
    ];
    expect(parseCsv(stringifyCsv(header, rows))).toEqual(rows);
  });

  it('引号未闭合显式抛错', () => {
    expect(() => parseCsv('order_id,note\nO001,"未闭合')).toThrow(/引号未闭合/);
  });

  it('跳过空行并返回表头', () => {
    const parsed = parseCsvRecords('channel,period\n\n抖音,2025-06\n\n');
    expect(parsed.header).toEqual(['channel', 'period']);
    expect(parsed.rows).toHaveLength(1);
  });
});

describe('normalizeRow 归一化', () => {
  const spec = SYNC_TABLE_SPECS.orders;

  it('归一日期、金额、数值与渠道别名', () => {
    const res = normalizeRow(
      {
        order_date: '2025/7/2',
        amount: '¥3,200元',
        cost: '900',
        channel: 'dy',
        order_id: 'O1'
      },
      { spec }
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.order_date).toBe('2025-07-02');
      expect(res.value.amount).toBe('3200');
      expect(res.value.cost).toBe('900');
      expect(res.value.channel).toBe('抖音');
    }
  });

  it('period 归一为 YYYY-MM', () => {
    const res = normalizeRow(
      { period: '2025年7月', spend: '100', leads: '10', channel: '抖音' },
      { spec: SYNC_TABLE_SPECS.channels }
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.period).toBe('2025-07');
  });

  it('日期/数值/period 非法时返回首个失败原因', () => {
    expect(
      normalizeRow({ order_date: 'not-a-date' }, { spec })
    ).toMatchObject({ ok: false, reason: expect.stringContaining('日期格式无法识别') });
    expect(
      normalizeRow({ order_date: '2025-07-02', amount: 'abc' }, { spec })
    ).toMatchObject({ ok: false, reason: expect.stringContaining('数值字段无法解析') });
    expect(
      normalizeRow({ period: 'bad', spend: '1' }, { spec: SYNC_TABLE_SPECS.channels })
    ).toMatchObject({ ok: false, reason: expect.stringContaining('period 格式无法识别') });
  });
});

describe('validateRow 7 条逐行规则', () => {
  const baseCtx: RowValidationContext = {
    spec: SYNC_TABLE_SPECS.orders,
    knownChannels: new Set(DEFAULT_KNOWN_CHANNELS),
    knownCategories: new Set(['皮肤管理', '整形手术', '注射微整']),
    memberIds: new Set(['M001', 'M002'])
  };
  const validOrder = {
    order_id: 'O001',
    member_id: 'M001',
    order_date: '2025/7/2',
    project_category: '皮肤管理',
    project_name: '光子嫩肤',
    amount: '¥3,200',
    cost: '900',
    channel: 'dy'
  };

  it('合法行通过并返回归一结果（规则 1-7 全部满足）', () => {
    const res = validateRow(validOrder, baseCtx);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.order_date).toBe('2025-07-02');
      expect(res.value.amount).toBe('3200');
      expect(res.value.channel).toBe('抖音');
    }
  });

  it('规则 1：必需字段非空', () => {
    const res = validateRow({ ...validOrder, amount: '' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('缺少必需字段: amount') });
  });

  it('规则 2：日期格式', () => {
    const res = validateRow({ ...validOrder, order_date: '2025-13-99x' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('日期格式无法识别') });
  });

  it('规则 3：数值可解析', () => {
    const res = validateRow({ ...validOrder, cost: 'N/A' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('数值字段无法解析: cost') });
  });

  it('规则 4：cost <= amount（毛利非负）', () => {
    const res = validateRow({ ...validOrder, cost: '9999' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('值域错误') });
  });

  it('规则 5：渠道别名归一，未识别渠道拒绝', () => {
    expect(validateRow({ ...validOrder, channel: '新美大' }, baseCtx)).toMatchObject({
      ok: true,
      value: expect.objectContaining({ channel: '美团' })
    });
    const res = validateRow({ ...validOrder, channel: '未知渠道' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('未识别渠道') });
  });

  it('规则 6：项目品类枚举', () => {
    const res = validateRow({ ...validOrder, project_category: '未登记品类' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('未识别项目品类') });
  });

  it('规则 7：orders.member_id ∈ members', () => {
    const res = validateRow({ ...validOrder, member_id: 'M999' }, baseCtx);
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('不存在于会员表') });
  });
});

describe('SYNC_TABLE_SPECS 自然键与发布模式', () => {
  it('四表自然键与默认 upsert 模式符合约定', () => {
    expect(SYNC_TABLE_SPECS.orders.naturalKey).toEqual(['order_id']);
    expect(SYNC_TABLE_SPECS.members.naturalKey).toEqual(['member_id']);
    expect(SYNC_TABLE_SPECS.channels.naturalKey).toEqual(['channel', 'period']);
    expect(SYNC_TABLE_SPECS.campaigns.naturalKey).toEqual(['campaign_id']);
    expect(Object.values(SYNC_TABLE_SPECS).every((s) => s.mode === 'upsert')).toBe(true);
  });

  it('表头并集保留既有列顺序并追加本期新列', () => {
    const header = unionHeaders(
      ['order_id', 'amount'],
      [{ order_id: 'O001', amount: '100', new_col: 'x' }],
      [{ order_id: 'O002', amount: '200', another_col: 'y' }]
    );
    expect(header).toEqual(['order_id', 'amount', 'new_col', 'another_col']);
  });
});

describe('mergeRows 增量 upsert', () => {
  const existing = [
    { order_id: 'O001', amount: '100', memo: '旧备注' },
    { order_id: 'O002', amount: '200', memo: '' }
  ];

  it('同键覆盖且保留历史行与列顺序，统计新增/覆盖数', () => {
    const merged = mergeRows(
      existing,
      [
        { order_id: 'O001', amount: '150', memo: '新备注' },
        { order_id: 'O003', amount: '300' }
      ],
      SYNC_TABLE_SPECS.orders.naturalKey,
      ['order_id', 'amount', 'memo']
    );
    expect(merged.inserted).toBe(1);
    expect(merged.updated).toBe(1);
    expect(merged.header).toEqual(['order_id', 'amount', 'memo']);
    expect(merged.rows).toHaveLength(3);
    expect(merged.rows[0]).toEqual({ order_id: 'O001', amount: '150', memo: '新备注' });
    expect(merged.rows[1]).toEqual({ order_id: 'O002', amount: '200', memo: '' });
    expect(merged.rows[2]).toEqual({ order_id: 'O003', amount: '300' });
  });

  it('本期为空时完整保留历史行', () => {
    const merged = mergeRows(existing, [], ['order_id']);
    expect(merged.rows).toEqual(existing);
    expect(merged.inserted).toBe(0);
    expect(merged.updated).toBe(0);
  });

  it('复合自然键（channel + period）分别识别同键与新增', () => {
    const merged = mergeRows(
      [{ channel: '抖音', period: '2025-06', spend: '100' }],
      [
        { channel: '抖音', period: '2025-06', spend: '120' },
        { channel: '抖音', period: '2025-07', spend: '80' }
      ],
      SYNC_TABLE_SPECS.channels.naturalKey
    );
    expect(merged.inserted).toBe(1);
    expect(merged.updated).toBe(1);
    expect(merged.rows.map((r) => r.spend)).toEqual(['120', '80']);
  });

  it('自然键为空时显式报错', () => {
    expect(() => mergeRows(existing, [], [])).toThrow(/naturalKey/);
  });
});

describe('publishCsvAtomically 原子发布与备份', () => {
  it('发布前生成备份，备份内容等于旧表，目标表变为新内容', () => {
    const dir = makeTempDir();
    const dest = path.join(dir, 'orders.csv');
    const backupDir = path.join(dir, 'backup');
    writeFileSync(dest, 'order_id,amount\nO001,100\n', 'utf8');

    const res = publishCsvAtomically(
      dest,
      ['order_id', 'amount'],
      [{ order_id: 'O001', amount: '150' }],
      backupDir
    );
    expect(res.backupFile).toBeDefined();
    expect(readFileSync(res.backupFile!, 'utf8')).toBe('order_id,amount\nO001,100\n');
    expect(readFileSync(dest, 'utf8')).toBe('order_id,amount\nO001,150\n');
    expect(res.tmpFile).not.toBe(dest);
  });

  it('发布异常时原表不变且临时文件被清理', () => {
    const dir = makeTempDir();
    const dest = path.join(dir, 'orders.csv');
    const old = 'order_id,amount\nO001,100\n';
    writeFileSync(dest, old, 'utf8');
    // backupDir 指向普通文件：备份阶段抛错，rename 不会执行
    const blocker = path.join(dir, 'not-a-dir');
    writeFileSync(blocker, 'x', 'utf8');

    expect(() =>
      publishCsvAtomically(dest, ['order_id'], [{ order_id: 'O002' }], blocker)
    ).toThrow();
    expect(readFileSync(dest, 'utf8')).toBe(old);
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toHaveLength(0);
  });
});

describe('runWithRetry 失败重试', () => {
  it('首次成功不重试', async () => {
    let calls = 0;
    const value = await runWithRetry(async () => {
      calls++;
      return 'ok';
    }, 1);
    expect(value).toBe('ok');
    expect(calls).toBe(1);
  });

  it('失败一次后重试成功', async () => {
    let calls = 0;
    const value = await runWithRetry(async () => {
      if (++calls === 1) throw new Error('transient');
      return 'recovered';
    }, 1);
    expect(value).toBe('recovered');
    expect(calls).toBe(2);
  });

  it('重试仍失败则抛出最后一次错误', async () => {
    let calls = 0;
    await expect(
      runWithRetry(async () => {
        calls++;
        throw new Error(`fail-${calls}`);
      }, 1)
    ).rejects.toThrow('fail-2');
    expect(calls).toBe(2);
  });
});

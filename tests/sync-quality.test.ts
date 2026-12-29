/**
 * 同步质量门禁单元测试：批次完整性检查（架构文档 4.2 规则 5「完整性趋势」）。
 *
 * 规则约定（与实现注释一致）：
 * - 干跑不告警（数据未发布）；
 * - 首次同步无历史基准（prevRowCount=0）不告警；
 * - 零接受行不告警（全拒时 status=failed 已覆盖，避免重复告警）；
 * - 行数环比跌幅 > 阈值（30%）才告警，告警不阻断发布，需人工确认。
 */
import { describe, expect, it } from 'vitest';
import {
  COMPLETENESS_DROP_THRESHOLD,
  checkCompleteness,
} from '../server/sync-quality';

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
});

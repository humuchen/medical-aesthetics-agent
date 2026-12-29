/**
 * 同步质量门禁：批次完整性检查（架构文档 4.2 规则 5「完整性趋势」）。
 *
 * 独立纯函数模块，便于单测（tests/sync-quality.test.ts）与后续阶段 B
 * 连接器复用。checkCompleteness 已在 main.ts runSourceSync 发布后调用；
 * 逐行质量规则（非空/日期/数值/值域/枚举/引用完整性）目前仍内联在
 * runSourceSync 中，触发阶段 B 连接器时一并下沉到本文件。
 */

/** 本期行数较现有标准表环比跌幅超过此值即告警（疑似导出不完整） */
export const COMPLETENESS_DROP_THRESHOLD = 0.3;

export interface CompletenessCheckInput {
  /** 发布前现有标准表行数（0 = 首次同步，跳过检查） */
  prevRowCount: number;
  /** 本期接受行数 */
  acceptedRows: number;
  /** 干跑模式不告警（数据未发布） */
  dryRun?: boolean;
}

/**
 * 评估批次完整性，返回告警文案（null = 无需告警）。
 * 触发条件：非干跑、有历史基准、本期行数环比跌幅 > 阈值。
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

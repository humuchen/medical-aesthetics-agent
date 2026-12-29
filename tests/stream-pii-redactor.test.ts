/**
 * 流式 PII 脱敏器一致性回归测试
 *
 * 性质约定（与实现注释一致）：
 * - PII 本体（手机号/身份证/银行卡/邮箱/sk- 密钥）在任何切分方式下，流式输出中一定已被脱敏；
 * - 与全量脱敏的唯一允许差异：已发送的 PII 前缀（如 "+86 "）追不回来，本体仍脱敏；
 * - 非 PII 文本（含长数字串）原样通过。
 */
import { describe, expect, it } from 'vitest';
import {
  initHarnessCore,
  sanitizeAssistantOutput,
  StreamPiiRedactor,
} from '../server/harness-bridge';

initHarnessCore();

/** 全量脱敏后仍残留的 PII 模式（用于"绝不泄露"断言） */
const PII_RESIDUE =
  /1[3-9]\d{9}|\d{17}[\dXx]\b|(?:sk|pk|AKIA)[-_A-Za-z0-9]{10,}|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

type Case = { label: string; text: string; splits: number[][]; expectStream?: string };

const cases: Case[] = [
  {
    label: '手机号整段',
    text: '客户手机13812345678请跟进',
    splits: [
      [2, 4, 4, 4, 6],
      [1, 1, 10, 6, 2],
      [20],
    ],
  },
  {
    label: '手机号在流末尾',
    text: '请回拨 13987654321',
    splits: [
      [4, 2, 11],
      [4, 17],
    ],
  },
  {
    label: '身份证18位含X',
    text: '证件号11010119900101123X记录',
    splits: [
      [4, 6, 6, 6, 2],
      [1, 4, 6, 12, 3],
    ],
  },
  {
    label: 'sk密钥拆片',
    text: 'key: sk-abcdef1234567890 已配置',
    splits: [
      [4, 2, 15, 4],
      [4, 15, 1, 4],
      [5, 2, 1, 2, 10, 5],
    ],
  },
  {
    label: '邮箱逐字喂入',
    text: '联系 ops@example.com 获取数据',
    splits: [
      [3, 4, 7, 4],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    ],
  },
  {
    label: '正常中文无PII',
    text: '上月营收环比增长12%，客单价提升',
    splits: [
      [6, 5, 4],
      [2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    ],
  },
  {
    label: '长数字串非PII（订单号不误伤）',
    text: '订单号9876543210987654321已处理',
    splits: [[4, 10, 9]],
  },
  {
    label: '+86前缀（已知表面差异：前缀可见、本体脱敏）',
    text: '电话 +86 13812345678 回电',
    splits: [[2, 4, 3, 9, 4]],
    expectStream: '电话 +86 ***[phone] 回电',
  },
];

function runStream(text: string, lens: number[]): string {
  const r = new StreamPiiRedactor();
  let out = '';
  let rest = text;
  // 末尾补一个兜底切片，保证总长一定盖满
  for (const n of [...lens, text.length]) {
    const take = Math.min(n, rest.length);
    if (take > 0) out += r.push(rest.slice(0, take));
    rest = rest.slice(take);
    if (rest.length === 0) break;
  }
  return out + r.finish();
}

describe('StreamPiiRedactor 流式脱敏一致性', () => {
  for (const c of cases) {
    for (const lens of c.splits) {
      it(`[${c.label}] 切分=[${lens.join(',')}] 与全量脱敏一致且不泄露`, () => {
        const out = runStream(c.text, lens);
        const full = sanitizeAssistantOutput(c.text);
        const expected = c.expectStream ?? full;

        // 1) 与期望（或全量脱敏）一致
        expect(out).toBe(expected);
        // 2) 绝不泄露：流式输出中不得残留全量文本中已被脱敏的 PII
        expect(PII_RESIDUE.test(out) && !PII_RESIDUE.test(full)).toBe(false);
      });
    }
  }
});

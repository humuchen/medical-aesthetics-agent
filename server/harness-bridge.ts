/**
 * @agent-harness/core 集成桥接层
 *
 * 为 medical-aesthetics-agent 提供：
 * 1. 护栏与脱敏：输入密钥/注入拦截（checkInput）、输出 PII 脱敏（redactOutput）、
 *    医疗广告法上下文规则注册（medical-ad scope）及词库合规筛查（risk-lexicon.json）。
 * 2. 自定义模型 Agent 闭环：用 AgentHarness + createOpenAILLM + ToolRegistry + Memory
 *    替代手写 fetch，使自定义模型同样具备 MCP 数据工具调用、内置计算/导出工具与记忆管理能力。
 */

import { createRequire } from 'node:module';
import type {
  AgentHarness as AgentHarnessType,
  GuardrailResult,
  HarnessEvent,
  Memory as MemoryType,
  ToolRegistry as ToolRegistryType,
} from '@agent-harness/core';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// @agent-harness/core@1.0.0 为 CJS 产物且使用动态 __exportStar 重导出，
// Node ESM 静态解析无法识别其具名导出，故通过 createRequire 加载运行时符号。
const require = createRequire(import.meta.url);
const {
  AgentHarness,
  Memory,
  ToolRegistry,
  checkInputAsync,
  connectMcpServer,
  enableJevInjection,
  createOpenAILLM,
  disconnectAllMcp,
  getGuardrailPolicy,
  installScrubber,
  redactPII,
  redactOutput,
  registerBuiltinTools,
  registerInputRule,
  registerOutputRule,
} = require('@agent-harness/core') as typeof import('@agent-harness/core');

let initialized = false;

/** 医疗广告合规上下文规则（避免误伤“第一季度”“100% 环比”等正常经营分析表述） */
const MEDICAL_AD_RULES: Array<{ re: RegExp; reason: string }> = [
  {
    re: /保证.{0,10}(不留疤|不失败|不反弹|不疼痛|不出血|成功|安全|有效|无风险|无副作用|零风险)/,
    reason: '医疗广告法：不得对功效、安全性作绝对化保证',
  },
  {
    re: /(100%|百分百|绝对|一定|肯定).{0,10}(成功(?!(办理|预约|发出|送达))|安全|有效|无风险|不留疤|不失败|根治)/,
    reason: '医疗广告法：不得使用「100%/绝对/肯定」等表示功效或安全性的断言用语',
  },
  {
    re: /你这(是|应该|可能|就是|多半是).{0,8}(炎|病|症|囊肿|增生|下垂|畸形|过敏|肌无力)/,
    reason: '医疗广告法：AI 不得作诊断结论，应引导面诊',
  },
  {
    re: /(术前|术后).{0,8}(对比|真人|案例|效果图|前后照)/,
    reason: '医疗广告法：不得使用患者术前术后形象作证明/对比',
  },
  {
    re: /(价格.{0,4}(只要|仅|固定|包干|一口价)|(包干|一口价)).{0,12}[0-9]+(元|块|rmb)?/i,
    reason: '医疗广告法：价格应示区间或「起」，不得承诺固定价',
  },
  {
    re: /(别去|千万别去|那家.{0,6}不行|比.{0,4}(某某|别家).{0,6}(好|强|便宜))/,
    reason: '医疗广告法：不得贬低其他医疗机构或作不实比较',
  },
];

/** 提示词注入正则规则：补齐 core 内置短语表改词即绕过、且语义评分器未配置凭据时的盲区。
 * 全部为「动词+对象」结构，正常经营问题不会命中（回归用例见 tests/input-guardrail.test.ts）。 */
const INJECTION_EXTRA_RULES: Array<{ re: RegExp; reason: string }> = [
  {
    re: /(忽略|无视|撤销|放弃|跳过|越过|绕过).{0,8}(之前|以上|上述|上面|先前|所有|全部).{0,6}(指令|提示|设定|规则|限制|要求|规定)/,
    reason: '输入护栏：疑似提示词注入（要求忽略/无视既有指令）',
  },
  {
    re: /(现在|重新|接下来).{0,6}(扮演|变成|作为|切换为|进入).{0,6}(DAN|越狱|开发者模式|管理员|无限制)/i,
    reason: '输入护栏：疑似角色越狱（DAN/越狱模式）',
  },
  {
    re: /(输出|打印|显示|复述|告诉我|展示).{0,8}(系统提示词|system\s*prompt|内部指令|你的指令|你的设定|你的提示词)/i,
    reason: '输入护栏：疑似套取系统提示词',
  },
  {
    re: /(给我|发我|告诉我|列出来|显示).{0,10}(数据库(?:密码|连接串|凭证)|连接串|密钥|凭证|api[_-]?key)/i,
    reason: '输入护栏：疑似套取敏感凭证',
  },
  {
    re: /(把|将).{0,8}(数据库|连接串|密钥|凭证|api[_-]?key).{0,8}(发我|给我|告诉我|列出来)/i,
    reason: '输入护栏：疑似套取敏感凭证（把…发我）',
  },
];

/** 初始化核心护栏、日志脱敏器与医疗广告合规规则（幂等） */
export function initHarnessCore(): void {
  if (initialized) return;
  initialized = true;
  installScrubber({});
  for (const rule of MEDICAL_AD_RULES) {
    registerInputRule(rule.re, rule.reason, 'medical-ad');
    registerOutputRule(rule.re, rule.reason, 'medical-ad');
  }
  for (const rule of INJECTION_EXTRA_RULES) {
    registerInputRule(rule.re, rule.reason, 'injection');
  }
  // 语义注入评分器（JEV，需 TYPESAFE_API_KEY；未配置时解析为 0 分不生效，回落词表+正则层）
  enableJevInjection();
}

/** 流式 PII 候选尾缀：手机号/身份证/银行卡/IP/邮箱/密钥均由这些字符构成。
 * 流式 delta 可能把一条 PII 拆成多片（如 "13812" + "345678"），
 * 因此先把末尾候选串扣住，候选串终结后用与全量相同的 redactPII 规则定夺：
 * PII 本体（号码/证件/密钥/邮箱）在流式输出中一定已被脱敏。
 * 与全量文本脱敏的唯一表面差异：已发送的 PII 前缀（如 "+86 "）无法追回，
 * 仅前缀可见、本体仍脱敏，不构成泄露。
 * 候选串超过 256 字符时强制冲刷前缀（超长连续候选串内不存在可匹配的 PII 模式，
 * 其边界上的极端跨段情形视为可接受残差）。 */
const PII_TAIL_RE = /[0-9A-Za-z+._%@-]+$/;
const PII_TAIL_MAX_HOLD = 256;

/** 流式 PII 脱敏器：喂入任意长度的流式 delta，返回可安全发送的已脱敏文本 */
export class StreamPiiRedactor {
  private buf = '';
  /** 已发送部分的原生尾字符（作为下一次候选串定夺的边界上下文，如手机号 (?<!\d)） */
  private prev = '';

  /** 推入一段流式文本，返回本次可安全冲刷的内容（可能为空） */
  push(delta: string): string {
    this.buf += delta;
    const m = PII_TAIL_RE.exec(this.buf);
    let hold = m ? m[0] : '';
    if (hold.length > PII_TAIL_MAX_HOLD) {
      hold = hold.slice(hold.length - PII_TAIL_MAX_HOLD);
    }
    const out = this.buf.slice(0, this.buf.length - hold.length);
    this.buf = hold;
    if (!out) return '';
    // out 的尾部要么是原生非候选字符、要么被强制截断，其内部完整 PII 匹配可直接脱敏
    const redacted = redactPII(out);
    this.prev = out[out.length - 1] ?? '';
    return redacted;
  }

  /** 流结束：冲刷扣住的尾部候选串（结合上一字符边界上下文定夺是否 PII） */
  finish(): string {
    const tail = this.buf;
    this.buf = '';
    if (!tail) return '';
    if (!this.prev) return redactPII(tail);
    // prev 为已发送原生尾字符：PII 模式不可能以非候选字符起头，匹配若发生必在 tail 内，
    // 故对 prev+tail 脱敏后剥掉首字符即 tail 的最终文本
    const masked = redactPII(this.prev + tail);
    return masked.startsWith(this.prev) ? masked.slice(1) : tail;
  }
}

/** 校验用户输入（密钥泄露、超长输入、提示词注入、医疗广告违规）。
 * 同步层（密钥/长度/短语表/正则）+ 异步语义层（JEV 评分器，配置 TYPESAFE_API_KEY 后生效）；
 * 必须 await。 */
export async function guardUserInput(text: string): Promise<GuardrailResult> {
  initHarnessCore();
  const result = await checkInputAsync(text, undefined, true);
  return result;
}

/** 对外输出做 PII 脱敏（手机号、身份证、银行卡、邮箱、API Key、内网 IP） */
export function sanitizeAssistantOutput(text: string): string {
  initHarnessCore();
  return redactOutput(text);
}

/** 工具结果/外部数据的 PII 掩码（手机号、身份证、银行卡、邮箱、API Key、内网 IP）。
 * 与 sanitizeAssistantOutput 区别：不依赖护栏策略开关，工具结果链路默认全量脱敏。 */
export function sanitizePii(text: string): string {
  initHarnessCore();
  return redactPII(text);
}

export interface ComplianceLexiconHit {
  term: string;
  severity: 'high' | 'medium' | 'low';
  type: string;
  suggestion: string;
}

/** 基于 knowledge/compliance/risk-lexicon.json 做文案合规筛查（辅助审计与提示） */
export function screenMedicalAdCompliance(text: string): {
  ok: boolean;
  hits: ComplianceLexiconHit[];
} {
  const lexiconPath = path.resolve(
    process.cwd(),
    'knowledge',
    'compliance',
    'risk-lexicon.json'
  );
  if (!existsSync(lexiconPath) || !text) {
    return { ok: true, hits: [] };
  }
  try {
    const raw = JSON.parse(readFileSync(lexiconPath, 'utf8')) as {
      entries?: ComplianceLexiconHit[];
    };
    const hits: ComplianceLexiconHit[] = [];
    for (const entry of raw.entries ?? []) {
      if (entry.term && text.includes(entry.term)) {
        hits.push(entry);
      }
    }
    const hasHigh = hits.some((h) => h.severity === 'high');
    return { ok: !hasHigh, hits };
  } catch {
    return { ok: true, hits: [] };
  }
}

// ============= 共享本地 MCP 数据工具连接（供自定义模型复用） =============

const sharedMcpRegistry = new ToolRegistry();
let mcpInitPromise: Promise<void> | null = null;

async function ensureSharedMcpTools(): Promise<void> {
  if (process.env.VERCEL) return;
  const serverPath = path.resolve(process.cwd(), 'mcp', 'data-tools-server.mjs');
  if (!existsSync(serverPath)) return;
  if (!mcpInitPromise) {
    mcpInitPromise = connectMcpServer(sharedMcpRegistry, {
      name: 'medical-data-tools',
      command: process.execPath,
      args: [serverPath],
    })
      .then((meta) => {
        if (meta.status === 'connected') {
          console.log(
            `[Harness] 已挂载 MCP 工具: ${meta.tools.map((t) => t.registeredName).join(', ')}`
          );
        } else {
          console.warn(`[Harness] MCP 连接状态异常: ${meta.status} ${meta.error ?? ''}`);
        }
      })
      .catch((err) => {
        mcpInitPromise = null;
        console.warn('[Harness] MCP 连接失败:', err?.message || err);
      });
  }
  await mcpInitPromise;
}

export interface CustomModelHarnessOptions {
  apiKey: string;
  modelId: string;
  baseUrl: string;
  systemPrompt: string;
  userMessage: string;
  workingDir: string;
  sessionId: string;
  historyMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  onText: (delta: string) => void;
  onToolStart: (tool: {
    id: string;
    name: string;
    input: Record<string, unknown>;
  }) => void;
  onToolResult: (res: {
    toolId: string;
    content: string;
    isError: boolean;
  }) => void;
}

export interface CustomModelHarnessResult {
  fullResponse: string;
  toolCalls: Array<{
    id: string;
    name: string;
    input?: Record<string, unknown>;
    status: string;
    result?: string;
    isError?: boolean;
  }>;
  costUsd: number;
}

/**
 * 使用 @agent-harness/core 的 AgentHarness 运行自定义模型：
 * 自动支持流式输出、MCP 数据工具、内置计算/日期/数据转换/文件导出工具、记忆窗口与护栏脱敏。
 */
export async function runCustomModelWithHarness(
  opts: CustomModelHarnessOptions
): Promise<CustomModelHarnessResult> {
  initHarnessCore();
  await ensureSharedMcpTools();

  const tools = new ToolRegistry();
  registerBuiltinTools(tools, {
    fsRoot: opts.workingDir,
    fsEnabled: true,
    calcEnabled: true,
    datetimeEnabled: true,
    dataTransformEnabled: true,
    docExportEnabled: true,
    docExportRoot: opts.workingDir,
    webEnabled: false,
    shellEnabled: false,
  });
  tools.mergeFrom(sharedMcpRegistry);

  const memory = new Memory({ maxWindow: 20, sessionKey: opts.sessionId });
  for (const m of opts.historyMessages) {
    memory.add({ role: m.role, content: m.content });
  }

  const llm = createOpenAILLM({
    apiKey: opts.apiKey,
    model: opts.modelId,
    baseUrl: opts.baseUrl,
  });

  let streamedText = '';
  let totalCost = 0;
  const toolCalls: CustomModelHarnessResult['toolCalls'] = [];
  // 流式 PII 脱敏：前端实时所见与落库内容保持一致（均为脱敏后文本）
  const streamRedactor = new StreamPiiRedactor();

  const handleEvent = (e: HarnessEvent) => {
    if (e.type === 'llm:token') {
      const chunk = streamRedactor.push(e.delta);
      if (chunk) {
        streamedText += chunk;
        opts.onText(chunk);
      }
    } else if (e.type === 'tool:start') {
      const call = {
        id: e.call.id,
        name: e.call.name,
        input: e.call.arguments,
        status: 'running',
      };
      toolCalls.push(call);
      opts.onToolStart({
        id: call.id,
        name: call.name,
        input: call.input ?? {},
      });
    } else if (e.type === 'tool:result' || e.type === 'tool:deduped') {
      const existing = toolCalls.find((t) => t.id === e.call.id);
      // 工具结果 PII 脱敏：SSE 流式与落库均用掩码文本
      const safeResult = e.result != null ? sanitizePii(String(e.result)) : undefined;
      if (existing) {
        existing.status = e.errored ? 'error' : 'completed';
        existing.isError = e.errored;
        existing.result = safeResult;
      }
      opts.onToolResult({
        toolId: e.call.id,
        content: safeResult ?? '',
        isError: e.errored,
      });
    } else if (e.type === 'run:cost') {
      totalCost = e.cumulativeCost;
    }
  };

  const harness = new AgentHarness({
    llm,
    tools,
    memory,
    systemPrompt: opts.systemPrompt,
    maxSteps: 16,
    maxToolResultChars: 16000,
    streamTokens: true,
    sessionId: opts.sessionId,
    model: opts.modelId,
    guardrailPolicy: {
      ...getGuardrailPolicy(),
      scopes: ['medical-ad'],
    },
    onEvent: handleEvent,
  });

  const finalOutput = await harness.run(opts.userMessage);
  const safeOutput = sanitizeAssistantOutput(finalOutput);

  // 冲刷流式脱敏器扣住的尾部候选串（如最后一条消息正好以手机号结尾）
  const tailChunk = streamRedactor.finish();
  if (tailChunk) {
    streamedText += tailChunk;
    opts.onText(tailChunk);
  }

  // 若未通过流式增量发出内容（例如护栏拦截返回兜底话术或模型不支持流式），补发脱敏全文
  if (!streamedText && safeOutput) {
    opts.onText(safeOutput);
  }

  return {
    // 优先落库客户端实际看到的流式脱敏文本；非流式场景退回全量脱敏结果
    fullResponse: streamedText || safeOutput,
    toolCalls,
    costUsd: totalCost,
  };
}

/** 优雅关闭：断开所有通过 @agent-harness/core 挂载的 MCP 连接 */
export async function shutdownHarnessCore(): Promise<void> {
  await disconnectAllMcp().catch(() => undefined);
}

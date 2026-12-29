/**
 * @agent-harness/core 集成桥接层
 *
 * 为 medical-aesthetics-agent 提供：
 * 1. 护栏与脱敏：输入密钥/注入拦截（checkInput）、输出 PII 脱敏（redactOutput）、
 *    医疗广告法上下文规则注册（medical-ad scope）及词库合规筛查（risk-lexicon.json）。
 * 2. 自定义模型 Agent 闭环：用 AgentHarness + createOpenAILLM + ToolRegistry + Memory
 *    替代手写 fetch，使自定义模型同样具备 MCP 数据工具调用、内置计算/导出工具与记忆管理能力。
 */

import {
  AgentHarness,
  Memory,
  ToolRegistry,
  checkInput,
  connectMcpServer,
  createOpenAILLM,
  disconnectAllMcp,
  getGuardrailPolicy,
  installScrubber,
  redactOutput,
  registerBuiltinTools,
  registerInputRule,
  registerOutputRule,
  type GuardrailResult,
  type HarnessEvent,
} from '@agent-harness/core';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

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

/** 初始化核心护栏、日志脱敏器与医疗广告合规规则（幂等） */
export function initHarnessCore(): void {
  if (initialized) return;
  initialized = true;
  installScrubber({});
  for (const rule of MEDICAL_AD_RULES) {
    registerInputRule(rule.re, rule.reason, 'medical-ad');
    registerOutputRule(rule.re, rule.reason, 'medical-ad');
  }
}

/** 校验用户输入（密钥泄露、超长输入、提示词注入） */
export function guardUserInput(text: string): GuardrailResult {
  initHarnessCore();
  return checkInput(text);
}

/** 对外输出做 PII 脱敏（手机号、身份证、银行卡、邮箱、API Key、内网 IP） */
export function sanitizeAssistantOutput(text: string): string {
  initHarnessCore();
  return redactOutput(text);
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

  const handleEvent = (e: HarnessEvent) => {
    if (e.type === 'llm:token') {
      streamedText += e.delta;
      opts.onText(e.delta);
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
      if (existing) {
        existing.status = e.errored ? 'error' : 'completed';
        existing.isError = e.errored;
        existing.result = e.result;
      }
      opts.onToolResult({
        toolId: e.call.id,
        content: e.result,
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

  // 若未通过流式增量发出内容（例如护栏拦截返回兜底话术或模型不支持流式），补发全文
  if (!streamedText && safeOutput) {
    opts.onText(safeOutput);
  }

  return {
    fullResponse: safeOutput || streamedText,
    toolCalls,
    costUsd: totalCost,
  };
}

/** 优雅关闭：断开所有通过 @agent-harness/core 挂载的 MCP 连接 */
export async function shutdownHarnessCore(): Promise<void> {
  await disconnectAllMcp().catch(() => undefined);
}

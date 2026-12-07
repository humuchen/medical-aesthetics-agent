import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback
} from 'react';
import { createPortal } from 'react-dom';
import { Button, Glass, Slider } from 'glisse';
import { X } from 'lucide-react';

/**
 * 上下文用量
 * 触发按钮位于输入区模型选择右侧；点击向上弹出毛玻璃面板：
 * 大百分比 + 分段用量条 + 分类图例 + 上下文档位滑杆
 */

/** 用量分类（图例展示顺序） */
export interface ContextUsageCategory {
  key: string;
  label: string;
  tokens: number;
  color: string;
}

/** 上下文窗口档位（滑杆刻度，两端为档位、圆点为中间刻度） */
export interface ContextWindowOption {
  tokens: number;
  /** 容量名，如 1M / 512K */
  size: string;
  /** 级别名，如 标准 / 加长 / 超长 */
  tier: string;
}

/** 默认演示数据 */
export const DEMO_USAGE_CATEGORIES: ContextUsageCategory[] = [
  { key: 'system', label: '系统提示词', tokens: 8000, color: '#8b5cf6' },
  { key: 'tools', label: '工具及子智能体', tokens: 32000, color: '#10b981' },
  { key: 'messages', label: '对话消息', tokens: 61900, color: '#f97316' },
  { key: 'connectors', label: '连接器及MCP', tokens: 36000, color: '#eab308' },
  { key: 'skills', label: '技能', tokens: 3000, color: '#ec4899' }
];

/** 分段条段顺序（橙→黄→紫→绿→粉） */
const USAGE_BAR_ORDER = ['messages', 'connectors', 'system', 'tools', 'skills'];

/** 默认上下文档位：4 档，默认选中最右「1M · 超长」 */
export const DEMO_CONTEXT_OPTIONS: ContextWindowOption[] = [
  { tokens: 128000, size: '128K', tier: '标准' },
  { tokens: 256000, size: '256K', tier: '加长' },
  { tokens: 512000, size: '512K', tier: '长文' },
  { tokens: 1000000, size: '1M', tier: '超长' }
];

/** 用量占比告警阈值：≥90% 红色提示 */
const WARNING_RATIO = 0.9;

const formatK = (tokens: number) => `${(tokens / 1000).toFixed(1)}K`;
const formatPercent = (tokens: number, total: number) =>
  `${Math.min(100, (tokens / total) * 100).toFixed(1)}%`;

/** 分段用量条（按占比成比例渲染；可显式指定段顺序以对齐设计稿） */
function UsageBar({
  categories,
  total,
  height,
  gap = 2,
  width,
  order,
  className
}: {
  categories: ContextUsageCategory[];
  total: number;
  height: number;
  gap?: number;
  width?: number;
  /** 分类 key 的显式段顺序；缺省按占比大→小 */
  order?: string[];
  className?: string;
}) {
  const segments = order
    ? order
        .map((key) => categories.find((category) => category.key === key))
        .filter((category): category is ContextUsageCategory => !!category)
        .concat(categories.filter((category) => !order.includes(category.key)))
    : [...categories].sort((a, b) => b.tokens - a.tokens);
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        gap,
        width,
        height,
        borderRadius: 999,
        overflow: 'hidden'
      }}
      role="img"
      aria-label="上下文构成"
    >
      {segments.map((category) => (
        <div
          key={category.key}
          style={{
            flexGrow: Math.max(category.tokens, 1),
            flexBasis: 0,
            minWidth: 2,
            borderRadius: 3,
            background: category.color
          }}
        />
      ))}
    </div>
  );
}

interface ContextUsageControlProps {
  /** 分类用量（tokens 固定，随档位总量折算百分比） */
  categories?: ContextUsageCategory[];
  /** 上下文档位（滑杆刻度） */
  options?: ContextWindowOption[];
  /** 初始档位下标，默认最右档 */
  defaultOptionIndex?: number;
  /** 覆盖已用 tokens（默认取分类求和） */
  usedTokensOverride?: number;
  /** 切换档位回调（接入真实配置时使用） */
  onOptionChange?: (option: ContextWindowOption, index: number) => void;
}

/** 滑杆刻度圆点位置：补偿 glisse 滑块宽度（36px），使圆点与档位滑块停留点重合 */
function dotLeft(index: number, segments: number, thumbWidth = 36) {
  const pct = (index / Math.max(1, segments)) * 100;
  const offset = thumbWidth / 2 - (thumbWidth * pct) / 100;
  return `calc(${pct}% + ${offset.toFixed(1)}px)`;
}

export function ContextUsageControl({
  categories = DEMO_USAGE_CATEGORIES,
  options = DEMO_CONTEXT_OPTIONS,
  defaultOptionIndex = options.length - 1,
  usedTokensOverride,
  onOptionChange
}: ContextUsageControlProps) {
  const [open, setOpen] = useState(false);
  const [optionIndex, setOptionIndex] = useState(() =>
    Math.min(Math.max(0, defaultOptionIndex), options.length - 1)
  );

  const triggerRef = useRef<HTMLDivElement>(null);
  const panelWrapRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  const used =
    usedTokensOverride ?? categories.reduce((sum, c) => sum + c.tokens, 0);
  const total = options[optionIndex]?.tokens ?? 1000000;
  const ratio = total > 0 ? used / total : 0;
  const percentText = formatPercent(used, Math.max(total, used));
  const isDanger = ratio >= WARNING_RATIO;
  const option = options[optionIndex] ?? options[options.length - 1];

  // 弹层定位：打开于触发按钮上方，首选与触发按钮左缘对齐（原型图布局），
  // 超出视口右缘时整体左移夹紧；上方放不下时翻到下方
  const updatePos = useCallback(() => {
    const triggerRect = triggerRef.current?.getBoundingClientRect();
    if (!triggerRect) return;
    const width = panelWrapRef.current?.offsetWidth ?? 300;
    const height = panelWrapRef.current?.offsetHeight ?? 380;
    const margin = 8;
    const gap = 8;
    let left = triggerRect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    let top = triggerRect.top - height - gap;
    if (top < margin) top = triggerRect.bottom + gap;
    setPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePos();
  }, [open, updatePos]);

  // 点击外部 / Esc 关闭；打开期间跟随窗口尺寸与滚动重算位置
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (panelWrapRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePos]);

  return (
    <>
      {/* 触发按钮：迷你分段条 + 百分比（弹层打开时被遮挡，原型图未直接展示） */}
      <div className="relative" ref={triggerRef}>
        <Button
          variant="glass"
          className="glisse-text-button"
          size="sm"
          onClick={() => setOpen(!open)}
          aria-label={`上下文用量 ${percentText}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          style={{ gap: 6 }}
        >
          <UsageBar
            categories={categories}
            total={Math.max(total, used)}
            height={4}
            width={28}
            gap={1}
            order={USAGE_BAR_ORDER}
          />
          <span className="text-[12px] tabular-nums">{percentText}</span>
        </Button>
      </div>

      {/* 弹层：Portal + fixed，向上弹出、水平夹紧视口 */}
      {open &&
        createPortal(
          <div
            ref={panelWrapRef}
            className="fixed z-[3000]"
            style={pos}
            role="dialog"
            aria-label="上下文用量"
          >
            <Glass className="glass-dropdown" style={{ width: 300 }}>
              <div className="p-4">
                {/* 标题栏 */}
                <div className="flex items-center">
                  <span className="text-[14px] font-medium">上下文用量</span>
                  <Button
                    variant="glass"
                    size="sm"
                    className="glisse-text-button ml-auto"
                    icon={<X size={16} />}
                    aria-label="关闭上下文用量"
                    onClick={() => setOpen(false)}
                  />
                </div>

                {/* 大百分比 + 已使用/总量 */}
                <div className="mt-3 flex items-baseline gap-2">
                  <span
                    className="text-[26px] font-bold leading-none tabular-nums"
                    style={{
                      color: isDanger ? 'var(--app-danger)' : 'var(--app-text)'
                    }}
                  >
                    {percentText}
                  </span>
                  <span
                    className="text-[11px] tabular-nums whitespace-nowrap"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    已使用 {formatK(used)}/{formatK(total)}
                  </span>
                </div>

                {/* 分段用量条 */}
                <UsageBar
                  className="mt-3"
                  categories={categories}
                  total={Math.max(total, used)}
                  height={6}
                  order={USAGE_BAR_ORDER}
                />

                {/* 分类图例 */}
                <div className="mt-3 flex flex-col gap-2">
                  {categories.map((category) => (
                    <div
                      key={category.key}
                      className="flex items-center gap-2.5"
                    >
                      <span
                        className="h-2 w-2 flex-shrink-0 rounded-full"
                        style={{ backgroundColor: category.color }}
                      />
                      <span className="flex-1 text-[13px]">
                        {category.label}
                      </span>
                      <span
                        className="text-[12px] tabular-nums"
                        style={{ color: 'var(--app-text-muted)' }}
                      >
                        {formatPercent(category.tokens, Math.max(total, used))}
                      </span>
                    </div>
                  ))}
                </div>

                <div
                  className="glass-dropdown__divider"
                  style={{ margin: '14px 2px 12px' }}
                />

                {/* 上下文档位滑杆（glisse Slider） */}
                <div className="text-center text-[13px] font-semibold">
                  {option.size} 上下文 · {option.tier}
                </div>
                <div className="relative mt-1.5">
                  {options.map(
                    (opt, index) =>
                      index > 0 &&
                      index < options.length - 1 && (
                        <span
                          key={opt.size}
                          className="ctx-slider__dot"
                          style={{ left: dotLeft(index, options.length - 1) }}
                        />
                      )
                  )}
                  <Slider
                    min={0}
                    max={Math.max(1, options.length - 1)}
                    step={1}
                    value={optionIndex}
                    aria-label="上下文窗口大小"
                    aria-valuetext={`${option.size} 上下文 · ${option.tier}`}
                    onValueChange={(index) => {
                      setOptionIndex(index);
                      onOptionChange?.(options[index], index);
                    }}
                  />
                </div>
              </div>
            </Glass>
          </div>,
          document.body
        )}
    </>
  );
}

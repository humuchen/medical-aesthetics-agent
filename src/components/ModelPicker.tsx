import { useState, useRef, useEffect } from 'react';
import { Button, Glass, Sheet } from 'glisse';
import { Check, ChevronUp, Pencil } from 'lucide-react';
import { Tag } from './ui/Tag';
import { Model } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';

interface ModelPickerProps {
  models: Model[];
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  /** 打开「添加模型」弹框 */
  onOpenAddModel: () => void;
  /** 下拉展开状态变化回调（用于外部联动隐藏悬浮元素，避免遮挡） */
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
}

/** 模型图标色板（按 modelId 稳定取色） */
const MODEL_DOT_COLORS = [
  '#e8538a',
  '#0594fa',
  '#00a870',
  '#ed7b2f',
  '#a25eb5',
  '#5c6bc0',
  '#26a69a',
  '#b45309'
];

function dotColor(modelId: string) {
  let hash = 0;
  for (let i = 0; i < modelId.length; i++) {
    hash = (hash * 31 + modelId.charCodeAt(i)) >>> 0;
  }
  return MODEL_DOT_COLORS[hash % MODEL_DOT_COLORS.length];
}

/**
 * 模型选择下拉
 * glisse Combobox 同款弹层：毛玻璃卡片 + 圆角胶囊高亮行
 */
export function ModelPicker({
  models,
  selectedModel,
  onModelChange,
  onOpenAddModel,
  onOpenChange,
  disabled
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  // 展开状态变化时通知外部（如隐藏「滚动到底部」悬浮按钮）
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  // 点击外部 / Esc 关闭（移动端 Sheet 自带下滑 / 点遮罩 / Esc 关闭，无需外部监听，
  // 否则 mousedown 会在 click 前提前收起 Sheet，导致点选失效）
  useEffect(() => {
    if (!open || isMobile) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, isMobile]);

  const current = models.find((m) => m.modelId === selectedModel);
  const displayName = (m?: Model) =>
    (m?.name || '').replace(/^⭐\s*/, '') || m?.modelId || '选择模型';

  /** 模型列表项（桌面下拉与移动端 Sheet 共用） */
  const renderModelItem = (model: Model) => {
    const isSelected = model.modelId === selectedModel;
    return (
      <button
        key={model.modelId}
        type="button"
        className="glass-dropdown__item"
        role="option"
        aria-selected={isSelected}
        data-selected={isSelected || undefined}
        onClick={() => {
          onModelChange(model.modelId);
          setOpen(false);
        }}
      >
        <span
          className="w-4 h-4 rounded-full flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0"
          style={{ backgroundColor: dotColor(model.modelId) }}
        >
          {(model.name || model.modelId)
            .replace(/^⭐\s*/, '')
            .charAt(0)
            .toUpperCase()}
        </span>
        <span className="flex-1 truncate min-w-0">
          {model.name.replace(/^⭐\s*/, '')}
          {model.isCustom && (
            <Tag
              size="small"
              variant="light"
              className="ml-1.5 align-middle"
            >
              自定义
            </Tag>
          )}
        </span>
        <span
          className="model-picker-id text-[11px] font-mono truncate max-w-[90px] flex-shrink-0"
          style={{ color: 'var(--app-text-placeholder)' }}
          title={model.description || model.modelId}
        >
          {model.modelId}
        </span>
        {isSelected && <Check size={14} className="flex-shrink-0" />}
      </button>
    );
  };

  /** 底部「配置自定义模型」入口（两种形态共用） */
  const renderConfigureItem = () => (
    <button
      type="button"
      className="glass-dropdown__item"
      onClick={() => {
        setOpen(false);
        onOpenAddModel();
      }}
    >
      <Pencil size={16} className="flex-shrink-0" />
      配置自定义模型
    </button>
  );

  return (
    <div className="relative" ref={containerRef}>
      {/* 触发按钮 */}
      <Button
        variant="glass"
        className="glisse-text-button min-w-0"
        size="sm"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        aria-label="选择模型"
        style={{ maxWidth: 220, gap: 6 }}
      >
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: dotColor(selectedModel || 'x') }}
        />
        <span className="truncate min-w-0">{displayName(current)}</span>
        <ChevronUp
          size={13}
          className="flex-shrink-0 transition-transform duration-150"
          style={{
            color: 'var(--app-text-placeholder)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)'
          }}
        />
      </Button>

      {/* 下拉面板：移动端为底部 Sheet，桌面端为 glisse Combobox 弹层 */}
      {isMobile ? (
        <Sheet
          open={open}
          onOpenChange={setOpen}
          title="选择模型"
          handle
          aria-label="模型列表"
        >
          <div className="glass-dropdown__list max-h-[46vh]">
            {models.length === 0 && (
              <div className="glass-dropdown__empty">暂无可用模型</div>
            )}
            {models.map(renderModelItem)}
          </div>

          {/* 底部：配置自定义模型 */}
          <div className="pt-1 pb-2">
            <div
              className="glass-dropdown__divider"
              style={{ marginBottom: 6 }}
            />
            {renderConfigureItem()}
          </div>
        </Sheet>
      ) : (
        open && (
          <Glass
            className="glass-dropdown absolute z-[1200]"
            style={{
              bottom: 'calc(100% + 8px)',
              right: 0,
              // 窄屏时随视口收缩（min() 在桌面端始终取 300px，行为不变）
              width: 'min(300px, calc(100vw - 24px))',
              borderRadius: 20
            }}
            role="listbox"
            aria-label="模型列表"
          >
            <div className="glass-dropdown__list max-h-[340px]">
              {models.length === 0 && (
                <div className="glass-dropdown__empty">暂无可用模型</div>
              )}
              {models.map(renderModelItem)}
            </div>

            {/* 底部：配置自定义模型 */}
            <div className="p-2 pt-0">
              <div
                className="glass-dropdown__divider"
                style={{ marginBottom: 6 }}
              />
              {renderConfigureItem()}
            </div>
          </Glass>
        )
      )}
    </div>
  );
}

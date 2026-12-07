import { useState, useRef, useEffect } from 'react';
import { Button, Glass } from 'glisse';
import { Check, ChevronUp, Pencil } from 'lucide-react';
import { Tag } from './ui/Tag';
import { Model } from '../types';

interface ModelPickerProps {
  models: Model[];
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  /** 打开「添加模型」弹框 */
  onOpenAddModel: () => void;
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
  disabled
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // 点击外部 / Esc 关闭
  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const current = models.find((m) => m.modelId === selectedModel);
  const displayName = (m?: Model) =>
    (m?.name || '').replace(/^⭐\s*/, '') || m?.modelId || '选择模型';

  return (
    <div className="relative" ref={containerRef}>
      {/* 触发按钮 */}
      <Button
        variant="glass"
        className="glisse-text-button"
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
        <span className="truncate">{displayName(current)}</span>
        <ChevronUp
          size={13}
          className="flex-shrink-0 transition-transform duration-150"
          style={{
            color: 'var(--app-text-placeholder)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)'
          }}
        />
      </Button>

      {/* 下拉面板（glisse Combobox） */}
      {open && (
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
            {models.map((model) => {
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
            })}
          </div>

          {/* 底部：配置自定义模型 */}
          <div className="p-2 pt-0">
            <div
              className="glass-dropdown__divider"
              style={{ marginBottom: 6 }}
            />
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
          </div>
        </Glass>
      )}
    </div>
  );
}

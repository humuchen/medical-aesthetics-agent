import { useState, useRef, useEffect } from 'react';
import type { CSSProperties } from 'react';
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

/** 菜单行通用布局（内容靠左，尾部信息靠右） */
const ROW_STYLE: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  textAlign: 'left',
  gap: 10
};

/**
 * 模型选择下拉（原型 · 图6）
 * Glass 面板 + glisse Button 行，底部「配置自定义模型」入口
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

      {/* 下拉面板 */}
      {open && (
        <Glass
          className="pop-solid absolute z-[1200] overflow-hidden"
          style={{
            bottom: 'calc(100% + 8px)',
            right: 0,
            width: 300,
            borderRadius: 14
          }}
          role="listbox"
          aria-label="模型列表"
        >
          <div className="max-h-[340px] overflow-y-auto p-2 space-y-1">
            {models.length === 0 && (
              <div
                className="px-3 py-4 text-xs text-center"
                style={{ color: 'var(--app-text-placeholder)' }}
              >
                暂无可用模型
              </div>
            )}
            {models.map((model) => {
              const isSelected = model.modelId === selectedModel;
              return (
                <Button
                  key={model.modelId}
                  variant="glass"
                  className="glisse-text-button"
                  size="md"
                  role="option"
                  aria-selected={isSelected}
                  tint={isSelected ? 'var(--app-accent)' : undefined}
                  style={ROW_STYLE}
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
                    className="text-[11px] font-mono truncate max-w-[90px] flex-shrink-0"
                    style={{ color: 'var(--app-text-placeholder)' }}
                    title={model.description || model.modelId}
                  >
                    {model.modelId}
                  </span>
                  {isSelected && <Check size={14} className="flex-shrink-0" />}
                </Button>
              );
            })}
          </div>

          {/* 底部：配置自定义模型 */}
          <div
            className="p-2 border-t"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <Button
              variant="glass"
              className="glisse-text-button"
              size="md"
              icon={<Pencil size={16} />}
              style={ROW_STYLE}
              onClick={() => {
                setOpen(false);
                onOpenAddModel();
              }}
            >
              配置自定义模型
            </Button>
          </div>
        </Glass>
      )}
    </div>
  );
}

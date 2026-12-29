import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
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

/** 桌面端下拉列表行高（.glass-dropdown__item min-height），用于按整行吸附高度 */
const LIST_ROW_HEIGHT = 32;
/** 列表内边距（上下各 6px） */
const LIST_PADDING = 12;
/** 列表下方固定区域（分隔线 13 + 「配置自定义模型」行 32 + 底部内边距 8） */
const DROPDOWN_FOOTER_HEIGHT = 53;
/** 弹层与触发按钮的间距 / 弹层距可视区上缘的最小留白 */
const POPUP_GAP = 8;
/** 列表最小可见高度（至少 3 行），避免极端矮窗口下列表塌缩 */
const MIN_LIST_HEIGHT = LIST_ROW_HEIGHT * 3 + LIST_PADDING;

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
  const popupRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  /** 桌面端弹层定位（fixed + Portal，脱离滚动容器的 overflow 裁剪） */
  const [popupStyle, setPopupStyle] = useState<{
    bottom: number;
    right: number;
    listMaxHeight: number;
  } | null>(null);

  // 展开状态变化时通知外部（如隐藏「滚动到底部」悬浮按钮）
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  // 打开时按触发按钮实时定位：fixed 贴按钮上方右对齐，列表高度夹进可用空间。
  // 欢迎页 Composer 处于 overflow-y-auto 滚动容器内，absolute 弹层会被容器
  // 上缘裁剪（弹框被遮挡的根因），故 Portal + fixed 渲染到 body（与 Composer
  // 二级子菜单同一做法）；高度上限取触发按钮到最近裁剪祖先（兜底视口）的距离。
  useLayoutEffect(() => {
    if (!open || isMobile) return;
    const anchor = containerRef.current;
    if (!anchor) return;

    // 自下而上找最近的裁剪祖先（overflow 裁剪 / fixed·sticky 顶层），以其上缘为界
    let topBound = POPUP_GAP;
    let node: HTMLElement | null = anchor.parentElement;
    while (node) {
      const style = window.getComputedStyle(node);
      const clipping =
        /(auto|scroll|hidden|clip)/.test(style.overflowY) ||
        style.position === 'fixed' ||
        style.position === 'sticky';
      if (clipping && node !== document.body) {
        topBound = Math.max(topBound, node.getBoundingClientRect().top + POPUP_GAP);
        break;
      }
      node = node.parentElement;
    }

    const rect = anchor.getBoundingClientRect();
    // 弹层卡片可用高度 = 触发按钮上缘到上边界；扣除底部固定区域后即列表上限
    const cardRoom = rect.top - POPUP_GAP - topBound;
    const listRoom = Math.max(MIN_LIST_HEIGHT, cardRoom - DROPDOWN_FOOTER_HEIGHT);
    // 按整行吸附，避免列表底缘出现被裁一半的行
    const snapped =
      LIST_PADDING + Math.floor((listRoom - LIST_PADDING) / LIST_ROW_HEIGHT) * LIST_ROW_HEIGHT;
    const listMaxHeight = Math.max(MIN_LIST_HEIGHT, Math.min(340, snapped));

    setPopupStyle({
      bottom: window.innerHeight - rect.top + POPUP_GAP,
      right: window.innerWidth - rect.right,
      listMaxHeight
    });
  }, [open, isMobile]);

  // 点击外部 / Esc / 页面滚动 / 窗口缩放时关闭。
  // （移动端 Sheet 自带下滑 / 点遮罩 / Esc 关闭，无需外部监听，否则 mousedown
  // 会在 click 前提前收起 Sheet，导致点选失效；Portal 弹层点击需计入内部）
  useEffect(() => {
    if (!open || isMobile) return;
    const isInsidePopup = (target: Node) =>
      containerRef.current?.contains(target) ||
      !!popupRef.current?.contains(target);
    const handleMouseDown = (event: MouseEvent) => {
      if (!isInsidePopup(event.target as Node)) setOpen(false);
    };
    const handleScroll = (event: Event) => {
      // 弹层列表自身的滚动不关闭；页面滚动时 fixed 弹层不再跟随触发按钮，直接关闭
      if (!isInsidePopup(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const handleResize = () => setOpen(false);
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('scroll', handleScroll, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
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

      {/* 下拉面板：移动端为底部 Sheet，桌面端为 Portal + fixed 弹层（不参与滚动溢出/裁剪） */}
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
        open &&
        popupStyle &&
        createPortal(
          <Glass
            ref={popupRef}
            className="glass-dropdown fixed z-[1200]"
            style={{
              bottom: popupStyle.bottom,
              right: popupStyle.right,
              // 窄屏时随视口收缩（min() 始终取 300px，行为不变）
              width: 'min(300px, calc(100vw - 24px))',
              borderRadius: 20
            }}
            role="listbox"
            aria-label="模型列表"
          >
            <div
              className="glass-dropdown__list"
              style={{ maxHeight: popupStyle.listMaxHeight }}
            >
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
          </Glass>,
          document.body
        )
      )}
    </div>
  );
}

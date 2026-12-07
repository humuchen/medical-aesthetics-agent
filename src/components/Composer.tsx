import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback
} from 'react';
import { createPortal } from 'react-dom';
import { Button, Glass } from 'glisse';
import {
  Plus,
  Mic,
  ArrowUp,
  Square,
  ShieldCheck,
  ChevronUp,
  ChevronRight,
  Check,
  Paperclip,
  Scissors,
  SquareSlash,
  Smile,
  Wrench,
  Link,
  X
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { toast } from './ui/Toast';
import { Textarea } from './ui/Textarea';
import { ModelPicker } from './ModelPicker';
import { ContextUsageControl } from './ContextUsagePanel';
import { Model, PermissionMode } from '../types';
import { PERMISSION_MODE_CONFIG } from '../constants/permission';

/**
 * 上下文用量入口开关：当前面板为原型演示数据（DEMO_USAGE_CATEGORIES），
 * 暂无真实用量统计 API 可接入，先隐藏入口；API 就绪后置回 true
 */
const SHOW_CONTEXT_USAGE = false;

interface ComposerProps {
  inputValue: string;

  onInputChange: (value: string) => void;

  onSend: (message: string) => void;

  onStop: () => void;

  isLoading: boolean;

  models: Model[];

  selectedModel: string;

  onModelChange: (modelId: string) => void;

  permissionMode: PermissionMode;

  onPermissionModeChange: (mode: PermissionMode) => void;

  /** 打开「添加模型」弹框 */
  onOpenAddModel: () => void;

  /** 输入区任一弹层（+菜单 / 权限面板 / 模型下拉）展开状态变化回调 */
  onPopupOpenChange?: (open: boolean) => void;

  placeholder?: string;

  /** 欢迎页样式（悬浮卡片） */
  variant?: 'hero' | 'docked';

  autoFocus?: boolean;
}

const PERMISSION_MODE_ICONS: Record<PermissionMode, string> = {
  default: '🛡',
  acceptEdits: '✏️',
  plan: '📋',
  bypassPermissions: '⚡'
};

/** 「+」菜单二级子菜单项（假数据，仅 UI 演示） */
interface PlusSubItem {
  key: string;
  label: string;
  destructive?: boolean;
}

/** 「+」弹出菜单配置（分组之间有分隔线；带 submenu 的项悬停展开二级菜单） */
interface PlusMenuItem {
  key: string;
  label: string;
  icon: LucideIcon;
  submenu?: PlusSubItem[];
}

const PLUS_MENU_GROUPS: PlusMenuItem[][] = [
  [
    {
      key: 'addFile',
      label: '添加文件',
      icon: Paperclip,
      submenu: [
        { key: 'file', label: '本地文件' },
        { key: 'image', label: '图片 / 截图' },
        { key: 'web', label: '网页链接' },
        { key: 'clear', label: '清空已选文件', destructive: true }
      ]
    },
    { key: 'screenshot', label: '截图提问', icon: Scissors }
  ],
  [
    {
      key: 'mode',
      label: '模式',
      icon: SquareSlash,
      submenu: [
        { key: 'chat', label: '对话模式' },
        { key: 'agent', label: 'Agent 模式' },
        { key: 'plan', label: 'Plan 模式' }
      ]
    },
    {
      key: 'expert',
      label: '专家',
      icon: Smile,
      submenu: [
        { key: 'ops', label: '医美运营专家' },
        { key: 'data', label: '数据分析专家' },
        { key: 'growth', label: '营销增长专家' }
      ]
    },
    {
      key: 'skill',
      label: '技能',
      icon: Wrench,
      submenu: [
        { key: 'query', label: '数据查询' },
        { key: 'report', label: '报表生成' },
        { key: 'competitor', label: '竞品分析' },
        { key: 'persona', label: '客群画像' }
      ]
    },
    {
      key: 'connector',
      label: '连接器',
      icon: Link,
      submenu: [
        { key: 'db', label: '本地数据库' },
        { key: 'feishu', label: '飞书文档' },
        { key: 'wecom', label: '企业微信' },
        { key: 'excel', label: 'Excel 导入' }
      ]
    }
  ]
];

/** 二级子菜单宽度与水平间隙（fixed 定位计算用） */
const SUBMENU_WIDTH = 168;
const SUBMENU_GAP = 6;

/**
 * 对话输入组件（原型 · 输入卡片）
 * 控件均使用 glisse Button：
 * - 左下「+」按钮：菜单入口预留位
 * - 右下：语音（占位）/ 模型选择/ 发送
 * - 卡片下方：权限模式选择
 */
export function Composer({
  inputValue,
  onInputChange,
  onSend,
  onStop,
  isLoading,
  models,
  selectedModel,
  onModelChange,
  permissionMode,
  onPermissionModeChange,
  onOpenAddModel,
  onPopupOpenChange,
  placeholder = '输入消息...',
  variant = 'docked',
  autoFocus
}: ComposerProps) {
  // 权限模式下拉展开状态
  const [permOpen, setPermOpen] = useState(false);
  const permRef = useRef<HTMLDivElement>(null);

  // 「+」功能菜单展开状态
  const [plusOpen, setPlusOpen] = useState(false);
  const plusRef = useRef<HTMLDivElement>(null);

  // 模型选择下拉展开状态（用于聚合上报）
  const [pickerOpen, setPickerOpen] = useState(false);

  // 任一弹层展开时通知外部，避免悬浮按钮等元素被弹层遮挡/重叠
  useEffect(() => {
    onPopupOpenChange?.(plusOpen || permOpen || pickerOpen);
  }, [plusOpen, permOpen, pickerOpen, onPopupOpenChange]);

  // 「+」菜单当前悬停展开的二级子菜单（记录触发行位置用于视口内定位）
  const [activeSub, setActiveSub] = useState<{
    key: string;
    label: string;
    rect: DOMRect;
    submenu: PlusSubItem[];
  } | null>(null);
  const [subTop, setSubTop] = useState(0);
  const subPanelRef = useRef<HTMLDivElement>(null);
  const subCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelSubClose = useCallback(() => {
    if (subCloseTimer.current) {
      clearTimeout(subCloseTimer.current);
      subCloseTimer.current = null;
    }
  }, []);

  // 离开父项后延迟收起，给斜向移入子菜单留出时间
  const scheduleSubClose = useCallback(() => {
    cancelSubClose();
    subCloseTimer.current = setTimeout(() => setActiveSub(null), 150);
  }, [cancelSubClose]);

  // 子菜单挂载后按真实高度夹紧垂直位置，避免溢出视口
  useLayoutEffect(() => {
    if (!activeSub) return;
    const height = subPanelRef.current?.offsetHeight ?? 176;
    const preferred = activeSub.rect.top - 12;
    const max = window.innerHeight - height - 8;
    setSubTop(Math.max(8, Math.min(preferred, max)));
  }, [activeSub]);

  // 菜单整体关闭时收起子菜单
  useEffect(() => {
    if (!plusOpen) setActiveSub(null);
  }, [plusOpen]);

  // 点击外部 / Esc 关闭弹出面板
  useEffect(() => {
    if (!permOpen && !plusOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (permOpen && permRef.current && !permRef.current.contains(target)) {
        setPermOpen(false);
      }
      if (plusOpen && plusRef.current && !plusRef.current.contains(target)) {
        setPlusOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPermOpen(false);
        setPlusOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [permOpen, plusOpen]);

  const submit = useCallback(() => {
    const content = inputValue.trim();
    if (content && selectedModel) onSend(content);
  }, [inputValue, selectedModel, onSend]);

  const currentModeConfig = PERMISSION_MODE_CONFIG[permissionMode];

  // 二级子菜单水平定位：优先右侧，放不下翻到左侧，再兜底夹紧视口内
  let submenuLeft = 0;
  let submenuFlip = false;
  if (activeSub) {
    const { rect } = activeSub;
    const margin = 8;
    if (
      rect.right + SUBMENU_GAP + SUBMENU_WIDTH <=
      window.innerWidth - margin
    ) {
      submenuFlip = false;
      submenuLeft = rect.right - 4;
    } else if (rect.left - SUBMENU_GAP - SUBMENU_WIDTH >= margin) {
      submenuFlip = true;
      submenuLeft = rect.left - SUBMENU_GAP - SUBMENU_WIDTH;
    } else {
      submenuFlip = false;
      submenuLeft = Math.min(
        rect.right - 4,
        window.innerWidth - SUBMENU_WIDTH - 12
      );
    }
  }

  return (
    <div>
      {/* 输入卡片 */}
      <div
        className={`composer-card ${
          variant === 'hero' ? 'composer-card--hero' : ''
        }`}
      >
        <Textarea
          className="chat-composer__input"
          value={inputValue}
          onChange={onInputChange}
          placeholder={placeholder}
          disabled={!selectedModel}
          autosize={{ minRows: 2, maxRows: 8 }}
          aria-label="消息输入框"
          autoFocus={autoFocus}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />

        <div className="flex items-center justify-between gap-2 mt-2">
          {/* 左侧：+ 菜单入口 / 权限模式 */}
          <div className="flex items-center gap-1.5">
            {/* 「+」功能菜单 */}
            <div className="relative" ref={plusRef}>
              <Button
                variant="glass"
                className="glisse-text-button"
                icon={plusOpen ? <X size={16} /> : <Plus size={16} />}
                aria-label={plusOpen ? '关闭功能菜单' : '打开功能菜单'}
                aria-haspopup="menu"
                aria-expanded={plusOpen}
                onClick={() => setPlusOpen(!plusOpen)}
              />

              {/* 「+」弹出菜单（glisse 毛玻璃卡片，二级子菜单悬停展开） */}
              {plusOpen && (
                <Glass
                  className="glass-dropdown absolute z-[1200]"
                  style={{
                    bottom: 'calc(100% + 6px)',
                    left: 0,
                    width: 216,
                    borderRadius: 20
                  }}
                  role="menu"
                  aria-label="更多功能菜单"
                >
                  <div className="glass-dropdown__list py-1">
                    {PLUS_MENU_GROUPS.map((group, groupIndex) => (
                      <div key={groupIndex}>
                        {groupIndex > 0 && (
                          <div className="glass-dropdown__divider" />
                        )}
                        {group.map((item) => {
                          const Icon = item.icon;
                          const isActive = activeSub?.key === item.key;
                          return (
                            <div
                              key={item.key}
                              onMouseEnter={(event) => {
                                cancelSubClose();
                                if (item.submenu) {
                                  setActiveSub({
                                    key: item.key,
                                    label: item.label,
                                    rect: event.currentTarget.getBoundingClientRect(),
                                    submenu: item.submenu
                                  });
                                } else {
                                  setActiveSub(null);
                                }
                              }}
                              onMouseLeave={
                                item.submenu ? scheduleSubClose : undefined
                              }
                            >
                              <button
                                type="button"
                                role={item.submenu ? undefined : 'menuitem'}
                                aria-haspopup={
                                  item.submenu ? 'menu' : undefined
                                }
                                aria-expanded={
                                  item.submenu ? isActive : undefined
                                }
                                className="glass-dropdown__item"
                                data-active={isActive || undefined}
                                title={item.label}
                                onClick={(event) => {
                                  if (item.submenu) {
                                    // 触屏兜底：点击切换子菜单
                                    const rect =
                                      event.currentTarget.getBoundingClientRect();
                                    const submenu = item.submenu;
                                    setActiveSub((prev) =>
                                      prev?.key === item.key
                                        ? null
                                        : {
                                            key: item.key,
                                            label: item.label,
                                            rect,
                                            submenu
                                          }
                                    );
                                  } else {
                                    setPlusOpen(false);
                                    toast.success(
                                      `${item.label}：原型演示占位，后续接入`
                                    );
                                  }
                                }}
                              >
                                <Icon
                                  size={16}
                                  className="flex-shrink-0"
                                  style={{ color: 'var(--app-text-muted)' }}
                                />
                                <span className="flex-1 whitespace-nowrap">
                                  {item.label}
                                </span>
                                {item.submenu && (
                                  <ChevronRight
                                    size={14}
                                    className="flex-shrink-0"
                                    style={{
                                      color: 'var(--app-text-placeholder)'
                                    }}
                                  />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </Glass>
              )}

              {/* 二级子菜单：Portal + fixed 定位，不参与滚动溢出/裁剪，悬停展开 */}
              {plusOpen &&
                activeSub &&
                createPortal(
                  <div
                    className="fixed z-[3000]"
                    style={{
                      left: submenuLeft,
                      top: subTop,
                      paddingTop: 12,
                      paddingBottom: 12,
                      paddingLeft: submenuFlip ? 0 : 10,
                      paddingRight: submenuFlip ? 10 : 0
                    }}
                    onMouseEnter={cancelSubClose}
                    onMouseLeave={() => setActiveSub(null)}
                  >
                    <Glass
                      ref={subPanelRef}
                      className="glass-dropdown glass-dropdown--submenu"
                    >
                      <div
                        className="glass-dropdown__list py-1"
                        role="menu"
                        aria-label={`${activeSub.label}子菜单`}
                      >
                        {activeSub.submenu.map((sub) => (
                          <button
                            key={sub.key}
                            type="button"
                            role="menuitem"
                            className={`glass-dropdown__item${
                              sub.destructive
                                ? ' glass-dropdown__item--destructive'
                                : ''
                            }`}
                            title={sub.label}
                            onClick={() => {
                              setPlusOpen(false);
                              setActiveSub(null);
                              toast.success(
                                `${activeSub.label} · ${sub.label}：原型演示占位，后续接入`
                              );
                            }}
                          >
                            <span className="whitespace-nowrap">
                              {sub.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </Glass>
                  </div>,
                  document.body
                )}
            </div>

            {/* 权限模式 */}
            <div className="relative" ref={permRef}>
              <Button
                variant="glass"
                className="glisse-text-button flex-shrink-0"
                size="sm"
                icon={
                  <ShieldCheck
                    size={13}
                    style={{ color: currentModeConfig.color }}
                  />
                }
                onClick={() => setPermOpen(!permOpen)}
                aria-label="权限模式"
                style={{ gap: 5 }}
              >
                <span className="perm-mode-label">{currentModeConfig.label}</span>
                <ChevronUp
                  size={12}
                  className="transition-transform duration-150"
                  style={{
                    color: 'var(--app-text-placeholder)',
                    transform: permOpen ? 'rotate(180deg)' : 'rotate(0deg)'
                  }}
                />
              </Button>

              {/* 权限模式面板（glisse Combobox） */}
              {permOpen && (
                <Glass
                  className="glass-dropdown absolute z-[1200]"
                  style={{
                    bottom: 'calc(100% + 6px)',
                    left: 0,
                    width: 288,
                    borderRadius: 20
                  }}
                  role="listbox"
                  aria-label="权限模式列表"
                >
                  <div className="glass-dropdown__list py-1">
                    {(
                      Object.keys(PERMISSION_MODE_CONFIG) as PermissionMode[]
                    ).map((mode) => {
                      const config = PERMISSION_MODE_CONFIG[mode];
                      const isActive = mode === permissionMode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          className="glass-dropdown__item"
                          role="option"
                          aria-selected={isActive}
                          data-selected={isActive || undefined}
                          title={config.description}
                          onClick={() => {
                            onPermissionModeChange(mode);
                            setPermOpen(false);
                          }}
                        >
                          <span className="flex-shrink-0">
                            {PERMISSION_MODE_ICONS[mode]}
                          </span>
                          <span className="whitespace-nowrap">
                            {config.label}
                          </span>
                          <span className="flex-1" />
                          <span
                            className="text-[11px] whitespace-nowrap"
                            style={{
                              color: isActive
                                ? 'var(--app-accent)'
                                : 'var(--app-text-placeholder)'
                            }}
                          >
                            {config.description}
                          </span>
                          {isActive && (
                            <Check size={13} className="flex-shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </Glass>
              )}
            </div>
          </div>

          {/* 右侧：语音 / 模型选择 / 发送 */}
          <div className="flex items-center gap-1.5 min-w-0">
            <ModelPicker
              models={models}
              selectedModel={selectedModel}
              onModelChange={onModelChange}
              onOpenAddModel={onOpenAddModel}
              onOpenChange={setPickerOpen}
              disabled={models.length === 0}
            />

            {/* 上下文用量（原型 · 图9）：暂无真实用量 API，入口先隐藏（见 SHOW_CONTEXT_USAGE） */}
            {SHOW_CONTEXT_USAGE && <ContextUsageControl />}

            <Button
              variant="glass"
              className="glisse-text-button"
              icon={<Mic size={16} />}
              aria-label="语音输入"
              onClick={() => toast.success('语音输入：原型演示占位，暂未开放')}
            />

            {isLoading ? (
              <Button
                variant="glass"
                destructive
                icon={<Square size={13} fill="currentColor" />}
                aria-label="停止生成"
                onClick={onStop}
              />
            ) : (
              <Button
                variant="filled"
                icon={<ArrowUp size={16} strokeWidth={2.5} />}
                aria-label="发送消息"
                disabled={!selectedModel || !inputValue.trim()}
                onClick={submit}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

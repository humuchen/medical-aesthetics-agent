import { useState, useRef, useEffect, useCallback } from 'react';
import type { CSSProperties } from 'react';
import { Button, Glass } from 'glisse';
import {
  Plus,
  Mic,
  ArrowUp,
  Square,
  ShieldCheck,
  ChevronUp,
  Check
} from 'lucide-react';
import { toast } from './ui/Toast';
import { Textarea } from './ui/Textarea';
import { ModelPicker } from './ModelPicker';
import { Model, PermissionMode } from '../types';
import { PERMISSION_MODE_CONFIG } from '../constants/permission';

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

/** 权限选项行通用布局（单行：图标 + 名称 + 简述 + 选中勾选） */
const PERM_ROW_STYLE: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  gap: 8
};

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
  placeholder = '输入消息...',
  variant = 'docked',
  autoFocus
}: ComposerProps) {
  // 权限模式下拉展开状态
  const [permOpen, setPermOpen] = useState(false);
  const permRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭权限下拉
  useEffect(() => {
    if (!permOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (permRef.current && !permRef.current.contains(event.target as Node)) {
        setPermOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [permOpen]);

  const submit = useCallback(() => {
    const content = inputValue.trim();
    if (content && selectedModel) onSend(content);
  }, [inputValue, selectedModel, onSend]);

  const currentModeConfig = PERMISSION_MODE_CONFIG[permissionMode];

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
            <Button
              variant="glass"
              className="glisse-text-button"
              icon={<Plus size={16} />}
              aria-label="更多功能菜单（预留）"
              onClick={() =>
                toast.success(
                  '该入口为菜单预留位，后续设计：添加文件/截图提问/模式/专家/技能/连接器'
                )
              }
            />

            {/* 权限模式 */}
            <div className="relative" ref={permRef}>
              <Button
                variant="glass"
                className="glisse-text-button"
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
                <span>{currentModeConfig.label}</span>
                <ChevronUp
                  size={12}
                  className="transition-transform duration-150"
                  style={{
                    color: 'var(--app-text-placeholder)',
                    transform: permOpen ? 'rotate(180deg)' : 'rotate(0deg)'
                  }}
                />
              </Button>

              {/* 权限模式面板 */}
              {permOpen && (
                <Glass
                  className="pop-solid absolute z-[1200] overflow-hidden"
                  style={{
                    bottom: 'calc(100% + 6px)',
                    left: 0,
                    width: 288,
                    borderRadius: 14
                  }}
                  role="listbox"
                  aria-label="权限模式列表"
                >
                  <div className="p-2 space-y-1">
                    {(
                      Object.keys(PERMISSION_MODE_CONFIG) as PermissionMode[]
                    ).map((mode) => {
                      const config = PERMISSION_MODE_CONFIG[mode];
                      const isActive = mode === permissionMode;
                      return (
                        <Button
                          key={mode}
                          variant="glass"
                          className="glisse-text-button"
                          size="md"
                          role="option"
                          aria-selected={isActive}
                          tint={isActive ? 'var(--app-accent)' : undefined}
                          style={PERM_ROW_STYLE}
                          title={config.description}
                          onClick={() => {
                            onPermissionModeChange(mode);
                            setPermOpen(false);
                          }}
                        >
                          <span className="flex-shrink-0">
                            {PERMISSION_MODE_ICONS[mode]}
                          </span>
                          <span className="text-[13px] whitespace-nowrap">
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
                        </Button>
                      );
                    })}
                  </div>
                </Glass>
              )}
            </div>
          </div>

          {/* 右侧：语音 / 模型选择 / 发送 */}
          <div className="flex items-center gap-1.5">
            <ModelPicker
              models={models}
              selectedModel={selectedModel}
              onModelChange={onModelChange}
              onOpenAddModel={onOpenAddModel}
              disabled={models.length === 0}
            />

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

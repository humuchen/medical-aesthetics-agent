import { useCallback, useMemo, ReactNode } from 'react';
import { Button, Combobox } from 'glisse';
import { Send, Square } from 'lucide-react';
import { EditIcon, LockOffIcon, LockOnIcon, TaskIcon } from '../utils/icons';
import { Tooltip } from './ui/Tooltip';
import { Textarea } from './ui/Textarea';
import { Select } from './ui/Select';
import { Model, PermissionMode } from '../types';
import { PERMISSION_MODE_CONFIG } from '../constants/permission';

interface ChatInputProps {
  inputValue: string;
  selectedModel: string;
  models: Model[];
  isLoading: boolean;
  permissionMode: PermissionMode;
  onSend: (message: string) => void;
  onStop: () => void;
  onChange: (value: string) => void;
  onModelChange: (modelId: string) => void;
  onPermissionModeChange: (mode: PermissionMode) => void;
}

const PERMISSION_MODE_ICONS: Record<PermissionMode, ReactNode> = {
  default: <LockOnIcon size={14} />,
  acceptEdits: <EditIcon size={14} />,
  plan: <TaskIcon size={14} />,
  bypassPermissions: <LockOffIcon size={14} />,
};

export function ChatInput({
  inputValue,
  selectedModel,
  models,
  isLoading,
  permissionMode,
  onSend,
  onStop,
  onChange,
  onModelChange,
  onPermissionModeChange,
}: ChatInputProps) {
  const modelItems = useMemo(
    () =>
      models.map((model) => ({
        value: model.modelId,
        label: model.isCustom ? `${model.name} ★` : model.name,
      })),
    [models],
  );

  const permissionItems = useMemo(
    () =>
      (Object.keys(PERMISSION_MODE_CONFIG) as PermissionMode[]).map((mode) => ({
        value: mode,
        label: PERMISSION_MODE_CONFIG[mode].shortLabel,
      })),
    [],
  );

  const submit = useCallback(() => {
    const content = inputValue.trim();
    if (content && selectedModel) onSend(content);
  }, [inputValue, selectedModel, onSend]);

  const currentModeConfig = PERMISSION_MODE_CONFIG[permissionMode];

  return (
    <div className="px-4 pb-6 pt-4" style={{ backgroundColor: 'var(--app-bg)' }}>
      <div className="max-w-3xl mx-auto">
        <div className="chat-composer">
          <Textarea
            className="chat-composer__input"
            value={inputValue}
            onChange={onChange}
            placeholder="输入消息..."
            disabled={!selectedModel}
            autosize={{ minRows: 1, maxRows: 6 }}
            aria-label="消息输入框"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />

          <div className="chat-composer__footer">
            <div className="chat-composer__tools">
              <Combobox
                items={modelItems}
                value={selectedModel || null}
                placeholder="选择模型"
                size="sm"
                style={{ width: 160 }}
                empty="无匹配模型"
                disabled={models.length === 0}
                readOnly
                aria-label="选择模型"
                onValueChange={(value) => {
                  if (value) onModelChange(value);
                }}
              />

              <div className="chat-composer__divider" />

              <Tooltip content={currentModeConfig.description}>
                <span className="flex items-center gap-1">
                  <span
                    className="flex items-center"
                    style={{ color: currentModeConfig.color }}
                    aria-hidden="true"
                  >
                    {PERMISSION_MODE_ICONS[permissionMode]}
                  </span>
                  <Select
                    items={permissionItems}
                    value={permissionMode}
                    size="sm"
                    style={{ width: 108 }}
                    aria-label="权限模式"
                    onValueChange={(value) => onPermissionModeChange(value as PermissionMode)}
                  />
                </span>
              </Tooltip>
            </div>

            <div className="chat-composer__actions">
              <span className="hidden sm:inline text-[11px]" style={{ color: 'var(--app-text-placeholder)' }}>
                Enter 发送 · Shift+Enter 换行
              </span>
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
                  icon={<Send size={15} />}
                  aria-label="发送消息"
                  disabled={!selectedModel || !inputValue.trim()}
                  onClick={submit}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

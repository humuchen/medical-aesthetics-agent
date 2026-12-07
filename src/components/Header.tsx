import type { MouseEvent } from 'react';
import { Button, Glass } from 'glisse';
import { Bot } from 'lucide-react';
import { MoonIcon, SunnyIcon } from '../utils/icons';
import { Tooltip } from './ui/Tooltip';
import { Tag } from './ui/Tag';
import { APP_CONFIG } from '../config';
import { Model, Session, Agent, Theme } from '../types';
import { ICON_MAP } from '../utils/iconMap';
import { useIsMobile } from '../hooks/useIsMobile';

interface HeaderProps {
  theme: Theme;
  currentSession: Session | undefined;
  currentAgent: Agent | undefined;
  models: Model[];
  onToggleTheme: (event?: MouseEvent<HTMLElement>) => void;
}

/**
 * 顶部栏
 * 会话标题 / 模型标签 + 主题切换
 * （侧边栏开关移至侧边栏头部的 SidebarTrigger；收缩后触发按钮
 *   停靠在本栏左上角，左侧内边距随 --lg-sidebar-trigger-room 让位）
 * （模型刷新入口移至「设置 → 模型」）
 */
export function Header({
  theme,
  currentSession,
  currentAgent,
  models,
  onToggleTheme
}: HeaderProps) {
  const formatModelName = (modelId: string) => {
    const model = models.find((item) => item.modelId === modelId);
    const name = model?.name || modelId;
    return (
      name
        .replace(/^⭐\s*/, '')
        .replace(/^(Claude|GPT|Gemini|Kimi|DeepSeek|Qwen|GLM)\s*/i, '')
        .replace(/-/g, ' ')
        .trim() || name
    );
  };

  // 移动端顶栏精简：隐藏 Agent 徽标与主题切换（主题可在 设置 → 个性化 中切换）
  const isMobile = useIsMobile();

  return (
    <Glass
      className="app-header h-14 flex justify-between items-center pr-4 flex-shrink-0"
      style={{
        borderRadius: 0,
        paddingLeft: 'calc(1rem + var(--lg-sidebar-trigger-room, 0px))'
      }}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {!isMobile && !currentSession && currentAgent && (
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center"
            style={{
              backgroundColor: currentAgent.color || 'var(--app-accent)'
            }}
          >
            {(() => {
              const Icon = ICON_MAP[currentAgent.icon || 'Bot'] || Bot;
              return <Icon size={14} color="white" />;
            })()}
          </div>
        )}
        <h1
          className="text-base font-semibold truncate min-w-0"
          style={{ color: 'var(--app-text)' }}
        >
          {currentSession?.title || APP_CONFIG.name}
        </h1>
        {currentSession && (
          <Tag size="small" variant="outline">
            {formatModelName(currentSession.model)}
          </Tag>
        )}
      </div>
      {!isMobile && (
        <div className="flex items-center gap-2 flex-shrink-0">
          <Tooltip
            content={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
            placement="bottom"
          >
            <Button
              variant="glass"
              icon={
                theme === 'light' ? (
                  <MoonIcon size={16} />
                ) : (
                  <SunnyIcon size={16} />
                )
              }
              aria-label={
                theme === 'light' ? '切换到深色模式' : '切换到浅色模式'
              }
              onClick={onToggleTheme}
            />
          </Tooltip>
        </div>
      )}
    </Glass>
  );
}

import type { MouseEvent } from 'react';
import { Button, Glass } from 'glisse';
import { Bot } from 'lucide-react';
import {
  MenuFoldIcon,
  MenuUnfoldIcon,
  MoonIcon,
  RefreshIcon,
  SunnyIcon,
} from '../utils/icons';
import { Tooltip } from './ui/Tooltip';
import { Tag } from './ui/Tag';
import { APP_CONFIG } from '../config';
import { Model, Session, Agent, Theme } from '../types';
import { ICON_MAP } from '../utils/iconMap';

interface HeaderProps {
  isSettingsPage: boolean;
  sidebarOpen: boolean;
  theme: Theme;
  currentSession: Session | undefined;
  currentAgent: Agent | undefined;
  models: Model[];
  onToggleSidebar: () => void;
  onToggleTheme: (event?: MouseEvent<HTMLElement>) => void;
  onRefreshModels: () => void;
}

export function Header({
  isSettingsPage,
  sidebarOpen,
  theme,
  currentSession,
  currentAgent,
  models,
  onToggleSidebar,
  onToggleTheme,
  onRefreshModels,
}: HeaderProps) {
  const formatModelName = (modelId: string) => {
    const model = models.find((item) => item.modelId === modelId);
    const name = model?.name || modelId;
    return name
      .replace(/^(Claude|GPT|Gemini|Kimi|DeepSeek|Qwen|GLM)\s*/i, '')
      .replace(/-/g, ' ')
      .trim() || name;
  };

  return (
    <Glass
      className="h-14 flex justify-between items-center px-4 flex-shrink-0"
      style={{ borderRadius: 0 }}
    >
      <div className="flex items-center gap-3">
        <Button
          variant="glass"
          className="glisse-text-button"
          icon={sidebarOpen ? <MenuFoldIcon size={16} /> : <MenuUnfoldIcon size={16} />}
          aria-label={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
          onClick={onToggleSidebar}
        />
        {!isSettingsPage && currentAgent && (
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center"
            style={{ backgroundColor: currentAgent.color || 'var(--app-accent)' }}
          >
            {(() => {
              const Icon = ICON_MAP[currentAgent.icon || 'Bot'] || Bot;
              return <Icon size={14} color="white" />;
            })()}
          </div>
        )}
        <h1 className="text-base font-semibold" style={{ color: 'var(--app-text)' }}>
          {isSettingsPage ? '设置' : currentSession?.title || APP_CONFIG.name}
        </h1>
        {!isSettingsPage && currentSession && (
          <Tag size="small" variant="outline">
            {formatModelName(currentSession.model)}
          </Tag>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Tooltip content={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'} placement="bottom">
          <Button
            variant="glass"
            icon={theme === 'light' ? <MoonIcon size={16} /> : <SunnyIcon size={16} />}
            aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
            onClick={onToggleTheme}
          />
        </Tooltip>
        {!isSettingsPage && (
          <Tooltip content="刷新模型列表" placement="bottom">
            <Button
              variant="glass"
              icon={<RefreshIcon size={16} />}
              aria-label="刷新模型列表"
              onClick={onRefreshModels}
            />
          </Tooltip>
        )}
      </div>
    </Glass>
  );
}

import { Button, Glass } from 'glisse';
import { Bot } from 'lucide-react';
import { AddIcon, DeleteIcon, SettingIcon } from '../utils/icons';
import { Tooltip } from './ui/Tooltip';
import { APP_CONFIG } from '../config';
import { Session, Agent } from '../types';
import { ICON_MAP } from '../utils/iconMap';

interface SidebarProps {
  sessions: Session[];
  currentSessionId: string | null;
  isSettingsPage: boolean;
  sidebarOpen: boolean;
  agents: Agent[];
  getAgent: (id: string) => Agent | undefined;
  onNewChat: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  sessions,
  currentSessionId,
  isSettingsPage,
  sidebarOpen,
  agents,
  getAgent,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onOpenSettings,
}: SidebarProps) {
  return (
    <Glass
      role="complementary"
      aria-label="会话列表"
      className="app-sidebar flex h-full flex-col flex-shrink-0 transition-all duration-300 overflow-hidden"
      style={{ width: sidebarOpen ? 260 : 0, borderRadius: 0 }}
    >
      <div className="h-14 px-4 flex items-center flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ backgroundColor: 'var(--app-accent)' }}
          >
            <span className="text-white text-sm font-bold">{APP_CONFIG.nameInitial}</span>
          </div>
          <span className="text-lg font-semibold" style={{ color: 'var(--app-text)' }}>
            {APP_CONFIG.name}
          </span>
        </div>
      </div>

      <div className="p-3">
        <Button
          icon={<AddIcon size={16} />}
          onClick={onNewChat}
          variant="glass"
          style={{ width: '100%' }}
        >
          新对话
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {sessions.map((session) => {
          const sessionAgent = session.agentId ? getAgent(session.agentId) : getAgent('default');
          const AgentIcon = ICON_MAP[sessionAgent?.icon || 'Bot'] || Bot;
          const isActive = session.id === currentSessionId && !isSettingsPage;
          return (
            <div
              key={session.id}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg cursor-pointer transition-colors duration-200 group"
              style={{
                backgroundColor: isActive ? 'var(--app-accent-soft)' : 'transparent',
                color: isActive ? 'var(--app-accent)' : 'var(--app-text-muted)',
              }}
              onClick={() => onSelectSession(session.id)}
              onMouseEnter={(event) => {
                if (!isActive) event.currentTarget.style.backgroundColor = 'var(--app-component-hover)';
              }}
              onMouseLeave={(event) => {
                if (!isActive) event.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <div
                className="flex-shrink-0 w-5 h-5 rounded flex items-center justify-center"
                style={{ backgroundColor: sessionAgent?.color || 'var(--app-accent)' }}
              >
                <AgentIcon size={12} color="white" />
              </div>
              <span className="flex-1 truncate text-sm">{session.title}</span>
              <Tooltip content="删除会话">
                <Button
                  className="opacity-0 group-hover:opacity-100 transition-opacity"
                  variant="glass"
                  size="sm"
                  icon={<DeleteIcon size={14} />}
                  aria-label="删除会话"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDeleteSession(session.id);
                  }}
                />
              </Tooltip>
            </div>
          );
        })}
      </div>

      <div className="p-3 border-t flex-shrink-0" style={{ borderColor: 'var(--app-border)' }}>
        <Button
          icon={<SettingIcon size={16} />}
          onClick={onOpenSettings}
          variant={isSettingsPage ? 'filled' : 'glass'}
          className={isSettingsPage ? '' : 'glisse-text-button'}
          style={{ width: '100%' }}
        >
          设置
        </Button>
      </div>
    </Glass>
  );
}

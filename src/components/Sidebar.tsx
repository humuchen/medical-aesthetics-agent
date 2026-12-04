import { useState, useRef, useEffect } from 'react';
import { Button, Glass } from 'glisse';
import { Plus, ChevronDown, Trash2, ChevronUp } from 'lucide-react';
import { Tooltip } from './ui/Tooltip';
import { Popconfirm } from './ui/Popconfirm';
import { APP_CONFIG } from '../config';
import { useSettings } from '../contexts/SettingsContext';
import { Session } from '../types';
import { UserPanel } from './UserPanel';

interface SidebarProps {
  sessions: Session[];
  currentSessionId: string | null;
  sidebarOpen: boolean;
  onNewChat: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenSettings: () => void;
}

/** 「最近」折叠头 / 底部用户行通用布局（内容靠左） */
const LEFT_ROW_STYLE: React.CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  gap: 6
};

/**
 * 侧边栏
 * 三段式结构（控件均使用 glisse Button / Glass）：
 * - 上部：应用名 + 新建任务
 * - 中部：最近（可展开收起）
 * - 底部：头像 + 用户名（点击弹出用户面板）
 */
export function Sidebar({
  sessions,
  currentSessionId,
  sidebarOpen,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onOpenSettings
}: SidebarProps) {
  // 登录身份（由服务端解析，配置中心提供）
  const { identity } = useSettings();
  // 「最近」分组展开状态
  const [recentExpanded, setRecentExpanded] = useState(true);
  // 用户面板展开状态
  const [userPanelOpen, setUserPanelOpen] = useState(false);
  const userAreaRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭用户面板
  useEffect(() => {
    if (!userPanelOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        userAreaRef.current &&
        !userAreaRef.current.contains(event.target as Node)
      ) {
        setUserPanelOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserPanelOpen(false);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userPanelOpen]);

  return (
    <Glass
      role="complementary"
      aria-label="会话列表"
      className="app-sidebar flex h-full flex-col flex-shrink-0 transition-all duration-300 overflow-hidden"
      style={{ width: sidebarOpen ? 260 : 0, borderRadius: 0 }}
    >
      {/* ===== 上部：应用名 + 新建任务 ===== */}
      <div className="px-4 pt-4 pb-2 flex-shrink-0">
        <div className="flex items-center gap-2.5 mb-3">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
            style={{ backgroundColor: 'var(--app-accent)' }}
          >
            {APP_CONFIG.nameInitial}
          </div>
          <div className="min-w-0">
            <div
              className="text-sm font-semibold truncate"
              style={{ color: 'var(--app-text)' }}
            >
              {APP_CONFIG.name}
            </div>
            <div
              className="text-xs"
              style={{ color: 'var(--app-text-placeholder)' }}
            >
              V{APP_CONFIG.version}
            </div>
          </div>
        </div>

        <Button
          variant="glass"
          tint="var(--app-accent)"
          icon={<Plus size={16} />}
          style={{ width: '100%', justifyContent: 'flex-start' }}
          size="md"
          onClick={onNewChat}
        >
          新建任务
        </Button>
      </div>

      {/* ===== 中部：最近（可展开收起） ===== */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 min-h-0">
        <Button
          variant="glass"
          className="glisse-text-button mb-2"
          size="sm"
          style={LEFT_ROW_STYLE}
          onClick={() => setRecentExpanded(!recentExpanded)}
          aria-expanded={recentExpanded}
          aria-label={recentExpanded ? '收起最近任务' : '展开最近任务'}
        >
          <span
            className="text-xs font-medium"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            最近
          </span>
          {sessions.length > 0 && (
            <span
              className="px-1.5 rounded-full text-[10px]"
              style={{
                backgroundColor: 'var(--app-component)',
                color: 'var(--app-text-muted)'
              }}
            >
              {sessions.length}
            </span>
          )}
          <span className="flex-1" />
          <ChevronUp
            size={14}
            className="transition-transform duration-200"
            style={{
              color: 'var(--app-text-placeholder)',
              transform: recentExpanded ? 'rotate(180deg)' : 'rotate(0deg)'
            }}
          />
        </Button>

        {recentExpanded && (
          <div className="space-y-0.5 mt-0.5">
            {sessions.length === 0 && (
              <div
                className="px-3 py-2 text-xs"
                style={{ color: 'var(--app-text-placeholder)' }}
              >
                暂无最近任务
              </div>
            )}
            {sessions.map((session) => {
              const isActive = session.id === currentSessionId;
              return (
                <div
                  key={session.id}
                  className="flex items-center gap-2 px-3 py-0.5 rounded-lg cursor-pointer transition-colors duration-150 group"
                  style={{
                    backgroundColor: isActive
                      ? 'var(--app-accent-soft)'
                      : 'transparent',
                    color: isActive
                      ? 'var(--app-accent)'
                      : 'var(--app-text-muted)'
                  }}
                  onClick={() => onSelectSession(session.id)}
                  onMouseEnter={(event) => {
                    if (!isActive)
                      event.currentTarget.style.backgroundColor =
                        'var(--app-component-hover)';
                  }}
                  onMouseLeave={(event) => {
                    if (!isActive)
                      event.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <span className="flex-1 truncate text-sm">
                    {session.title}
                  </span>
                  <span
                    className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 flex items-center"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Tooltip content="删除">
                      <Popconfirm
                        content="确定删除这个任务吗？"
                        onConfirm={() => onDeleteSession(session.id)}
                      >
                        <Button
                          variant="glass"
                          className="glisse-text-button"
                          size="sm"
                          icon={<Trash2 size={14} />}
                          aria-label="删除会话"
                        />
                      </Popconfirm>
                    </Tooltip>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ===== 底部：头像 + 用户名 ===== */}
      <div
        className="relative p-3 border-t flex-shrink-0"
        style={{ borderColor: 'var(--app-border)' }}
        ref={userAreaRef}
      >
        {userPanelOpen && (
          <UserPanel
            onOpenSettings={onOpenSettings}
            onAction={() => setUserPanelOpen(false)}
          />
        )}

        <Button
          variant="glass"
          className="glisse-text-button"
          size="md"
          style={{ width: '100%', justifyContent: 'flex-start', gap: 12 }}
          onClick={() => setUserPanelOpen(!userPanelOpen)}
          aria-label="用户菜单"
        >
          <div
            className="w-6 h-6 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
            style={{
              background: `linear-gradient(135deg, ${identity.avatarColor}, var(--app-accent))`
            }}
          >
            {identity.avatarInitial}
          </div>
          <span
            className="flex-1 text-left text-sm font-medium truncate"
            style={{ color: 'var(--app-text)' }}
          >
            {identity.name}
          </span>
        </Button>
      </div>
    </Glass>
  );
}

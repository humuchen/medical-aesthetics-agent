import { useState, useRef, useEffect } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  Input,
  Menu,
  Sidebar as GlisseSidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarTrigger
} from 'glisse';
import {
  Plus,
  ChevronRight,
  Trash2,
  FileText,
  Pencil,
  ListChecks,
  Download
} from 'lucide-react';
import { APP_CONFIG } from '../config';
import { useSettings } from '../contexts/SettingsContext';
import { Session } from '../types';
import { UserPanel } from './UserPanel';
import { API_PATHS } from '../constants/api';
import { toast } from './ui/Toast';

interface SidebarProps {
  sessions: Session[];
  currentSessionId: string | null;
  onNewChat: () => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onDeleteSessions: (sessionIds: string[]) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onOpenSettings: () => void;
}

/** 删除确认弹窗的目标：单个会话或批量所选 */
type DeleteTarget =
  | { type: 'single'; id: string; title: string }
  | { type: 'batch'; ids: string[] }
  | null;

/**
 * 侧边栏（glisse Sidebar）
 * 收缩 / 展开交给 SidebarProvider + SidebarTrigger（Ctrl/⌘+B 亦可），
 * 面板滑出后触发按钮停靠在内容区左上角。
 * 三段式结构（控件均使用 glisse 控件）：
 * - 上部：应用名 + 收缩触发按钮 + 新建任务
 * - 中部：最近（可展开收起，行内显示相对时间，悬浮出现「…」菜单：
 *   重命名 / 批量删除 / 删除）
 * - 底部：头像 + 用户名（点击弹出用户面板）
 */
export function Sidebar({
  sessions,
  currentSessionId,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onDeleteSessions,
  onRenameSession,
  onOpenSettings
}: SidebarProps) {
  // 登录身份（由服务端解析，配置中心提供）
  const { identity } = useSettings();
  // 「最近」分组展开状态
  const [recentExpanded, setRecentExpanded] = useState(true);
  // 用户面板展开状态
  const [userPanelOpen, setUserPanelOpen] = useState(false);
  const userAreaRef = useRef<HTMLDivElement>(null);
  // 批量删除模式与所选会话集合
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // 当前悬浮的会话行（控制「…」菜单触发器的挂载：移出行即卸载并关闭菜单）
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // 行内重命名（renamingId 标记正在重命名的会话）
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  // 删除确认弹窗目标（单个 / 批量）
  const [confirmDelete, setConfirmDelete] = useState<DeleteTarget>(null);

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

  // ===== 行内重命名 =====
  const startRename = (session: Session) => {
    setRenamingId(session.id);
    setRenameValue(session.title);
  };

  const commitRename = (session: Session) => {
    if (renamingId !== session.id) return;
    setRenamingId(null);
    const title = renameValue.trim();
    if (title && title !== session.title) {
      onRenameSession(session.id, title);
    }
  };

  // ===== 导出会话为 Markdown =====
  const exportSession = async (session: Session) => {
    try {
      const res = await fetch(`${API_PATHS.sessions}/${session.id}/export`);
      if (!res.ok) throw new Error(`导出失败 (${res.status})`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${session.title}.md`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('会话已导出为 Markdown');
    } catch (error) {
      console.error('[Sidebar] 导出会话失败:', error);
      toast.error('导出失败');
    }
  };

  // ===== 批量删除模式 =====
  const enterBatchMode = (preselectId?: string) => {
    setBatchMode(true);
    setSelectedIds(preselectId ? new Set([preselectId]) : new Set());
  };

  const exitBatchMode = () => {
    setBatchMode(false);
    setSelectedIds(new Set());
    setConfirmDelete(null);
  };

  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const allSelected =
    sessions.length > 0 && sessions.every(s => selectedIds.has(s.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleAllSelected = (checked: boolean) => {
    setSelectedIds(checked ? new Set(sessions.map(s => s.id)) : new Set());
  };

  // 确认后执行删除（单个走 onDeleteSession，批量走 onDeleteSessions）
  const runConfirmedDelete = () => {
    if (!confirmDelete) return;
    if (confirmDelete.type === 'single') {
      onDeleteSession(confirmDelete.id);
    } else {
      onDeleteSessions(confirmDelete.ids);
    }
    exitBatchMode();
    setConfirmDelete(null);
  };

  return (
    <>
      <GlisseSidebar aria-label="会话列表">
        {/* ===== 上部：应用名 + 收缩触发按钮 + 新建任务 ===== */}
        <SidebarHeader>
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
              style={{ backgroundColor: 'var(--app-accent)' }}
            >
              {APP_CONFIG.nameInitial}
            </div>
            <div className="min-w-0 flex-1">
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
            <SidebarTrigger aria-label="切换侧边栏" />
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
        </SidebarHeader>

        {/* ===== 中部：最近（可展开收起） ===== */}
        <SidebarContent>
          {/* 「最近」分组头：纯文字 + 右侧箭头，折叠时指向右、展开时向下 */}
          <div
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer transition-colors duration-150 mb-1 select-none"
            style={{ color: 'var(--app-text-placeholder)' }}
            role="button"
            tabIndex={0}
            onClick={() => setRecentExpanded(!recentExpanded)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setRecentExpanded(!recentExpanded);
              }
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.backgroundColor =
                'var(--app-component-hover)';
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.backgroundColor = 'transparent';
            }}
            aria-expanded={recentExpanded}
            aria-label={recentExpanded ? '收起最近任务' : '展开最近任务'}
          >
            <span className="text-xs font-semibold tracking-wide">最近</span>
            <span className="flex-1" />
            <ChevronRight
              size={14}
              className="transition-transform duration-200"
              style={{
                transform: recentExpanded ? 'rotate(90deg)' : 'rotate(0deg)'
              }}
            />
          </div>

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

              {/* 批量删除模式下的工具条：全选 + 已选计数 + 删除 / 取消 */}
              {batchMode && sessions.length > 0 && (
                <div className="flex items-center gap-2 px-3 py-1.5 mb-1">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={someSelected}
                    onCheckedChange={toggleAllSelected}
                    aria-label="全选最近任务"
                  />
                  <span
                    className="flex-1 text-xs"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    已选 {selectedIds.size} 项
                  </span>
                  <Button
                    variant="filled"
                    destructive
                    size="sm"
                    disabled={selectedIds.size === 0}
                    onClick={() =>
                      setConfirmDelete({ type: 'batch', ids: [...selectedIds] })
                    }
                  >
                    删除
                  </Button>
                  <Button
                    variant="glass"
                    className="glisse-text-button"
                    size="sm"
                    onClick={exitBatchMode}
                  >
                    取消
                  </Button>
                </div>
              )}

              {sessions.map((session) => {
                const isActive = session.id === currentSessionId;
                const isRenaming = renamingId === session.id;
                const isSelected = selectedIds.has(session.id);
                return (
                  <div
                    key={session.id}
                    className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg cursor-pointer transition-colors duration-150 group"
                    style={{
                      backgroundColor:
                        isActive && !batchMode
                          ? 'var(--app-accent-soft)'
                          : isSelected && batchMode
                            ? 'var(--app-component-hover)'
                            : 'transparent',
                      color:
                        isActive && !batchMode
                          ? 'var(--app-accent)'
                          : 'var(--app-text)'
                    }}
                    onClick={() => {
                      if (batchMode) toggleSelected(session.id, !isSelected);
                      else onSelectSession(session.id);
                    }}
                    onMouseEnter={(event) => {
                      setHoveredId(session.id);
                      if (!isActive)
                        event.currentTarget.style.backgroundColor =
                          'var(--app-component-hover)';
                    }}
                    onMouseLeave={(event) => {
                      setHoveredId(null);
                      if (!isActive)
                        event.currentTarget.style.backgroundColor =
                          isSelected && batchMode
                            ? 'var(--app-component-hover)'
                            : 'transparent';
                    }}
                  >
                    {batchMode ? (
                      <Checkbox
                        checked={isSelected}
                        className="flex-shrink-0"
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={(checked) =>
                          toggleSelected(session.id, checked)
                        }
                        aria-label={`选择任务 ${session.title}`}
                      />
                    ) : (
                      <FileText
                        size={14}
                        className="flex-shrink-0"
                        style={{ color: 'var(--app-accent)' }}
                      />
                    )}

                    {isRenaming ? (
                      <Input
                        size="sm"
                        className="flex-1 min-w-0"
                        value={renameValue}
                        onValueChange={setRenameValue}
                        autoFocus
                        aria-label="重命名任务"
                        onClick={(event) => event.stopPropagation()}
                        onFocus={(event) => event.currentTarget.select()}
                        onBlur={() => commitRename(session)}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === 'Enter') {
                            commitRename(session);
                          } else if (event.key === 'Escape') {
                            setRenamingId(null);
                          }
                        }}
                      />
                    ) : (
                      <span className="flex-1 truncate text-sm">
                        {session.title}
                      </span>
                    )}

                    {/* 非批量模式：右侧常驻相对时间，悬浮时挂载「…」菜单触发器
                        （菜单卡为行的 DOM 子节点，悬浮其上不触发 mouseleave；
                        移出行与菜单卡即卸载，菜单随之关闭） */}
                    {!isRenaming && !batchMode && (
                      <span
                        className="relative flex-shrink-0 flex items-center justify-end min-w-[56px]"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span
                          className="text-[11px] whitespace-nowrap transition-opacity duration-150 group-hover:opacity-0"
                          style={{ color: 'var(--app-text-placeholder)' }}
                        >
                          {formatRecentTime(
                            session.updatedAt ?? session.createdAt
                          )}
                        </span>
                        {hoveredId === session.id && (
                          <span className="absolute inset-y-0 right-0 flex items-center">
                            <Menu
                              className="session-more-menu"
                              aria-label="任务操作"
                              align="end"
                              items={[
                                {
                                  label: '重命名',
                                  icon: <Pencil />,
                                  onSelect: () => startRename(session)
                                },
                                {
                                  label: '导出 Markdown',
                                  icon: <Download />,
                                  onSelect: () => exportSession(session)
                                },
                                'separator',
                                {
                                  label: '批量删除',
                                  icon: <ListChecks />,
                                  onSelect: () => enterBatchMode(session.id)
                                },
                                {
                                  label: '删除',
                                  icon: <Trash2 />,
                                  destructive: true,
                                  onSelect: () =>
                                    setConfirmDelete({
                                      type: 'single',
                                      id: session.id,
                                      title: session.title
                                    })
                                }
                              ]}
                            />
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SidebarContent>

        {/* ===== 底部：头像 + 用户名 ===== */}
        <SidebarFooter
          className="relative border-t"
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
        </SidebarFooter>
      </GlisseSidebar>

      {/* 删除确认弹窗（单个 / 批量共用） */}
      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
        title={
          confirmDelete?.type === 'batch'
            ? `确定删除所选的 ${confirmDelete.ids.length} 个任务吗？`
            : `确定删除「${confirmDelete?.title ?? ''}」吗？`
        }
        description="删除后无法恢复"
        actions={
          <>
            <Button onClick={() => setConfirmDelete(null)}>取消</Button>
            <Button variant="filled" destructive onClick={runConfirmedDelete}>
              删除
            </Button>
          </>
        }
      />
    </>
  );
}

/** 「最近」列表的相对时间：
 * 1 天内按分钟 / 小时显示，超过 1 天按天显示，超过 7 天直接显示月日
 */
function formatRecentTime(date?: Date): string {
  if (!date) return '';
  const time = date.getTime();
  if (Number.isNaN(time)) return '';
  const diff = Date.now() - time;
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  if (diff < MINUTE) return '刚刚';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}分钟前`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}小时前`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}天前`;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

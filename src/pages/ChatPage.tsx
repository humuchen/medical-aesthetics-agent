import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import {
  Model,
  Session,
  PermissionMode,
  CustomAgent,
  PermissionRequest
} from '../types';
import { NewChatView } from '../components/NewChatView';
import { ChatMessages } from '../components/ChatMessages';
import { Composer } from '../components/Composer';
import { useSettings } from '../contexts/SettingsContext';

interface ChatPageProps {
  currentSession: Session | undefined;
  models: Model[];
  selectedModel: string;
  agents: CustomAgent[];
  isLoading: boolean;
  inputValue: string;
  permissionRequest: PermissionRequest | null;
  permissionMode: PermissionMode;
  onSendMessage: (
    message: string,
    newChatOptions?: NewChatOptions,
    onNavigate?: (path: string) => void
  ) => void;
  onStop: () => void;
  onInputChange: (value: string) => void;
  onModelChange: (modelId: string) => void;
  onPermissionAllow: () => void;
  onPermissionDeny: () => void;
  onPermissionModeChange: (mode: PermissionMode) => void;
  /** 打开「添加模型」弹框 */
  onOpenAddModel: () => void;
  /** 编辑用户消息并从此处重新开始对话 */
  onEditMessage: (messageId: string, newContent: string) => void;
}

interface NewChatOptions {
  agentId: string;
  cwd: string;
  permissionMode: PermissionMode;
}

export function ChatPage({
  currentSession,
  models,
  selectedModel,
  agents,
  isLoading,
  inputValue,
  permissionRequest,
  permissionMode,
  onSendMessage,
  onStop,
  onInputChange,
  onModelChange,
  onPermissionAllow,
  onPermissionDeny,
  onPermissionModeChange,
  onOpenAddModel,
  onEditMessage
}: ChatPageProps) {
  const navigate = useNavigate();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  // 输入区弹层（+菜单 / 权限面板 / 模型下拉）展开时隐藏「滚动到底部」按钮，避免重叠
  const [composerPopupOpen, setComposerPopupOpen] = useState(false);

  // 滚动到底部
  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  // 消息更新时，仅当用户位于底部附近才自动滚动，避免打断用户上翻浏览
  useEffect(() => {
    if (isNearBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [currentSession?.messages, scrollToBottom]);

  // 切换会话时重置滚动状态并回到底部
  useEffect(() => {
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    scrollToBottom('auto');
  }, [currentSession?.id, scrollToBottom]);

  // 监听滚动：距底部超过阈值时显示「下滑到底部」按钮
  const handleMessagesScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceToBottom < 80;
    isNearBottomRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
  }, []);

  // 新对话页面状态：从账户配置（服务端入库）读取默认值
  const { settings } = useSettings();
  const [newChatAgentId, setNewChatAgentId] = useState('default');
  const [newChatCwd, setNewChatCwd] = useState('');

  // 账户默认配置加载 / 更新后同步
  useEffect(() => {
    setNewChatAgentId(settings.defaultAgentId || 'default');
  }, [settings.defaultAgentId]);

  useEffect(() => {
    setNewChatCwd(settings.defaultCwd || '');
  }, [settings.defaultCwd]);

  // 处理发送消息
  const handleSend = useCallback(
    (message: string) => {
      // 发送后固定跟随到底部
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);
      if (!currentSession) {
        // 新对话：优先使用所选 Agent 自带的权限模式
        const agentPermissionMode = agents.find(
          (a) => a.id === newChatAgentId
        )?.permissionMode;
        const effectivePermissionMode = agentPermissionMode || permissionMode;
        onSendMessage(
          message,
          {
            agentId: newChatAgentId,
            cwd: newChatCwd,
            permissionMode: effectivePermissionMode
          },
          (path) => {
            // 重置新对话选项为账户默认配置
            setNewChatAgentId(settings.defaultAgentId || 'default');
            setNewChatCwd(settings.defaultCwd || '');
            navigate(path);
          }
        );
      } else {
        onSendMessage(message);
      }
    },
    [
      currentSession,
      newChatAgentId,
      newChatCwd,
      permissionMode,
      agents,
      settings.defaultAgentId,
      settings.defaultCwd,
      onSendMessage,
      navigate
    ]
  );

  const showNewChatView =
    !currentSession || currentSession.messages.length === 0;

  return (
    <>
      {/* 消息区域 / 欢迎页 */}
      {showNewChatView ? (
        <div className="flex-1 overflow-y-auto">
          <NewChatView
            models={models}
            selectedModel={selectedModel}
            inputValue={inputValue}
            isLoading={isLoading}
            permissionMode={permissionMode}
            onInputChange={onInputChange}
            onSend={handleSend}
            onStop={onStop}
            onModelChange={onModelChange}
            onPermissionModeChange={onPermissionModeChange}
            onOpenAddModel={onOpenAddModel}
          />
        </div>
      ) : (
        <>
          <div
            ref={scrollContainerRef}
            onScroll={handleMessagesScroll}
            className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6"
          >
            <div className="max-w-5xl mx-auto">
              <ChatMessages
                messages={currentSession!.messages}
                models={models}
                messagesEndRef={messagesEndRef}
                permissionRequest={permissionRequest}
                onPermissionAllow={onPermissionAllow}
                onPermissionDeny={onPermissionDeny}
                isLoading={isLoading}
                onEditMessage={onEditMessage}
              />
            </div>
          </div>

          {/* 输入区域 */}
          <div className="relative px-3 pb-3 pt-2 sm:px-4 sm:pb-4 flex-shrink-0">
            {/* 快速下滑到底部按钮（上翻浏览时显示；弹层展开时隐藏避免重叠） */}
            {showScrollToBottom && !composerPopupOpen && (
              <div className="absolute inset-x-0 -top-12 z-10 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={() => scrollToBottom('smooth')}
                  className="pointer-events-auto w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
                  style={{
                    backgroundColor: 'var(--app-component)',
                    color: 'var(--app-text)',
                    border: '1px solid var(--app-border-strong)',
                    boxShadow: 'var(--app-shadow-2)'
                  }}
                  aria-label="滚动到底部"
                  title="滚动到底部"
                >
                  <ArrowDown size={16} />
                </button>
              </div>
            )}
            <div className="max-w-5xl mx-auto">
              <Composer
                variant="docked"
                placeholder="输入消息..."
                inputValue={inputValue}
                onInputChange={onInputChange}
                onSend={handleSend}
                onStop={onStop}
                isLoading={isLoading}
                models={models}
                selectedModel={selectedModel}
                onModelChange={onModelChange}
                permissionMode={permissionMode}
                onPermissionModeChange={onPermissionModeChange}
                onOpenAddModel={onOpenAddModel}
                onPopupOpenChange={setComposerPopupOpen}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}

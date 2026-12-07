import { useEffect, useRef, useState } from 'react';
import { Info, User, Bot } from 'lucide-react';
import { Spinner } from 'glisse';
import { Message, Model, PermissionRequest, ContentBlock } from '../types';
import { ToolCallsCollapse } from './ToolCallsCollapse';
import { InlinePermissionCard } from './InlinePermissionCard';
import { ChatMarkdown } from './ui/ChatMarkdown';
import { CopyIcon, CheckIcon, EditIcon } from '../utils/icons';

interface ChatMessagesProps {
  messages: Message[];
  models: Model[];
  messagesEndRef: React.RefObject<HTMLDivElement>;
  permissionRequest?: PermissionRequest | null;
  onPermissionAllow?: () => void;
  onPermissionDeny?: () => void;
  /** 当前会话是否正在流式输出（输出中禁止编辑） */
  isLoading?: boolean;
  /** 编辑用户消息并从此处重新开始对话 */
  onEditMessage?: (messageId: string, newContent: string) => void;
}

export function ChatMessages({
  messages,
  models,
  messagesEndRef,
  permissionRequest,
  onPermissionAllow,
  onPermissionDeny,
  isLoading,
  onEditMessage
}: ChatMessagesProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const formatModelName = (modelId: string) => {
    const model = models.find((item) => item.modelId === modelId);
    const name = model?.name || modelId;
    return (
      name
        .replace(/^(Claude|GPT|Gemini|Kimi|DeepSeek|Qwen|GLM)\s*/i, '')
        .replace(/-/g, ' ')
        .trim() || name
    );
  };

  const formatTime = (timestamp: Date | string) => {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  };

  // 复制消息内容，短暂显示已复制状态
  const handleCopy = async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === message.id ? null : prev));
      }, 2000);
    } catch (error) {
      console.error('复制失败:', error);
    }
  };

  // 进入编辑态：聚焦并把光标移到末尾（仅首次进入时，避免打断输入中的光标位置）
  useEffect(() => {
    if (!editingMessageId) return;
    const el = editTextareaRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editingMessageId]);

  // 编辑框高度随内容自适应；内容超高（320px）时才允许滚动
  useEffect(() => {
    const el = editTextareaRef.current;
    if (!editingMessageId || !el) return;
    el.style.height = 'auto';
    const maxHeight = 320;
    const needed = el.scrollHeight;
    el.style.height = `${Math.min(needed, maxHeight)}px`;
    el.style.overflowY = needed > maxHeight ? 'auto' : 'hidden';
  }, [editingMessageId, editingDraft]);

  // 被编辑的消息被移除（如切换会话）时退出编辑态
  useEffect(() => {
    if (editingMessageId && !messages.some((m) => m.id === editingMessageId)) {
      setEditingMessageId(null);
      setEditingDraft('');
    }
  }, [messages, editingMessageId]);

  const handleStartEdit = (message: Message) => {
    setEditingMessageId(message.id);
    setEditingDraft(message.content);
  };

  const handleCancelEdit = () => {
    setEditingMessageId(null);
    setEditingDraft('');
  };

  const handleSubmitEdit = () => {
    if (!editingMessageId) return;
    const trimmed = editingDraft.trim();
    if (!trimmed) return;
    onEditMessage?.(editingMessageId, trimmed);
    setEditingMessageId(null);
    setEditingDraft('');
  };

  const handleEditKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    // 输入法组合中的回车不触发发送
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      handleCancelEdit();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSubmitEdit();
    }
  };

  const renderUserActions = (message: Message) => (
    <div
      className={`flex items-center gap-0.5 transition-opacity duration-150 ${
        copiedId === message.id
          ? 'opacity-100'
          : 'opacity-100 md:opacity-0 md:group-hover:opacity-100'
      }`}
    >
      <span
        className="text-xs mr-1.5 select-none"
        style={{ color: 'var(--app-text-placeholder)' }}
      >
        {formatTime(message.timestamp)}
      </span>
      <button
        type="button"
        onClick={() => handleCopy(message)}
        className="w-7 h-7 rounded-full flex items-center justify-center transition-colors hover:bg-[var(--app-component-hover)]"
        style={{ color: 'var(--app-text-placeholder)' }}
        aria-label="复制消息"
        title="复制"
      >
        {copiedId === message.id ? (
          <CheckIcon size={14} />
        ) : (
          <CopyIcon size={14} />
        )}
      </button>
      {onEditMessage && !isLoading && (
        <button
          type="button"
          onClick={() => handleStartEdit(message)}
          className="w-7 h-7 rounded-full flex items-center justify-center transition-colors hover:bg-[var(--app-component-hover)]"
          style={{ color: 'var(--app-text-placeholder)' }}
          aria-label="编辑消息"
          title="编辑"
        >
          <EditIcon size={14} />
        </button>
      )}
    </div>
  );

  const renderUserEditBox = (message: Message) => (
    <div className="flex flex-col gap-2 w-full max-w-[100%]">
      <textarea
        ref={editTextareaRef}
        value={editingDraft}
        onChange={(event) => setEditingDraft(event.target.value)}
        onKeyDown={handleEditKeyDown}
        rows={1}
        className="w-full resize-none rounded-2xl px-4 py-3 leading-relaxed break-words outline-none"
        style={{
          backgroundColor: 'var(--app-component)',
          color: 'var(--app-text)',
          border: '1px solid var(--app-border-strong)',
          fontSize: 'var(--chat-font-size, 16px)',
          minHeight: '96px'
        }}
      />
      <div className="flex items-center justify-between gap-3 flex-nowrap">
        <div
          className="flex items-center gap-1.5 text-xs min-w-0"
          style={{ color: 'var(--app-text-placeholder)' }}
        >
          <Info size={14} className="flex-shrink-0" />
          <span className="truncate">
            编辑后将从此处重新开始对话，产物也将回退至此信息前版本
          </span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={handleCancelEdit}
            className="px-4 py-1.5 rounded-full text-sm transition-colors hover:bg-[var(--app-component-hover)]"
            style={{ color: 'var(--app-text)' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmitEdit}
            disabled={
              !editingDraft.trim() ||
              editingDraft.trim() === message.content.trim()
            }
            className="px-4 py-1.5 rounded-full text-sm transition-colors hover:bg-[var(--app-accent-hover)] disabled:opacity-40 disabled:hover:bg-[var(--app-accent)]"
            style={{
              backgroundColor: 'var(--app-accent)',
              color: 'var(--app-on-accent)'
            }}
          >
            发送
          </button>
        </div>
      </div>
    </div>
  );

  const renderContentBlock = (
    block: ContentBlock,
    index: number,
    isStreaming?: boolean,
    isLast?: boolean
  ) => {
    if (block.type === 'text') {
      return (
        <div
          key={`text-${index}`}
          className="py-3 leading-relaxed break-words"
          style={{ color: 'var(--app-text)' }}
        >
          <div className="chat-markdown">
            <ChatMarkdown content={block.text} />
          </div>
          {isStreaming && isLast && (
            <span
              className="animate-cursor-blink ml-0.5"
              style={{ color: 'var(--app-accent)' }}
            >
              |
            </span>
          )}
        </div>
      );
    }
    if (block.type === 'tool_use') {
      return (
        <ToolCallsCollapse
          key={`tool-${block.toolCall.id}`}
          toolCalls={[block.toolCall]}
          isStreaming={isStreaming && block.toolCall.status === 'running'}
        />
      );
    }
    return null;
  };

  const renderAssistantContent = (message: Message) => {
    if (message.contentBlocks && message.contentBlocks.length > 0) {
      return message.contentBlocks.map((block, index) =>
        renderContentBlock(
          block,
          index,
          message.isStreaming,
          index === message.contentBlocks!.length - 1
        )
      );
    }

    return (
      <>
        {message.toolCalls && message.toolCalls.length > 0 && (
          <ToolCallsCollapse
            toolCalls={message.toolCalls}
            isStreaming={message.isStreaming}
          />
        )}
        {message.content && (
          <div
            className="py-3 leading-relaxed break-words"
            style={{ color: 'var(--app-text)' }}
          >
            <div className="chat-markdown">
              <ChatMarkdown content={message.content} />
            </div>
            {message.isStreaming && (
              <span
                className="animate-cursor-blink ml-0.5"
                style={{ color: 'var(--app-accent)' }}
              >
                |
              </span>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {messages.map((message) =>
        message.role === 'user' ? (
          <div key={message.id} className="flex flex-row-reverse gap-3 group">
            <div
              className="w-9 h-9 flex items-center justify-center flex-shrink-0 rounded-full self-start"
              style={{
                backgroundColor: 'var(--app-accent)',
                color: 'var(--app-on-accent)'
              }}
            >
              <User size={18} />
            </div>
            <div className="flex flex-col gap-2 max-w-[100%] items-end">
              {editingMessageId === message.id ? (
                renderUserEditBox(message)
              ) : (
                <>
                  <div
                    className="px-4 py-3 leading-relaxed break-words"
                    style={{
                      backgroundColor: 'var(--app-accent)',
                      color: 'var(--app-on-accent)',
                      borderRadius: '16px',
                      fontSize: 'var(--chat-font-size, 16px)'
                    }}
                  >
                    {message.content}
                  </div>
                  {renderUserActions(message)}
                </>
              )}
            </div>
          </div>
        ) : (
          <div key={message.id} className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 flex items-center justify-center flex-shrink-0 rounded-full"
                style={{
                  backgroundColor: 'var(--app-component)',
                  color: 'var(--app-text)'
                }}
              >
                <Bot size={18} />
              </div>
              {message.model && (
                <span
                  className="text-xs"
                  style={{ color: 'var(--app-text-placeholder)' }}
                >
                  {formatModelName(message.model)}
                </span>
              )}
            </div>
            {renderAssistantContent(message)}
            {message.isStreaming &&
              !message.content &&
              (!message.contentBlocks || message.contentBlocks.length === 0) &&
              (!message.toolCalls || message.toolCalls.length === 0) && (
                <div
                  className="flex items-center gap-2 px-3 py-2 rounded-lg self-start"
                  style={{ backgroundColor: 'var(--app-component)' }}
                >
                  <Spinner size="sm" aria-label="思考中" />
                  <span
                    className="text-sm"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    思考中...
                  </span>
                </div>
              )}
          </div>
        )
      )}

      {permissionRequest && onPermissionAllow && onPermissionDeny && (
        <div className="flex gap-3 ml-12">
          <InlinePermissionCard
            request={permissionRequest}
            onAllow={onPermissionAllow}
            onDeny={onPermissionDeny}
          />
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}

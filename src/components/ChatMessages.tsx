import { Spinner } from 'glisse';
import { User, Bot } from 'lucide-react';
import { Message, Model, PermissionRequest, ContentBlock } from '../types';
import { ToolCallsCollapse } from './ToolCallsCollapse';
import { InlinePermissionCard } from './InlinePermissionCard';
import { ChatMarkdown } from './ui/ChatMarkdown';

interface ChatMessagesProps {
  messages: Message[];
  models: Model[];
  messagesEndRef: React.RefObject<HTMLDivElement>;
  permissionRequest?: PermissionRequest | null;
  onPermissionAllow?: () => void;
  onPermissionDeny?: () => void;
}

export function ChatMessages({
  messages,
  models,
  messagesEndRef,
  permissionRequest,
  onPermissionAllow,
  onPermissionDeny,
}: ChatMessagesProps) {
  const formatModelName = (modelId: string) => {
    const model = models.find((item) => item.modelId === modelId);
    const name = model?.name || modelId;
    return name
      .replace(/^(Claude|GPT|Gemini|Kimi|DeepSeek|Qwen|GLM)\s*/i, '')
      .replace(/-/g, ' ')
      .trim() || name;
  };

  const renderContentBlock = (
    block: ContentBlock,
    index: number,
    isStreaming?: boolean,
    isLast?: boolean,
  ) => {
    if (block.type === 'text') {
      return (
        <div
          key={`text-${index}`}
          className="px-4 py-3 leading-relaxed break-words"
          style={{
            backgroundColor: 'var(--app-component)',
            color: 'var(--app-text)',
            borderRadius: '16px 16px 16px 4px',
          }}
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
          index === message.contentBlocks!.length - 1,
        ),
      );
    }

    return (
      <>
        {message.toolCalls && message.toolCalls.length > 0 && (
          <ToolCallsCollapse toolCalls={message.toolCalls} isStreaming={message.isStreaming} />
        )}
        {message.content && (
          <div
            className="px-4 py-3 leading-relaxed break-words"
            style={{
              backgroundColor: 'var(--app-component)',
              color: 'var(--app-text)',
              borderRadius: '16px 16px 16px 4px',
            }}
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
    <div className="flex flex-col gap-6 max-w-3xl mx-auto">
      {messages.map((message) => (
        <div
          key={message.id}
          className={`flex gap-3 ${message.role === 'user' ? 'flex-row-reverse' : ''}`}
        >
          <div
            className="w-9 h-9 flex items-center justify-center flex-shrink-0 rounded-full self-start"
            style={{
              backgroundColor:
                message.role === 'user' ? 'var(--app-accent)' : 'var(--app-component)',
              color: message.role === 'user' ? 'white' : 'var(--app-text)',
            }}
          >
            {message.role === 'user' ? <User size={18} /> : <Bot size={18} />}
          </div>
          <div
            className={`flex flex-col gap-2 max-w-[80%] ${message.role === 'user' ? 'items-end' : ''}`}
          >
            {message.role === 'assistant' && message.model && (
              <span className="text-xs" style={{ color: 'var(--app-text-placeholder)' }}>
                {formatModelName(message.model)}
              </span>
            )}

            {message.role === 'user' && (
              <div
                className="px-4 py-3 leading-relaxed break-words"
                style={{
                  backgroundColor: 'var(--app-accent)',
                  color: 'white',
                  borderRadius: '16px 16px 4px 16px',
                }}
              >
                {message.content}
              </div>
            )}

            {message.role === 'assistant' && renderAssistantContent(message)}

            {message.role === 'assistant' &&
              message.isStreaming &&
              !message.content &&
              (!message.contentBlocks || message.contentBlocks.length === 0) &&
              (!message.toolCalls || message.toolCalls.length === 0) && (
                <div
                  className="flex items-center gap-2 px-3 py-2 rounded-lg"
                  style={{ backgroundColor: 'var(--app-component)' }}
                >
                  <Spinner size="sm" aria-label="思考中" />
                  <span className="text-sm" style={{ color: 'var(--app-text-muted)' }}>
                    思考中...
                  </span>
                </div>
              )}
          </div>
        </div>
      ))}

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

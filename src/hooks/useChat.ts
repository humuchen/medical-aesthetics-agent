import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Message, ToolCall, PermissionRequest, PermissionMode, Session, CustomAgent, ContentBlock } from '../types';
import { STORAGE_KEYS } from '../constants/storage';
import { API_PATHS } from '../constants/api';
import { TITLE_MAX_LENGTH, CHAT_ERROR_MESSAGE, PERMISSION_DENIED_MESSAGE } from '../constants/chat';

interface UseChatOptions {
  currentSession: Session | undefined;
  currentSessionId: string | null;
  selectedModel: string;
  getAgent: (id: string) => CustomAgent | undefined;
  addSession: (session: Session) => void;
  updateSession: (sessionId: string, updates: Partial<Session>) => void;
  updateSessionMessages: (sessionId: string, updater: (messages: Message[]) => Message[]) => void;
  updateSessionModel: (sessionId: string, modelId: string) => void;
  setCurrentSessionId: (id: string | null) => void;
  setSessions: React.Dispatch<React.SetStateAction<Session[]>>;
}

interface NewChatOptions {
  agentId: string;
  cwd: string;
  permissionMode: PermissionMode;
}

/** 发起对话请求所需的上下文 */
interface ChatRequestContext {
  agentId: string;
  cwd?: string;
  permissionMode: string;
}

export function useChat(options: UseChatOptions) {
  const {
    currentSession,
    currentSessionId,
    selectedModel,
    getAgent,
    updateSessionModel,
    updateSessionMessages,
    setCurrentSessionId,
    setSessions,
  } = options;

  // 正在流式输出的会话集合：按钮状态按会话维度判断，
  // 避免会话 A 输出中切换到已完成的会话 B 时仍显示「停止」按钮
  const [streamingSessionIds, setStreamingSessionIds] = useState<Set<string>>(() => new Set());
  const [inputValue, setInputValue] = useState(() => {
    return localStorage.getItem(STORAGE_KEYS.draftInput) || '';
  });
  const [permissionRequest, setPermissionRequest] = useState<PermissionRequest | null>(null);

  const addStreamingSession = useCallback((id: string) => {
    setStreamingSessionIds(prev => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const removeStreamingSession = useCallback((id: string) => {
    setStreamingSessionIds(prev => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  // 保存输入框内容到 localStorage（防抖）
  const saveInput = useCallback((value: string) => {
    setInputValue(value);
  }, []);

  // 发起对话请求并处理流式响应（新发送与编辑重发共用）
  const startChatStream = useCallback(async (
    sessionId: string,
    messageContent: string,
    context: ChatRequestContext,
    options?: { renameTitle?: boolean }
  ) => {
    const tempUserMessageId = uuidv4();
    const tempAssistantMessageId = uuidv4();

    const userMessage: Message = {
      id: tempUserMessageId,
      role: 'user',
      content: messageContent,
      timestamp: new Date()
    };

    const assistantMessage: Message = {
      id: tempAssistantMessageId,
      role: 'assistant',
      content: '',
      model: selectedModel,
      timestamp: new Date(),
      isStreaming: true,
      contentBlocks: []
    };

    setSessions(prev => prev.map(s => {
      if (s.id === sessionId) {
        const newTitle = options?.renameTitle !== false && s.messages.length === 0
          ? messageContent.slice(0, 30) + (messageContent.length > 30 ? '...' : '')
          : s.title;
        return {
          ...s,
          title: newTitle,
          messages: [...s.messages, userMessage, assistantMessage]
        };
      }
      return s;
    }));

    if (sessionId) {
      addStreamingSession(sessionId);
    }

    const agent = getAgent(context.agentId);
    const systemPrompt = agent?.systemPrompt;

    try {
      const response = await fetch(API_PATHS.chat, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          message: messageContent,
          model: selectedModel,
          systemPrompt,
          agentId: context.agentId,
          cwd: context.cwd,
          permissionMode: context.permissionMode,
        })
      });

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let usedModel = selectedModel;
      let currentToolCalls: ToolCall[] = [];
      let contentBlocks: ContentBlock[] = [];
      let currentTextBlock: string = '';  // 当前正在积累的文本块
      let realSessionId: string = sessionId;
      let realAssistantMessageId = tempAssistantMessageId;
      let realUserMessageId = tempUserMessageId;

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value);
          const lines = chunk.split('\n');

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const data = JSON.parse(line.slice(6));
                
                if (data.type === 'init') {
                  realSessionId = data.sessionId;
                  realAssistantMessageId = data.assistantMessageId;
                  realUserMessageId = data.userMessageId || tempUserMessageId;
                  usedModel = data.model;
                  
                  if (realSessionId !== sessionId) {
                    setSessions(prev => prev.map(s => 
                      s.id === sessionId ? { ...s, id: realSessionId } : s
                    ));
                    setCurrentSessionId(realSessionId);
                    // 流式状态同步迁移到真实会话 ID
                    if (sessionId) removeStreamingSession(sessionId);
                    addStreamingSession(realSessionId);
                    sessionId = realSessionId;
                  }
                  
                  setSessions(prev => prev.map(s => {
                    if (s.id === realSessionId) {
                      return {
                        ...s,
                        messages: s.messages.map(m => 
                          m.id === tempAssistantMessageId 
                            ? { ...m, id: realAssistantMessageId }
                            : m.id === tempUserMessageId
                              ? { ...m, id: realUserMessageId }
                              : m
                        )
                      };
                    }
                    return s;
                  }));
                } else if (data.type === 'text') {
                  fullContent += data.content;
                  currentTextBlock += data.content;
                  
                  // 更新或创建最后一个文本块
                  const lastBlock = contentBlocks[contentBlocks.length - 1];
                  if (lastBlock && lastBlock.type === 'text') {
                    lastBlock.text = currentTextBlock;
                  } else if (currentTextBlock) {
                    contentBlocks.push({ type: 'text', text: currentTextBlock });
                  }
                  
                  setSessions(prev => prev.map(s => {
                    if (s.id === realSessionId) {
                      return {
                        ...s,
                        messages: s.messages.map(m => 
                          m.id === realAssistantMessageId 
                            ? { ...m, content: fullContent, model: usedModel, toolCalls: [...currentToolCalls], contentBlocks: [...contentBlocks] }
                            : m
                        )
                      };
                    }
                    return s;
                  }));
                } else if (data.type === 'tool') {
                  // 如果有累积的文本，先结束当前文本块
                  currentTextBlock = '';
                  
                  const toolCall: ToolCall = {
                    id: data.id || uuidv4(),
                    name: data.name,
                    input: data.input,
                    status: 'running'
                  };
                  currentToolCalls.push(toolCall);
                  
                  // 添加工具调用块
                  contentBlocks.push({ type: 'tool_use', toolCall });
                  
                  setSessions(prev => prev.map(s => {
                    if (s.id === realSessionId) {
                      return {
                        ...s,
                        messages: s.messages.map(m => 
                          m.id === realAssistantMessageId 
                            ? { ...m, toolCalls: [...currentToolCalls], contentBlocks: [...contentBlocks] }
                            : m
                        )
                      };
                    }
                    return s;
                  }));
                } else if (data.type === 'tool_result') {
                  const toolId = data.toolId;
                  const toolIndex = toolId 
                    ? currentToolCalls.findIndex(t => t.id === toolId)
                    : currentToolCalls.length - 1;
                  
                  if (toolIndex >= 0) {
                    currentToolCalls[toolIndex].status = data.isError ? 'error' : 'completed';
                    currentToolCalls[toolIndex].isError = data.isError || false;
                    currentToolCalls[toolIndex].result = typeof data.content === 'string' 
                      ? data.content 
                      : JSON.stringify(data.content);
                    
                    // 同步更新 contentBlocks 中对应的工具调用
                    const blockIndex = contentBlocks.findIndex(
                      b => b.type === 'tool_use' && b.toolCall.id === currentToolCalls[toolIndex].id
                    );
                    if (blockIndex >= 0) {
                      (contentBlocks[blockIndex] as { type: 'tool_use'; toolCall: ToolCall }).toolCall = { ...currentToolCalls[toolIndex] };
                    }
                    
                    setSessions(prev => prev.map(s => {
                      if (s.id === realSessionId) {
                        return {
                          ...s,
                          messages: s.messages.map(m => 
                            m.id === realAssistantMessageId 
                              ? { ...m, toolCalls: [...currentToolCalls], contentBlocks: [...contentBlocks] }
                              : m
                          )
                        };
                      }
                      return s;
                    }));
                  }
                } else if (data.type === 'done') {
                  setSessions(prev => prev.map(s => {
                    if (s.id === realSessionId) {
                      return {
                        ...s,
                        messages: s.messages.map(m => 
                          m.id === realAssistantMessageId 
                            ? { ...m, isStreaming: false }
                            : m
                        )
                      };
                    }
                    return s;
                  }));
                } else if (data.type === 'permission_request') {
                  console.log('[Permission] Request received:', data);
                  setPermissionRequest({
                    requestId: data.requestId,
                    toolUseId: data.toolUseId,
                    toolName: data.toolName,
                    input: data.input,
                    sessionId: data.sessionId,
                    timestamp: data.timestamp
                  });
                }
              } catch {
                // 忽略解析错误
              }
            }
          }
        }
      }
    } catch (error) {
      console.error('Chat error:', error);
      setSessions(prev => prev.map(s => {
        if (s.id === sessionId) {
          return {
            ...s,
            messages: s.messages.map(m => 
              m.id === tempAssistantMessageId 
                ? { ...m, content: CHAT_ERROR_MESSAGE, isStreaming: false }
                : m
            )
          };
        }
        return s;
      }));
    } finally {
      // 流式结束：移除当前会话的输出中状态
      if (sessionId) removeStreamingSession(sessionId);
    }
  }, [selectedModel, getAgent, setSessions, setCurrentSessionId, addStreamingSession, removeStreamingSession]);

  // 发送消息
  const sendMessage = useCallback(async (
    messageContent: string,
    newChatOptions?: NewChatOptions,
    onNavigate?: (path: string) => void
  ) => {
    if (!messageContent.trim()) return;

    let sessionId = currentSessionId;
    // 同一会话正在输出时禁止重复发送；其他会话互不影响
    if (sessionId && streamingSessionIds.has(sessionId)) return;

    let context: ChatRequestContext = {
      agentId: currentSession?.agentId || 'default',
      cwd: currentSession?.cwd,
      permissionMode: currentSession?.permissionMode || 'default'
    };

    // 如果没有当前会话，使用新对话页面的选项创建新会话
    if (!sessionId && newChatOptions) {
      const selectedAgent = getAgent(newChatOptions.agentId);
      const agentPermissionMode = selectedAgent?.permissionMode || 'default';
      const finalPermissionMode = newChatOptions.permissionMode !== 'default'
        ? newChatOptions.permissionMode
        : agentPermissionMode;

      const newSession: Session = {
        id: uuidv4(),
        title: messageContent.slice(0, TITLE_MAX_LENGTH) + (messageContent.length > TITLE_MAX_LENGTH ? '...' : ''),
        model: selectedModel,
        agentId: newChatOptions.agentId,
        cwd: newChatOptions.cwd || undefined,
        permissionMode: finalPermissionMode,
        createdAt: new Date(),
        messages: []
      };

      setSessions(prev => [newSession, ...prev]);
      setCurrentSessionId(newSession.id);
      sessionId = newSession.id;
      context = {
        agentId: newSession.agentId || 'default',
        cwd: newSession.cwd,
        permissionMode: newSession.permissionMode || 'default'
      };

      updateSessionModel(newSession.id, selectedModel);

      onNavigate?.(`/chat/${newSession.id}`);
    }

    if (!sessionId) return;

    setInputValue('');
    localStorage.removeItem(STORAGE_KEYS.draftInput);

    await startChatStream(sessionId, messageContent, context);
  }, [currentSession, currentSessionId, selectedModel, getAgent, updateSessionModel, setCurrentSessionId, setSessions, streamingSessionIds, startChatStream]);

  // 编辑用户消息：截断该消息之后的对话，并以新内容从此处重新开始
  const editMessage = useCallback(async (messageId: string, newContent: string) => {
    const sessionId = currentSessionId;
    if (!sessionId || streamingSessionIds.has(sessionId)) return;
    if (!currentSession) return;

    const trimmed = newContent.trim();
    if (!trimmed) return;

    const index = currentSession.messages.findIndex(m => m.id === messageId);
    if (index < 0) return;
    const target = currentSession.messages[index];
    if (target.role !== 'user') return;

    // 服务端：更新内容、删除其后所有消息并重置 SDK 会话
    try {
      const res = await fetch(`${API_PATHS.messages}/${messageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: trimmed, truncateAfter: true })
      });
      if (!res.ok) {
        console.error('[EditMessage] 服务端编辑失败:', res.status);
      }
    } catch (error) {
      console.error('[EditMessage] 同步编辑失败:', error);
    }

    // 本地：移除该消息及其后的所有消息，然后以新内容重新发送
    updateSessionMessages(sessionId, msgs => msgs.slice(0, index));
    await startChatStream(sessionId, trimmed, {
      agentId: currentSession.agentId || 'default',
      cwd: currentSession.cwd,
      permissionMode: currentSession.permissionMode || 'default'
    }, { renameTitle: false });
  }, [currentSession, currentSessionId, streamingSessionIds, updateSessionMessages, startChatStream]);

  // 处理停止事件
  const handleStop = useCallback(() => {
    console.log('ChatSender stop event');
    if (currentSessionId) {
      removeStreamingSession(currentSessionId);
    }
  }, [currentSessionId, removeStreamingSession]);

  // 处理权限允许
  const handlePermissionAllow = useCallback(async () => {
    if (!permissionRequest) return;
    
    console.log('[Permission] User allowed:', permissionRequest.requestId);
    
    await fetch(API_PATHS.permissionResponse, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: permissionRequest.requestId,
        behavior: 'allow'
      })
    });
    
    setPermissionRequest(null);
  }, [permissionRequest]);

  // 处理权限拒绝
  const handlePermissionDeny = useCallback(async () => {
    if (!permissionRequest) return;
    
    console.log('[Permission] User denied:', permissionRequest.requestId);
    
    await fetch(API_PATHS.permissionResponse, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: permissionRequest.requestId,
        behavior: 'deny',
        message: PERMISSION_DENIED_MESSAGE
      })
    });
    
    setPermissionRequest(null);
  }, [permissionRequest]);

  return {
    streamingSessionIds,
    inputValue,
    setInputValue: saveInput,
    permissionRequest,
    sendMessage,
    editMessage,
    handleStop,
    handlePermissionAllow,
    handlePermissionDeny,
  };
}

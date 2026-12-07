import { useState, useEffect, useCallback } from 'react';
import { Session, Message } from '../types';
import { STORAGE_KEYS } from '../constants/storage';
import { API_PATHS } from '../constants/api';

export function useSessions() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  
  // 每个会话的模型选择缓存
  const [sessionModels, setSessionModels] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.sessionModels);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // 获取当前会话
  const currentSession = sessions.find(s => s.id === currentSessionId);

  // 从 API 加载会话列表
  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.sessions);
      const data = await res.json();
      
      if (data.sessions) {
        const loadedSessions: Session[] = data.sessions.map((s: any) => ({
          id: s.id,
          title: s.title,
          model: s.model,
          agentId: s.agent_id || undefined,
          createdAt: new Date(s.created_at),
          updatedAt: s.updated_at ? new Date(s.updated_at) : undefined,
          messages: []
        }));
        setSessions(loadedSessions);
      }
    } catch (error) {
      console.error('Failed to fetch sessions:', error);
    }
  }, []);

  // 加载单个会话的消息
  const loadSessionMessages = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`${API_PATHS.sessions}/${sessionId}`);
      const data = await res.json();
      
      if (data.messages) {
        const messages: Message[] = data.messages.map((m: any) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          model: m.model,
          timestamp: new Date(m.created_at),
          toolCalls: m.tool_calls || undefined
        }));
        
        setSessions(prev => prev.map(s => 
          s.id === sessionId ? { ...s, messages } : s
        ));
      }
    } catch (error) {
      console.error('Failed to load session messages:', error);
    }
  }, []);

  // 删除会话
  const deleteSession = useCallback(async (sessionId: string): Promise<string | null> => {
    try {
      await fetch(`${API_PATHS.sessions}/${sessionId}`, { method: 'DELETE' });
      
      let navigateTo: string | null = null;
      
      setSessions(prev => {
        const filtered = prev.filter(s => s.id !== sessionId);
        return filtered;
      });
      
      // 返回需要导航到的位置
      const remaining = sessions.filter(s => s.id !== sessionId);
      if (currentSessionId === sessionId) {
        if (remaining.length > 0) {
          navigateTo = `/chat/${remaining[0].id}`;
          setCurrentSessionId(remaining[0].id);
        } else {
          navigateTo = '/';
          setCurrentSessionId(null);
        }
      }
      
      return navigateTo;
    } catch (error) {
      console.error('Failed to delete session:', error);
      return null;
    }
  }, [sessions, currentSessionId]);

  // 重命名会话（服务端 PATCH，本地同步标题与更新时间）
  const renameSession = useCallback(async (sessionId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    try {
      const res = await fetch(`${API_PATHS.sessions}/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed })
      });
      if (!res.ok) throw new Error(`重命名失败 (${res.status})`);
      setSessions(prev => prev.map(s =>
        s.id === sessionId ? { ...s, title: trimmed, updatedAt: new Date() } : s
      ));
    } catch (error) {
      console.error('Failed to rename session:', error);
    }
  }, []);

  // 批量删除会话（逐个调用删除接口），返回删除当前会话后需要导航到的位置
  const deleteSessions = useCallback(async (sessionIds: string[]): Promise<string | null> => {
    if (sessionIds.length === 0) return null;
    const idSet = new Set(sessionIds);
    try {
      await Promise.all(
        sessionIds.map(id =>
          fetch(`${API_PATHS.sessions}/${id}`, { method: 'DELETE' })
        )
      );
    } catch (error) {
      console.error('Failed to delete sessions:', error);
    }

    let navigateTo: string | null = null;
    const remaining = sessions.filter(s => !idSet.has(s.id));

    setSessions(prev => prev.filter(s => !idSet.has(s.id)));

    if (currentSessionId && idSet.has(currentSessionId)) {
      if (remaining.length > 0) {
        navigateTo = `/chat/${remaining[0].id}`;
        setCurrentSessionId(remaining[0].id);
      } else {
        navigateTo = '/';
        setCurrentSessionId(null);
      }
    }

    return navigateTo;
  }, [sessions, currentSessionId]);

  // 保存每个会话的模型选择到 localStorage
  const updateSessionModel = useCallback((sessionId: string, modelId: string) => {
    setSessionModels(prev => {
      const updated = { ...prev, [sessionId]: modelId };
      localStorage.setItem(STORAGE_KEYS.sessionModels, JSON.stringify(updated));
      return updated;
    });
    setSessions(prev => prev.map(s => 
      s.id === sessionId ? { ...s, model: modelId } : s
    ));
  }, []);

  // 添加新会话
  const addSession = useCallback((session: Session) => {
    setSessions(prev => [session, ...prev]);
    setCurrentSessionId(session.id);
  }, []);

  // 更新会话
  const updateSession = useCallback((sessionId: string, updates: Partial<Session>) => {
    setSessions(prev => prev.map(s => 
      s.id === sessionId ? { ...s, ...updates } : s
    ));
  }, []);

  // 更新会话消息
  const updateSessionMessages = useCallback((sessionId: string, updater: (messages: Message[]) => Message[]) => {
    setSessions(prev => prev.map(s => 
      s.id === sessionId ? { ...s, messages: updater(s.messages) } : s
    ));
  }, []);

  // 当切换会话时，加载该会话的消息
  useEffect(() => {
    if (currentSessionId) {
      const session = sessions.find(s => s.id === currentSessionId);
      if (session && session.messages.length === 0) {
        loadSessionMessages(currentSessionId);
      }
    }
  }, [currentSessionId, sessions, loadSessionMessages]);

  return {
    sessions,
    setSessions,
    currentSessionId,
    setCurrentSessionId,
    currentSession,
    sessionModels,
    fetchSessions,
    loadSessionMessages,
    deleteSession,
    deleteSessions,
    renameSession,
    updateSessionModel,
    addSession,
    updateSession,
    updateSessionMessages,
  };
}

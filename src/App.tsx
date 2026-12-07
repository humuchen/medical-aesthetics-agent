import { useState, useEffect, useCallback } from 'react';
import { Routes, Route, useNavigate, useParams } from 'react-router-dom';
import { SidebarInset, SidebarProvider } from 'glisse';

import { SettingsProvider, useSettings } from './contexts/SettingsContext';
import { useAgents } from './hooks/useAgents';
import { useTheme } from './hooks/useTheme';
import { useAccentColor } from './hooks/useAccentColor';
import { useFontSize } from './hooks/useFontSize';
import { useSessions } from './hooks/useSessions';
import { useModels } from './hooks/useModels';
import { useChat } from './hooks/useChat';
import { PermissionMode } from './types';
import { API_PATHS } from './constants/api';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { ChatPage } from './pages/ChatPage';
import { SettingsDialog } from './components/settings/SettingsDialog';
import { AddModelDialog, ModelFormValues } from './components/AddModelDialog';
import { ToastViewport } from './components/ui/Toast';
import type { SettingsTabKey } from './components/settings/shared';

function App() {
  return (
    <SettingsProvider>
      <Routes>
        <Route path="/" element={<AppContent />} />
        <Route path="/chat/:sessionId" element={<AppContent />} />
      </Routes>
    </SettingsProvider>
  );
}

function AppContent() {
  const navigate = useNavigate();
  const { sessionId: urlSessionId } = useParams<{ sessionId: string }>();
  const { settings } = useSettings();

  // ===== UI 状态 =====
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsTabKey>('general');
  const [addModelOpen, setAddModelOpen] = useState(false);
  const [permissionMode, setPermissionMode] =
    useState<PermissionMode>('default');

  // ===== Hooks =====
  const { theme, toggleTheme } = useTheme();
  const { accentColor, setAccentColor, resetAccentColor } = useAccentColor();
  // 字体大小：挂载时应用持久化档位（写入 CSS 变量）
  useFontSize();
  const { agents, addAgent, updateAgent, deleteAgent, getAgent } = useAgents();
  const {
    models,
    customModels,
    selectedModel,
    setSelectedModel,
    fetchModels,
    persistDefaultModel
  } = useModels();
  const {
    sessions,
    setSessions,
    currentSessionId,
    setCurrentSessionId,
    currentSession,
    sessionModels,
    fetchSessions,
    deleteSession,
    deleteSessions,
    renameSession,
    updateSessionModel,
    addSession,
    updateSession,
    updateSessionMessages
  } = useSessions();

  // 聊天 Hook
  const {
    streamingSessionIds,
    inputValue,
    setInputValue,
    permissionRequest,
    sendMessage,
    editMessage,
    handleStop,
    handlePermissionAllow,
    handlePermissionDeny
  } = useChat({
    currentSession,
    currentSessionId,
    selectedModel,
    getAgent,
    addSession,
    updateSession,
    updateSessionMessages,
    updateSessionModel,
    setCurrentSessionId,
    setSessions
  });

  // 获取当前会话的 Agent（新对话页跟随账户「默认智能体」配置）
  const currentAgent = currentSession?.agentId
    ? getAgent(currentSession.agentId)
    : getAgent(settings.defaultAgentId || 'default') || getAgent('default');

  // 输入区加载状态按会话维度判断：仅当前会话正在流式输出时显示「停止」按钮，
  // 避免后台会话输出中时切换到已完成会话仍显示停止状态
  const isSessionLoading = currentSessionId
    ? streamingSessionIds.has(currentSessionId)
    : false;

  // 从 URL 同步 sessionId
  useEffect(() => {
    if (urlSessionId && urlSessionId !== currentSessionId) {
      setCurrentSessionId(urlSessionId);
    } else if (!urlSessionId && currentSessionId) {
      setCurrentSessionId(null);
    }
  }, [urlSessionId, currentSessionId, setCurrentSessionId]);

  // 当切换会话时，恢复该会话的模型选择
  useEffect(() => {
    if (currentSessionId && sessionModels[currentSessionId]) {
      setSelectedModel(sessionModels[currentSessionId]);
    } else if (currentSession) {
      setSelectedModel(currentSession.model);
    }
  }, [currentSessionId, sessionModels, currentSession, setSelectedModel]);

  // 初始加载会话列表
  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // 全局快捷键：Ctrl+, 打开设置
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === ',') {
        event.preventDefault();
        setSettingsInitialTab('general');
        setSettingsOpen(true);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // 更新当前会话的模型
  const updateCurrentSessionModel = useCallback(
    (modelId: string) => {
      setSelectedModel(modelId);
      if (currentSessionId) {
        updateSessionModel(currentSessionId, modelId);
      } else {
        // 新对话（无会话上下文）中显式选择模型 → 视为修改“默认模型”配置，立即入库
        persistDefaultModel(modelId);
      }
    },
    [
      currentSessionId,
      updateSessionModel,
      setSelectedModel,
      persistDefaultModel
    ]
  );

  // 删除会话处理
  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      const navigateTo = await deleteSession(sessionId);
      if (navigateTo) {
        navigate(navigateTo);
      }
    },
    [deleteSession, navigate]
  );

  // 批量删除会话处理
  const handleDeleteSessions = useCallback(
    async (sessionIds: string[]) => {
      const navigateTo = await deleteSessions(sessionIds);
      if (navigateTo) {
        navigate(navigateTo);
      }
    },
    [deleteSessions, navigate]
  );

  // 重命名会话处理
  const handleRenameSession = useCallback(
    (sessionId: string, title: string) => renameSession(sessionId, title),
    [renameSession]
  );

  // 侧边栏事件处理
  const handleNewChat = useCallback(() => {
    setCurrentSessionId(null);
    navigate('/');
  }, [navigate, setCurrentSessionId]);

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      setCurrentSessionId(sessionId);
      navigate(`/chat/${sessionId}`);
    },
    [navigate, setCurrentSessionId]
  );

  const handleOpenSettings = useCallback((tab?: SettingsTabKey) => {
    setSettingsInitialTab(tab || 'general');
    setSettingsOpen(true);
  }, []);

  // ===== 自定义模型 CRUD =====
  const addCustomModel = useCallback(
    async (
      model: Omit<
        import('./types').CustomModel,
        'id' | 'createdAt' | 'updatedAt'
      >
    ) => {
      const res = await fetch(API_PATHS.customModels, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: model.modelId,
          name: model.name,
          description: model.description || undefined,
          provider: model.provider,
          baseUrl: model.baseUrl,
          apiKey: model.apiKey
        })
      });
      if (res.ok) {
        fetchModels();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `添加失败 (${res.status})`);
      }
    },
    [fetchModels]
  );

  const updateCustomModel = useCallback(
    async (
      id: string,
      updates: Partial<
        Omit<import('./types').CustomModel, 'id' | 'createdAt' | 'updatedAt'>
      >
    ) => {
      const res = await fetch(`${API_PATHS.customModels}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: updates.modelId,
          name: updates.name,
          description: updates.description,
          provider: updates.provider,
          baseUrl: updates.baseUrl,
          apiKey: updates.apiKey || undefined
        })
      });
      if (res.ok) {
        fetchModels();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `更新失败 (${res.status})`);
      }
    },
    [fetchModels]
  );

  const deleteCustomModel = useCallback(
    async (id: string) => {
      const res = await fetch(`${API_PATHS.customModels}/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        fetchModels();
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `删除失败 (${res.status})`);
      }
    },
    [fetchModels]
  );

  // 统一保存入口（新增 / 编辑）
  const saveCustomModel = useCallback(
    async (values: ModelFormValues, editingId?: string) => {
      if (editingId) {
        await updateCustomModel(editingId, values);
      } else {
        await addCustomModel(values);
      }
    },
    [addCustomModel, updateCustomModel]
  );

  return (
    <SidebarProvider
      className="app-shell h-screen w-screen"
      style={{ backgroundColor: 'var(--app-bg)' }}
    >
      <div className="app-backdrop" data-glisse-backdrop aria-hidden="true" />
      <ToastViewport />

      {/* 侧边栏（glisse Sidebar：收缩 / 展开由 SidebarTrigger 与 Ctrl/⌘+B 控制） */}
      <Sidebar
        sessions={sessions}
        currentSessionId={currentSessionId}
        onNewChat={handleNewChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onDeleteSessions={handleDeleteSessions}
        onRenameSession={handleRenameSession}
        onOpenSettings={() => handleOpenSettings()}
      />

      {/* 主内容区（SidebarInset 即 <main>：交叉轴拉伸定高，
          消息列表 overflow-y-auto 在其列向主轴上自动收缩为内部滚动区，
          避免 scrollIntoView 将外层容器整体滚走） */}
      <SidebarInset
        className="app-main min-h-0"
        style={{ backgroundColor: 'var(--app-bg)' }}
      >
        {/* 顶部栏 */}
        <Header
          theme={theme}
          currentSession={currentSession}
          currentAgent={currentAgent}
          models={models}
          onToggleTheme={toggleTheme}
        />

          {/* 聊天页面 */}
          <ChatPage
            currentSession={currentSession}
            models={models}
            selectedModel={selectedModel}
            agents={agents}
            isLoading={isSessionLoading}
            inputValue={inputValue}
            permissionRequest={permissionRequest}
            permissionMode={permissionMode}
            onSendMessage={sendMessage}
            onStop={handleStop}
            onInputChange={setInputValue}
            onModelChange={updateCurrentSessionModel}
            onPermissionAllow={handlePermissionAllow}
            onPermissionDeny={handlePermissionDeny}
            onPermissionModeChange={setPermissionMode}
            onOpenAddModel={() => setAddModelOpen(true)}
            onEditMessage={editMessage}
          />

          {/* 底部免责声明（仅新对话欢迎页显示，对话中隐藏） */}
          {(!currentSession || currentSession.messages.length === 0) && (
            <p
              className="text-center text-xs py-2 flex-shrink-0"
              style={{ color: 'var(--app-text-placeholder)' }}
            >
              内容由 AI 生成，请核实重要信息
            </p>
          )}
      </SidebarInset>

      {/* 设置弹框 */}
      <SettingsDialog
        open={settingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        accentColor={accentColor}
        onAccentChange={setAccentColor}
        onAccentReset={resetAccentColor}
        agents={agents}
        onAddAgent={addAgent}
        onUpdateAgent={updateAgent}
        onDeleteAgent={deleteAgent}
        customModels={customModels}
        onSaveCustomModel={saveCustomModel}
        onDeleteCustomModel={deleteCustomModel}
        onRefreshModels={fetchModels}
      />

      {/* 添加模型弹框（供输入区模型下拉「配置自定义模型」入口） */}
      <AddModelDialog
        open={addModelOpen}
        editing={null}
        onClose={() => setAddModelOpen(false)}
        onSave={async (values) => {
          await saveCustomModel(values);
          setAddModelOpen(false);
        }}
      />
    </SidebarProvider>
  );
}

export default App;

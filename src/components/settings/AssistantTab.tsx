import { useState, useEffect, useCallback } from 'react';
import { Button, Input, Spinner } from 'glisse';
import {
  CheckCircleFilledIcon,
  CloseCircleFilledIcon,
  RefreshIcon,
  FolderOpenIcon
} from '../../utils/icons';
import { Tag } from '../ui/Tag';
import { Select } from '../ui/Select';
import { toast } from '../ui/Toast';
import { TabSection } from './shared';
import { Bot } from 'lucide-react';
import { CustomAgent } from '../../types';
import { PRESET_ICONS } from '../../constants/agent';
import { API_PATHS, EXTERNAL_URLS } from '../../constants/api';
import { useSettings } from '../../contexts/SettingsContext';

interface AssistantTabProps {
  agents: CustomAgent[];
}

type LoginMethod = 'env' | 'cli' | 'none';

interface LoginStatus {
  isLoggedIn: boolean;
  checking: boolean;
  method?: LoginMethod;
  envConfigured?: boolean;
  cliConfigured?: boolean;
  error?: string;
  apiKey?: string;
}

/** 助理设置（迁移自原「设置页 → 默认对话配置 + 登录配置」） */
export function AssistantTab({ agents }: AssistantTabProps) {
  const getIconComponent = (iconName: string) => {
    const preset = PRESET_ICONS.find((p) => p.name === iconName);
    return preset ? preset.icon : Bot;
  };

  // ===== 默认对话配置（以登录账户入库配置为准） =====
  const { settings, updateSetting, refreshIdentity } = useSettings();
  const [defaultAgentId, setDefaultAgentId] = useState('default');
  const [defaultCwd, setDefaultCwd] = useState('');

  // 服务端配置加载后同步到本地编辑态
  useEffect(() => {
    if (settings.defaultAgentId !== undefined) {
      setDefaultAgentId(settings.defaultAgentId);
    }
  }, [settings.defaultAgentId]);

  useEffect(() => {
    if (settings.defaultCwd !== undefined) {
      setDefaultCwd(settings.defaultCwd);
    }
  }, [settings.defaultCwd]);

  const handleSaveDefaultConfig = () => {
    // 修改立即入库（按登录账户隔离）
    updateSetting('defaultAgentId', defaultAgentId);
    updateSetting('defaultCwd', defaultCwd);
    toast.success('默认对话配置已保存');
  };

  // ===== 登录配置 =====
  const [loginStatus, setLoginStatus] = useState<LoginStatus>({
    isLoggedIn: false,
    checking: true
  });
  const [showEnvConfig, setShowEnvConfig] = useState(false);
  const [envConfig, setEnvConfig] = useState({
    apiKey: '',
    authToken: '',
    internetEnv: 'internal' as '' | 'internal' | 'iOA',
    baseUrl: ''
  });
  const [savingEnv, setSavingEnv] = useState(false);

  const checkLoginStatus = useCallback(async () => {
    setLoginStatus((prev) => ({ ...prev, checking: true, error: undefined }));
    try {
      const response = await fetch(API_PATHS.checkLogin);
      const data = await response.json();
      setLoginStatus({
        isLoggedIn: data.isLoggedIn,
        checking: false,
        method: data.method,
        envConfigured: data.envConfigured,
        cliConfigured: data.cliConfigured,
        error: data.error,
        apiKey: data.apiKey
      });
      // 登录态确认后重新拉取身份，个人主页/侧边栏立即展示 CLI 账户信息
      if (data.isLoggedIn) {
        await refreshIdentity();
      }
    } catch (error: any) {
      setLoginStatus({
        isLoggedIn: false,
        checking: false,
        error: error?.message || '检查登录状态失败'
      });
    }
  }, [refreshIdentity]);

  useEffect(() => {
    checkLoginStatus();
  }, [checkLoginStatus]);

  const saveEnvConfig = async () => {
    const hasAnyConfig = envConfig.apiKey.trim() || envConfig.authToken.trim();
    if (!hasAnyConfig) {
      toast.warning('请至少配置 API Key 或 Auth Token');
      return;
    }
    setSavingEnv(true);
    try {
      const response = await fetch(API_PATHS.saveEnvConfig, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: envConfig.apiKey.trim() || undefined,
          authToken: envConfig.authToken.trim() || undefined,
          internetEnv: envConfig.internetEnv || undefined,
          baseUrl: envConfig.baseUrl.trim() || undefined
        })
      });
      const data = await response.json();
      if (data.success) {
        toast.success(data.message);
        setShowEnvConfig(false);
        setEnvConfig({
          apiKey: '',
          authToken: '',
          internetEnv: '',
          baseUrl: ''
        });
        checkLoginStatus();
      } else {
        toast.error(data.error || '保存失败');
      }
    } catch (error: any) {
      toast.error(error?.message || '保存失败');
    } finally {
      setSavingEnv(false);
    }
  };

  return (
    <>
      <TabSection
        title="默认对话配置"
        description="新建对话时默认使用的智能体和工作目录"
      >
        <div className="mb-4">
          <label
            className="text-sm font-medium block mb-2"
            style={{ color: 'var(--app-text)' }}
          >
            默认智能体
          </label>
          <div className="grid grid-cols-2 gap-2 max-h-[200px] overflow-y-auto">
            {agents.map((agent) => {
              const AgentIcon = getIconComponent(agent.icon || 'Bot');
              const isSelected = agent.id === defaultAgentId;
              return (
                <div
                  key={agent.id}
                  className="p-2.5 rounded-lg cursor-pointer transition-all border-2"
                  style={{
                    borderColor: isSelected
                      ? agent.color || 'var(--app-accent)'
                      : 'transparent',
                    backgroundColor: isSelected
                      ? 'var(--app-accent-soft)'
                      : 'var(--app-component)'
                  }}
                  onClick={() => {
                    setDefaultAgentId(agent.id);
                    // 点击即入库，避免只点卡片未点「保存配置」导致选择不生效
                    updateSetting('defaultAgentId', agent.id);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                      style={{ backgroundColor: agent.color || '#0052d9' }}
                    >
                      <AgentIcon size={14} color="white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div
                        className="text-sm font-medium truncate"
                        style={{ color: 'var(--app-text)' }}
                      >
                        {agent.name}
                      </div>
                      {agent.description && (
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--app-text-placeholder)' }}
                        >
                          {agent.description}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mb-4">
          <label
            className="text-sm font-medium block mb-2"
            style={{ color: 'var(--app-text)' }}
          >
            默认工作目录{' '}
            <span style={{ color: 'var(--app-text-placeholder)' }}>(可选)</span>
          </label>
          <Input
            value={defaultCwd}
            onValueChange={(v) => setDefaultCwd(v as string)}
            placeholder="例如：C:/Users/username/projects/my-app"
            icon={<FolderOpenIcon size={16} />}
          />
          <p
            className="text-xs mt-1.5"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            指定智能体的工作目录，用于文件操作等
          </p>
        </div>

        <div className="flex justify-end">
          <Button variant="filled" onClick={handleSaveDefaultConfig}>
            保存配置
          </Button>
        </div>
      </TabSection>

      <TabSection
        title="登录配置"
        description="支持环境变量或 CodeBuddy CLI 登录"
        action={
          <Button
            variant="glass"
            className="glisse-text-button"
            size="sm"
            icon={<RefreshIcon size={14} />}
            onClick={checkLoginStatus}
            loading={loginStatus.checking}
          >
            刷新
          </Button>
        }
      >
        {/* 当前状态 */}
        <div
          className="flex items-center gap-3 mb-4 px-4 py-3 rounded-lg"
          style={{ backgroundColor: 'var(--app-surface)' }}
        >
          {loginStatus.checking ? (
            <>
              <Spinner size="sm" aria-label="正在检查登录状态" />
              <span
                className="text-sm"
                style={{ color: 'var(--app-text-muted)' }}
              >
                正在检查登录状态...
              </span>
            </>
          ) : loginStatus.isLoggedIn ? (
            <>
              <CheckCircleFilledIcon
                size="20px"
                style={{ color: 'var(--app-success)' }}
              />
              <span className="text-sm" style={{ color: 'var(--app-text)' }}>
                已登录
              </span>
              <Tag size="small" variant="outline">
                {loginStatus.method === 'env' ? '环境变量' : 'CLI'}
              </Tag>
              {loginStatus.method === 'env' && loginStatus.apiKey && (
                <span
                  className="text-sm font-mono"
                  style={{ color: 'var(--app-text-muted)' }}
                >
                  {loginStatus.apiKey}
                </span>
              )}
            </>
          ) : (
            <>
              <CloseCircleFilledIcon
                size="20px"
                style={{ color: 'var(--app-text-placeholder)' }}
              />
              <span
                className="text-sm"
                style={{ color: 'var(--app-text-muted)' }}
              >
                未登录
              </span>
            </>
          )}
        </div>

        {/* 环境变量配置 */}
        <div className="mb-4">
          <h3
            className="text-sm font-medium mb-3"
            style={{ color: 'var(--app-text-muted)' }}
          >
            方式一：环境变量
          </h3>

          {showEnvConfig ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    className="text-xs block mb-1"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    CODEBUDDY_API_KEY
                  </label>
                  <Input
                    type="password"
                    size="sm"
                    value={envConfig.apiKey}
                    onValueChange={(v) =>
                      setEnvConfig((prev) => ({ ...prev, apiKey: v as string }))
                    }
                    placeholder="API 密钥（推荐）"
                  />
                </div>
                <div>
                  <label
                    className="text-xs block mb-1"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    CODEBUDDY_AUTH_TOKEN
                  </label>
                  <Input
                    type="password"
                    size="sm"
                    value={envConfig.authToken}
                    onValueChange={(v) =>
                      setEnvConfig((prev) => ({
                        ...prev,
                        authToken: v as string
                      }))
                    }
                    placeholder="认证令牌"
                  />
                </div>
                <div>
                  <label
                    className="text-xs block mb-1"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    CODEBUDDY_INTERNET_ENVIRONMENT
                  </label>
                  <Select
                    size="sm"
                    value={envConfig.internetEnv}
                    onValueChange={(v) =>
                      setEnvConfig((prev) => ({
                        ...prev,
                        internetEnv: (v || '') as any
                      }))
                    }
                    aria-label="网络环境"
                    items={[
                      { label: '不设置', value: '' },
                      { label: 'internal', value: 'internal' },
                      { label: 'iOA', value: 'iOA' }
                    ]}
                  />
                </div>
                <div>
                  <label
                    className="text-xs block mb-1"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    CODEBUDDY_BASE_URL
                  </label>
                  <Input
                    size="sm"
                    value={envConfig.baseUrl}
                    onValueChange={(v) =>
                      setEnvConfig((prev) => ({
                        ...prev,
                        baseUrl: v as string
                      }))
                    }
                    placeholder="自定义 URL（可选）"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="filled"
                  onClick={saveEnvConfig}
                  loading={savingEnv}
                >
                  保存
                </Button>
                <Button
                  size="sm"
                  variant="glass"
                  className="glisse-text-button"
                  onClick={() => {
                    setShowEnvConfig(false);
                    setEnvConfig({
                      apiKey: '',
                      authToken: '',
                      internetEnv: '',
                      baseUrl: ''
                    });
                  }}
                >
                  取消
                </Button>
                <span
                  className="text-xs"
                  style={{ color: 'var(--app-text-placeholder)' }}
                >
                  仅当前进程有效
                </span>
              </div>
            </div>
          ) : (
            <Button
              variant="glass"
              size="sm"
              onClick={() => setShowEnvConfig(true)}
            >
              配置环境变量
            </Button>
          )}
        </div>

        {/* CLI 登录 */}
        <div>
          <h3
            className="text-sm font-medium mb-3"
            style={{ color: 'var(--app-text-muted)' }}
          >
            方式二：CodeBuddy CLI
          </h3>
          <div className="flex items-center gap-3">
            <code
              className="px-3 py-1.5 rounded text-sm"
              style={{
                backgroundColor: 'var(--app-component)',
                color: 'var(--app-text)'
              }}
            >
              codebuddy
            </code>
            <a
              href={EXTERNAL_URLS.codebuddyCliDocs}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sm hover:underline"
              style={{ color: 'var(--app-accent)' }}
            >
              查看文档
            </a>
          </div>
        </div>

        {loginStatus.error && !loginStatus.isLoggedIn && (
          <div
            className="text-xs mt-4"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            {loginStatus.error}
          </div>
        )}
      </TabSection>
    </>
  );
}

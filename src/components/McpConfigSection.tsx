import { useState, useEffect, useMemo } from 'react';
import {
  Input,
  Textarea,
  Button,
  Tooltip,
  Popconfirm,
  MessagePlugin,
  Switch,
  Tag,
  Select,
  Loading,
  Link,
} from 'tdesign-react';
import {
  AddIcon,
  EditIcon,
  DeleteIcon,
  StoreIcon,
  SearchIcon,
} from 'tdesign-icons-react';
import { Plug, Sparkles, FileCodeIcon } from 'lucide-react';
import { McpServer, McpServerType, McpMarketplaceItem } from '../types';
import { useMcpServers, McpServerInput } from '../hooks/useMcpServers';
import { EXTERNAL_URLS } from '../constants/api';

// MCP 类型选项
const MCP_TYPE_OPTIONS: Array<{ value: McpServerType; label: string; description: string }> = [
  { value: 'stdio', label: 'STDIO', description: '本地命令行进程（最常用）' },
  { value: 'sse', label: 'SSE', description: 'Server-Sent Events 远程服务' },
  { value: 'http', label: 'HTTP', description: 'HTTP/SSE 远程服务' },
];

// 解析 JSON 字符串为数组（用于回显 args）
function parseArgs(args?: string): string[] {
  if (!args) return [];
  try {
    const parsed = JSON.parse(args);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// 解析 JSON 字符串为键值对（用于回显 env/headers）
function parseRecord(json?: string): Record<string, string> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

// 将键值对数组序列化为 JSON 字符串
function recordToJson(record: Record<string, string>): string | undefined {
  const filtered: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (k.trim() && v.trim()) filtered[k.trim()] = v;
  }
  return Object.keys(filtered).length > 0 ? JSON.stringify(filtered) : undefined;
}

function arrayToJson(arr: string[]): string | undefined {
  const filtered = arr.map(s => s.trim()).filter(Boolean);
  return filtered.length > 0 ? JSON.stringify(filtered) : undefined;
}

interface FormState {
  name: string;
  description: string;
  type: McpServerType;
  command: string;
  argsText: string;          // 每行一个参数
  env: Record<string, string>;
  url: string;
  headers: Record<string, string>;
  enabled: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  type: 'stdio',
  command: '',
  argsText: '',
  env: {},
  url: '',
  headers: {},
  enabled: true,
};

export function McpConfigSection() {
  const {
    servers,
    marketplace,
    loading,
    marketplaceLoading,
    fetchServers,
    fetchMarketplace,
    addServer,
    updateServer,
    deleteServer,
    toggleServer,
    addFromMarketplace,
  } = useMcpServers();

  const [isCreating, setIsCreating] = useState(false);
  const [editingServer, setEditingServer] = useState<McpServer | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  // 市场弹窗
  const [showMarketplace, setShowMarketplace] = useState(false);
  const [marketSearch, setMarketSearch] = useState('');
  const [selectedMarketItem, setSelectedMarketItem] = useState<McpMarketplaceItem | null>(null);
  const [marketEnvInput, setMarketEnvInput] = useState<Record<string, string>>({});
  const [addingFromMarket, setAddingFromMarket] = useState(false);

  // 已添加的市场项名称集合（用于在市场列表中标记"已添加"）
  const addedNames = useMemo(() => new Set(servers.map(s => s.name)), [servers]);

  // 打开市场时加载列表
  useEffect(() => {
    if (showMarketplace && marketplace.length === 0) {
      fetchMarketplace();
    }
  }, [showMarketplace, marketplace.length, fetchMarketplace]);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingServer(null);
    setIsCreating(false);
  };

  const handleEdit = (server: McpServer) => {
    const args = parseArgs(server.args);
    const env = parseRecord(server.env);
    const headers = parseRecord(server.headers);
    setEditingServer(server);
    setForm({
      name: server.name,
      description: server.description || '',
      type: server.type,
      command: server.command || '',
      argsText: args.join('\n'),
      env,
      url: server.url || '',
      headers,
      enabled: server.enabled,
    });
    setIsCreating(true);
  };

  const buildInput = (f: FormState): McpServerInput => {
    const argsArr = f.argsText.split('\n').map(s => s.trim()).filter(Boolean);
    return {
      name: f.name.trim(),
      description: f.description.trim() || undefined,
      type: f.type,
      command: f.type === 'stdio' ? f.command.trim() : undefined,
      args: arrayToJson(argsArr),
      env: recordToJson(f.env),
      url: (f.type === 'sse' || f.type === 'http') ? f.url.trim() : undefined,
      headers: recordToJson(f.headers),
      enabled: f.enabled,
    };
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      MessagePlugin.warning('请填写名称');
      return;
    }
    if (form.type === 'stdio' && !form.command.trim()) {
      MessagePlugin.warning('stdio 类型必须填写命令');
      return;
    }
    if ((form.type === 'sse' || form.type === 'http') && !form.url.trim()) {
      MessagePlugin.warning(`${form.type.toUpperCase()} 类型必须填写 URL`);
      return;
    }

    try {
      const input = buildInput(form);
      if (editingServer) {
        await updateServer(editingServer.id, input);
        MessagePlugin.success('MCP 服务器已更新');
      } else {
        await addServer(input);
        MessagePlugin.success('MCP 服务器已添加');
      }
      resetForm();
    } catch (error: any) {
      MessagePlugin.error(error?.message || '操作失败，请重试');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteServer(id);
      MessagePlugin.success('MCP 服务器已删除');
    } catch (error: any) {
      MessagePlugin.error(error?.message || '删除失败，请重试');
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await toggleServer(id, enabled);
    } catch (error: any) {
      MessagePlugin.error(error?.message || '切换失败，请重试');
    }
  };

  // 从市场添加
  const handleSelectMarketItem = (item: McpMarketplaceItem) => {
    setSelectedMarketItem(item);
    // 初始化 env 输入框
    const envInit: Record<string, string> = {};
    (item.envKeys || []).forEach(k => { envInit[k] = ''; });
    setMarketEnvInput(envInit);
  };

  const handleAddFromMarket = async () => {
    if (!selectedMarketItem) return;
    setAddingFromMarket(true);
    try {
      // 仅收集非空的 env 值
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(marketEnvInput)) {
        if (v.trim()) env[k] = v.trim();
      }
      // 如果市场项需要 env 但用户未填，给出警告但仍允许添加（用户可后续编辑）
      const missingEnv = (selectedMarketItem.envKeys || []).filter(k => !env[k]);
      if (missingEnv.length > 0) {
        MessagePlugin.warning(`以下环境变量未填写：${missingEnv.join(', ')}（可稍后编辑补充）`);
      }
      await addFromMarketplace(selectedMarketItem, { env: Object.keys(env).length > 0 ? env : undefined });
      MessagePlugin.success(`已从市场添加：${selectedMarketItem.name}`);
      setSelectedMarketItem(null);
      setMarketEnvInput({});
      // 如果市场弹窗中还显示该名称，重新加载列表以更新"已添加"标记
      fetchServers();
    } catch (error: any) {
      MessagePlugin.error(error?.message || '从市场添加失败');
    } finally {
      setAddingFromMarket(false);
    }
  };

  // 过滤市场列表
  const filteredMarketplace = useMemo(() => {
    if (!marketSearch.trim()) return marketplace;
    const q = marketSearch.toLowerCase();
    return marketplace.filter(item =>
      item.name.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  }, [marketplace, marketSearch]);

  // 按类别分组
  const groupedMarketplace = useMemo(() => {
    const groups: Record<string, McpMarketplaceItem[]> = {};
    for (const item of filteredMarketplace) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    }
    return groups;
  }, [filteredMarketplace]);

  const enabledCount = servers.filter(s => s.enabled).length;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2
            className="text-lg font-medium"
            style={{ color: 'var(--td-text-color-primary)' }}
          >
            MCP 服务器
          </h2>
          <p className="text-sm mt-1" style={{ color: 'var(--td-text-color-secondary)' }}>
            配置 Model Context Protocol 服务器，扩展 Agent 工具能力
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Tag size="small" variant="outline" style={{ fontSize: '10px' }}>
            {enabledCount}/{servers.length} 启用
          </Tag>
        </div>
      </div>

      <div className="space-y-6">
        {/* 操作按钮 */}
        {!isCreating && (
          <div className="flex gap-2">
            <Button
              icon={<AddIcon />}
              variant="dashed"
              block
              onClick={() => {
                setForm(EMPTY_FORM);
                setEditingServer(null);
                setIsCreating(true);
              }}
            >
              手动添加 MCP 服务器
            </Button>
            <Button
              icon={<StoreIcon />}
              variant="outline"
              onClick={() => setShowMarketplace(true)}
            >
              从市场添加
            </Button>
          </div>
        )}

        {/* 创建/编辑表单 */}
        {isCreating && (
          <div
            className="p-5 rounded-xl border"
            style={{
              backgroundColor: 'var(--td-bg-color-container)',
              borderColor: 'var(--td-component-border)'
            }}
          >
            <div className="space-y-4">
              <div className="flex justify-between items-center mb-2">
                <h4 className="text-base font-medium" style={{ color: 'var(--td-text-color-primary)' }}>
                  {editingServer ? '编辑 MCP 服务器' : '添加 MCP 服务器'}
                </h4>
                <Button variant="text" onClick={resetForm}>取消</Button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                    名称 <span style={{ color: 'var(--td-error-color)' }}>*</span>
                  </label>
                  <Input
                    value={form.name}
                    onChange={(v) => setForm(prev => ({ ...prev, name: v as string }))}
                    placeholder="例如：filesystem、github"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                    类型 <span style={{ color: 'var(--td-error-color)' }}>*</span>
                  </label>
                  <Select
                    value={form.type}
                    onChange={(v) => setForm(prev => ({ ...prev, type: v as McpServerType }))}
                    style={{ width: '100%' }}
                  >
                    {MCP_TYPE_OPTIONS.map(opt => (
                      <Select.Option key={opt.value} value={opt.value} label={`${opt.label} - ${opt.description}`}>
                        <div className="flex flex-col py-1">
                          <span className="font-mono text-sm" style={{ color: 'var(--td-success-color)' }}>
                            {opt.label}
                          </span>
                          <span className="text-xs" style={{ color: 'var(--td-text-color-placeholder)' }}>
                            {opt.description}
                          </span>
                        </div>
                      </Select.Option>
                    ))}
                  </Select>
                </div>
              </div>

              <div>
                <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                  描述
                </label>
                <Input
                  value={form.description}
                  onChange={(v) => setForm(prev => ({ ...prev, description: v as string }))}
                  placeholder="可选的简短描述"
                />
              </div>

              {/* STDIO 类型字段 */}
              {form.type === 'stdio' && (
                <>
                  <div>
                    <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                      命令 <span style={{ color: 'var(--td-error-color)' }}>*</span>
                    </label>
                    <Input
                      value={form.command}
                      onChange={(v) => setForm(prev => ({ ...prev, command: v as string }))}
                      placeholder="例如：npx、node、python"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                      参数 <span style={{ color: 'var(--td-text-color-placeholder)' }}>(每行一个)</span>
                    </label>
                    <Textarea
                      value={form.argsText}
                      onChange={(v) => setForm(prev => ({ ...prev, argsText: v as string }))}
                      placeholder={'-y\n@modelcontextprotocol/server-filesystem\n/tmp/workspace'}
                      autosize={{ minRows: 3, maxRows: 6 }}
                    />
                    <p className="text-xs mt-1" style={{ color: 'var(--td-text-color-placeholder)' }}>
                      每行一个参数，自动按顺序传入
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                      环境变量 <span style={{ color: 'var(--td-text-color-placeholder)' }}>(可选)</span>
                    </label>
                    <EnvEditor
                      value={form.env}
                      onChange={(v) => setForm(prev => ({ ...prev, env: v }))}
                    />
                  </div>
                </>
              )}

              {/* SSE / HTTP 类型字段 */}
              {(form.type === 'sse' || form.type === 'http') && (
                <>
                  <div>
                    <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                      URL <span style={{ color: 'var(--td-error-color)' }}>*</span>
                    </label>
                    <Input
                      value={form.url}
                      onChange={(v) => setForm(prev => ({ ...prev, url: v as string }))}
                      placeholder="https://example.com/mcp"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium block mb-1" style={{ color: 'var(--td-text-color-secondary)' }}>
                      请求头 <span style={{ color: 'var(--td-text-color-placeholder)' }}>(可选)</span>
                    </label>
                    <EnvEditor
                      value={form.headers}
                      onChange={(v) => setForm(prev => ({ ...prev, headers: v }))}
                      keyPlaceholder="Header 名称"
                      valuePlaceholder="Header 值（如 Authorization）"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-2">
                <Switch
                  value={form.enabled}
                  onChange={(v) => setForm(prev => ({ ...prev, enabled: v as boolean }))}
                />
                <span className="text-sm" style={{ color: 'var(--td-text-color-secondary)' }}>
                  启用此 MCP 服务器
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={resetForm}>取消</Button>
                <Button theme="primary" onClick={handleSave}>
                  {editingServer ? '保存修改' : '添加'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* 已配置的 MCP 服务器列表 */}
        {loading && servers.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loading size="small" />
            <span className="ml-2 text-sm" style={{ color: 'var(--td-text-color-secondary)' }}>
              加载中...
            </span>
          </div>
        ) : servers.length > 0 ? (
          <div>
            <h4 className="text-sm font-medium mb-3" style={{ color: 'var(--td-text-color-secondary)' }}>
              已配置的服务器 ({servers.length})
            </h4>
            <div className="space-y-2">
              {servers.map(server => {
                const typeOpt = MCP_TYPE_OPTIONS.find(o => o.value === server.type);
                const argsArr = parseArgs(server.args);
                return (
                  <div
                    key={server.id}
                    className="p-3 rounded-lg"
                    style={{ backgroundColor: 'var(--td-bg-color-component)' }}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{
                          backgroundColor: server.enabled ? '#00a870' : 'var(--td-bg-color-secondarycontainer)'
                        }}
                      >
                        <Plug size={20} color={server.enabled ? 'white' : 'var(--td-text-color-placeholder)'} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium" style={{ color: 'var(--td-text-color-primary)' }}>
                            {server.name}
                          </span>
                          <Tag size="small" variant="outline" style={{ fontSize: '10px' }}>
                            {typeOpt?.label || server.type}
                          </Tag>
                          {server.source === 'marketplace' && (
                            <Tag size="small" theme="primary" variant="light" style={{ fontSize: '10px' }}>
                              市场
                            </Tag>
                          )}
                        </div>
                        <div className="text-xs truncate" style={{ color: 'var(--td-text-color-placeholder)' }}>
                          {server.type === 'stdio'
                            ? `${server.command || ''} ${argsArr.join(' ')}`
                            : server.url || ''}
                        </div>
                        {server.description && (
                          <div className="text-xs truncate mt-0.5" style={{ color: 'var(--td-text-color-placeholder)' }}>
                            {server.description}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          size="small"
                          value={server.enabled}
                          onChange={(v) => handleToggle(server.id, v as boolean)}
                        />
                        <Tooltip content="编辑">
                          <Button
                            variant="text"
                            shape="circle"
                            size="small"
                            icon={<EditIcon />}
                            onClick={() => handleEdit(server)}
                          />
                        </Tooltip>
                        <Popconfirm
                          content={`确定删除 "${server.name}" 吗？`}
                          onConfirm={() => handleDelete(server.id)}
                        >
                          <Button
                            variant="text"
                            shape="circle"
                            size="small"
                            icon={<DeleteIcon />}
                          />
                        </Popconfirm>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : !isCreating ? (
          <div
            className="p-8 rounded-lg text-center"
            style={{ backgroundColor: 'var(--td-bg-color-component)' }}
          >
            <Sparkles size={32} color="var(--td-text-color-placeholder)" className="mx-auto mb-3" />
            <p className="text-sm" style={{ color: 'var(--td-text-color-secondary)' }}>
              还没有配置 MCP 服务器
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--td-text-color-placeholder)' }}>
              手动添加或从市场选择以扩展 Agent 能力
            </p>
          </div>
        ) : null}
      </div>

      {/* 市场弹窗 */}
      {showMarketplace && (
        <MarketplaceDialog
          loading={marketplaceLoading}
          marketplace={groupedMarketplace}
          search={marketSearch}
          onSearch={setMarketSearch}
          addedNames={addedNames}
          selected={selectedMarketItem}
          onSelect={handleSelectMarketItem}
          envInput={marketEnvInput}
          onEnvChange={setMarketEnvInput}
          adding={addingFromMarket}
          onAdd={handleAddFromMarket}
          onClose={() => {
            setShowMarketplace(false);
            setSelectedMarketItem(null);
            setMarketEnvInput({});
            setMarketSearch('');
          }}
        />
      )}
    </div>
  );
}

// ============= 键值对编辑器（用于 env / headers） =============
interface EnvEditorProps {
  value: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

function EnvEditor({ value, onChange, keyPlaceholder = '变量名', valuePlaceholder = '变量值' }: EnvEditorProps) {
  const entries = Object.entries(value);

  const updateEntry = (oldKey: string, newKey: string, newValue: string) => {
    const next = { ...value };
    delete next[oldKey];
    if (newKey.trim()) next[newKey.trim()] = newValue;
    onChange(next);
  };

  const addEntry = () => {
    const next = { ...value };
    let idx = 1;
    while (next[`KEY_${idx}`]) idx++;
    next[`KEY_${idx}`] = '';
    onChange(next);
  };

  const removeEntry = (key: string) => {
    const next = { ...value };
    delete next[key];
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {entries.length === 0 && (
        <p className="text-xs" style={{ color: 'var(--td-text-color-placeholder)' }}>
          暂无配置，点击下方按钮添加
        </p>
      )}
      {entries.map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <Input
            size="small"
            value={k}
            onChange={(val) => updateEntry(k, val as string, v)}
            placeholder={keyPlaceholder}
            style={{ flex: 1 }}
          />
          <Input
            size="small"
            value={v}
            type="password"
            onChange={(val) => updateEntry(k, k, val as string)}
            placeholder={valuePlaceholder}
            style={{ flex: 1.5 }}
          />
          <Button
            size="small"
            variant="text"
            shape="circle"
            icon={<DeleteIcon />}
            onClick={() => removeEntry(k)}
          />
        </div>
      ))}
      <Button
        size="small"
        variant="dashed"
        icon={<AddIcon />}
        onClick={addEntry}
      >
        添加
      </Button>
    </div>
  );
}

// ============= 市场弹窗组件 =============
interface MarketplaceDialogProps {
  loading: boolean;
  marketplace: Record<string, McpMarketplaceItem[]>;
  search: string;
  onSearch: (v: string) => void;
  addedNames: Set<string>;
  selected: McpMarketplaceItem | null;
  onSelect: (item: McpMarketplaceItem) => void;
  envInput: Record<string, string>;
  onEnvChange: (v: Record<string, string>) => void;
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
}

function MarketplaceDialog({
  loading,
  marketplace,
  search,
  onSearch,
  addedNames,
  selected,
  onSelect,
  envInput,
  onEnvChange,
  adding,
  onAdd,
  onClose,
}: MarketplaceDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}
      onClick={onClose}
    >
      <div
        className="rounded-xl shadow-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--td-bg-color-container)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="p-4 border-b" style={{ borderColor: 'var(--td-component-border)' }}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <StoreIcon />
              <h3 className="text-lg font-medium" style={{ color: 'var(--td-text-color-primary)' }}>
                MCP 市场
              </h3>
            </div>
            <Button variant="text" shape="circle" onClick={onClose}>✕</Button>
          </div>
          <Input
            value={search}
            onChange={(v) => onSearch(v as string)}
            placeholder="搜索 MCP 服务器..."
            prefixIcon={<SearchIcon />}
          />
        </div>

        {/* 内容区：左侧列表，右侧详情 */}
        <div className="flex-1 flex overflow-hidden">
          {/* 左侧列表 */}
          <div className="flex-1 overflow-y-auto p-4">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loading size="small" />
                <span className="ml-2 text-sm" style={{ color: 'var(--td-text-color-secondary)' }}>
                  加载市场中...
                </span>
              </div>
            ) : Object.keys(marketplace).length === 0 ? (
              <div className="text-center py-12">
                <p className="text-sm" style={{ color: 'var(--td-text-color-placeholder)' }}>
                  未找到匹配的 MCP 服务器
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {Object.entries(marketplace).map(([category, items]) => (
                  <div key={category}>
                    <h4
                      className="text-xs font-medium uppercase mb-2"
                      style={{ color: 'var(--td-text-color-placeholder)' }}
                    >
                      {category}
                    </h4>
                    <div className="grid grid-cols-1 gap-2">
                      {items.map(item => {
                        const isSelected = selected?.name === item.name;
                        const isAdded = addedNames.has(item.name);
                        return (
                          <div
                            key={item.name}
                            className="p-3 rounded-lg cursor-pointer transition-all border-2"
                            style={{
                              borderColor: isSelected ? 'var(--td-brand-color)' : 'transparent',
                              backgroundColor: isSelected ? 'var(--td-brand-color-light)' : 'var(--td-bg-color-component)',
                            }}
                            onClick={() => onSelect(item)}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                                style={{ backgroundColor: 'var(--td-brand-color)' }}
                              >
                                <FileCodeIcon size={18} color="white" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-sm" style={{ color: 'var(--td-text-color-primary)' }}>
                                    {item.name}
                                  </span>
                                  {isAdded && (
                                    <Tag size="small" theme="success" variant="light" style={{ fontSize: '10px' }}>
                                      已添加
                                    </Tag>
                                  )}
                                </div>
                                <div className="text-xs truncate" style={{ color: 'var(--td-text-color-placeholder)' }}>
                                  {item.description}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 右侧详情 */}
          {selected && (
            <div
              className="w-80 border-l overflow-y-auto p-4"
              style={{ borderColor: 'var(--td-component-border)' }}
            >
              <h4 className="font-medium mb-1" style={{ color: 'var(--td-text-color-primary)' }}>
                {selected.name}
              </h4>
              <p className="text-sm mb-3" style={{ color: 'var(--td-text-color-secondary)' }}>
                {selected.description}
              </p>

              <div className="space-y-3 mb-4">
                <div>
                  <span className="text-xs font-medium" style={{ color: 'var(--td-text-color-placeholder)' }}>
                    类型
                  </span>
                  <div className="mt-1">
                    <Tag size="small" variant="outline">{selected.type.toUpperCase()}</Tag>
                  </div>
                </div>
                {selected.command && (
                  <div>
                    <span className="text-xs font-medium" style={{ color: 'var(--td-text-color-placeholder)' }}>
                      命令
                    </span>
                    <code
                      className="block mt-1 px-2 py-1.5 rounded text-xs font-mono break-all"
                      style={{ backgroundColor: 'var(--td-bg-color-component)', color: 'var(--td-text-color-primary)' }}
                    >
                      {selected.command} {(selected.args || []).join(' ')}
                    </code>
                  </div>
                )}
                {selected.url && (
                  <div>
                    <span className="text-xs font-medium" style={{ color: 'var(--td-text-color-placeholder)' }}>
                      URL
                    </span>
                    <code
                      className="block mt-1 px-2 py-1.5 rounded text-xs font-mono break-all"
                      style={{ backgroundColor: 'var(--td-bg-color-component)', color: 'var(--td-text-color-primary)' }}
                    >
                      {selected.url}
                    </code>
                  </div>
                )}
                {selected.docs && (
                  <div>
                    <Link href={selected.docs} target="_blank" theme="primary" size="small">
                      查看文档
                    </Link>
                  </div>
                )}
              </div>

              {/* 环境变量输入 */}
              {selected.envKeys && selected.envKeys.length > 0 && (
                <div className="mb-4">
                  <span className="text-xs font-medium block mb-2" style={{ color: 'var(--td-text-color-placeholder)' }}>
                    环境变量配置 <span style={{ color: 'var(--td-error-color)' }}>*</span>
                  </span>
                  <div className="space-y-2">
                    {selected.envKeys.map(key => (
                      <div key={key}>
                        <label className="text-xs block mb-1 font-mono" style={{ color: 'var(--td-text-color-secondary)' }}>
                          {key}
                        </label>
                        <Input
                          size="small"
                          type="password"
                          value={envInput[key] || ''}
                          onChange={(v) => onEnvChange({ ...envInput, [key]: v as string })}
                          placeholder={`请输入 ${key}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <Button
                theme="primary"
                block
                loading={adding}
                onClick={onAdd}
              >
                添加此服务器
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

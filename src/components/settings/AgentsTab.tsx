import { useState } from 'react';
import { Button, Input } from 'glisse';
import { Bot } from 'lucide-react';
import { Textarea } from '../ui/Textarea';
import { AddIcon, EditIcon, DeleteIcon, CheckIcon } from '../../utils/icons';
import { Tooltip } from '../ui/Tooltip';
import { Popconfirm } from '../ui/Popconfirm';
import { Select } from '../ui/Select';
import { toast } from '../ui/Toast';
import { TabSection } from './shared';
import { CustomAgent, PermissionMode } from '../../types';
import {
  PRESET_ICONS,
  PRESET_COLORS,
  PRESET_TEMPLATES
} from '../../constants/agent';
import { PERMISSION_MODES } from '../../constants/permission';

interface AgentsTabProps {
  agents: CustomAgent[];
  onAdd: (
    agent: Omit<CustomAgent, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<CustomAgent>;
  onUpdate: (
    id: string,
    updates: Partial<Omit<CustomAgent, 'id' | 'createdAt'>>
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** 智能体设置（迁移自原「设置页 → Agent 配置」） */
export function AgentsTab({
  agents,
  onAdd,
  onUpdate,
  onDelete
}: AgentsTabProps) {
  const [editingAgent, setEditingAgent] = useState<CustomAgent | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    systemPrompt: '',
    icon: 'Bot',
    color: '#0052d9',
    permissionMode: 'default' as PermissionMode
  });

  const getIconComponent = (iconName: string) => {
    const preset = PRESET_ICONS.find((p) => p.name === iconName);
    return preset ? preset.icon : Bot;
  };

  const customAgents = agents.filter((a) => a.id !== 'default');

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      systemPrompt: '',
      icon: 'Bot',
      color: '#0052d9',
      permissionMode: 'default'
    });
    setEditingAgent(null);
    setIsCreating(false);
  };

  const handleUseTemplate = (template: (typeof PRESET_TEMPLATES)[0]) => {
    setFormData({
      ...template,
      permissionMode: 'default' as PermissionMode
    });
    setEditingAgent(null);
    setIsCreating(true);
  };

  const handleEdit = (agent: CustomAgent) => {
    if (agent.id === 'default') return;
    setEditingAgent(agent);
    setFormData({
      name: agent.name,
      description: agent.description || '',
      systemPrompt: agent.systemPrompt,
      icon: agent.icon || 'Bot',
      color: agent.color || '#0052d9',
      permissionMode: agent.permissionMode || 'default'
    });
    setIsCreating(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim() || !formData.systemPrompt.trim()) {
      toast.warning('请填写名称和系统提示词');
      return;
    }
    try {
      if (editingAgent) {
        await onUpdate(editingAgent.id, formData);
        toast.success('智能体已更新');
      } else {
        await onAdd(formData);
        toast.success('智能体已创建');
      }
      resetForm();
    } catch (error: any) {
      toast.error(error?.message || '操作失败，请重试');
    }
  };

  return (
    <TabSection
      title="智能体"
      description="创建和管理自定义智能体（Assistant 的行为定义）"
    >
      {isCreating ? (
        <div
          className="p-5 rounded-xl border"
          style={{
            backgroundColor: 'var(--app-surface)',
            borderColor: 'var(--app-border)'
          }}
        >
          <div className="flex justify-between items-center mb-4">
            <h4
              className="text-[15px] font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              {editingAgent ? '编辑智能体' : '创建新智能体'}
            </h4>
          </div>

          <div className="space-y-4">
            <div>
              <label
                className="text-sm font-medium block mb-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                名称 <span style={{ color: 'var(--app-danger)' }}>*</span>
              </label>
              <Input
                value={formData.name}
                onValueChange={(v) =>
                  setFormData((prev) => ({ ...prev, name: v as string }))
                }
                placeholder="例如：代码助手"
              />
            </div>

            <div>
              <label
                className="text-sm font-medium block mb-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                描述
              </label>
              <Input
                value={formData.description}
                onValueChange={(v) =>
                  setFormData((prev) => ({ ...prev, description: v as string }))
                }
                placeholder="简短描述这个智能体的用途"
              />
            </div>

            <div>
              <label
                className="text-sm font-medium block mb-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                图标和颜色
              </label>
              <div className="flex gap-4 flex-wrap">
                <div className="flex gap-2">
                  {PRESET_ICONS.map(({ name, icon: Icon }) => (
                    <button
                      key={name}
                      type="button"
                      className="w-9 h-9 rounded-lg flex items-center justify-center transition-all border-2"
                      style={{
                        backgroundColor:
                          formData.icon === name
                            ? formData.color
                            : 'transparent',
                        color:
                          formData.icon === name
                            ? 'white'
                            : 'var(--app-text-muted)',
                        borderColor:
                          formData.icon === name
                            ? formData.color
                            : 'var(--app-border)'
                      }}
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, icon: name }))
                      }
                    >
                      <Icon size={18} />
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5 items-center">
                  {PRESET_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="w-7 h-7 rounded-full flex items-center justify-center transition-transform hover:scale-110"
                      style={{ backgroundColor: color }}
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, color }))
                      }
                    >
                      {formData.color === color && (
                        <CheckIcon style={{ color: 'white' }} size="14px" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label
                className="text-sm font-medium block mb-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                权限模式
              </label>
              <Select
                value={formData.permissionMode}
                onValueChange={(v) =>
                  setFormData((prev) => ({
                    ...prev,
                    permissionMode: v as PermissionMode
                  }))
                }
                style={{ width: '100%' }}
                aria-label="权限模式"
                items={PERMISSION_MODES.map((mode) => ({
                  value: mode.value,
                  label: `${mode.label} — ${mode.description}`
                }))}
              />
            </div>

            <div>
              <label
                className="text-sm font-medium block mb-1"
                style={{ color: 'var(--app-text-muted)' }}
              >
                系统提示词 <span style={{ color: 'var(--app-danger)' }}>*</span>
              </label>
              <Textarea
                value={formData.systemPrompt}
                onValueChange={(v) =>
                  setFormData((prev) => ({
                    ...prev,
                    systemPrompt: v as string
                  }))
                }
                placeholder="定义智能体的行为和能力..."
                autosize={{ minRows: 4, maxRows: 8 }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="glass" onClick={resetForm}>
              取消
            </Button>
            <Button variant="filled" onClick={handleSave}>
              {editingAgent ? '保存修改' : '创建智能体'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* 快速模板 */}
          <h4
            className="text-sm font-medium mb-3"
            style={{ color: 'var(--app-text-muted)' }}
          >
            快速创建
          </h4>
          <div className="grid grid-cols-2 gap-3 mb-4">
            {PRESET_TEMPLATES.map((template) => {
              const Icon = getIconComponent(template.icon);
              return (
                <div
                  key={template.name}
                  className="p-3 rounded-lg cursor-pointer transition-all hover:shadow-md"
                  style={{ backgroundColor: 'var(--app-component)' }}
                  onClick={() => handleUseTemplate(template)}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                      style={{ backgroundColor: template.color }}
                    >
                      <Icon size={20} color="white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div
                        className="font-medium truncate"
                        style={{ color: 'var(--app-text)' }}
                      >
                        {template.name}
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{ color: 'var(--app-text-placeholder)' }}
                      >
                        {template.description}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <Button
            icon={<AddIcon size={16} />}
            variant="glass"
            style={{ width: '100%', marginBottom: 16 }}
            onClick={() => setIsCreating(true)}
          >
            从头创建智能体
          </Button>

          {/* 已有智能体列表 */}
          {customAgents.length > 0 && (
            <>
              <h4
                className="text-sm font-medium mb-3"
                style={{ color: 'var(--app-text-muted)' }}
              >
                我的智能体 ({customAgents.length})
              </h4>
              <div className="space-y-2">
                {customAgents.map((agent) => {
                  const Icon = getIconComponent(agent.icon || 'Bot');
                  return (
                    <div
                      key={agent.id}
                      className="p-3 rounded-lg"
                      style={{ backgroundColor: 'var(--app-component)' }}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: agent.color || '#0052d9' }}
                        >
                          <Icon size={20} color="white" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div
                            className="font-medium"
                            style={{ color: 'var(--app-text)' }}
                          >
                            {agent.name}
                          </div>
                          <div
                            className="text-xs truncate"
                            style={{ color: 'var(--app-text-placeholder)' }}
                          >
                            {agent.description ||
                              agent.systemPrompt.slice(0, 50) + '...'}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Tooltip content="编辑">
                            <Button
                              variant="glass"
                              className="glisse-text-button"
                              size="sm"
                              icon={<EditIcon />}
                              onClick={() => handleEdit(agent)}
                            />
                          </Tooltip>
                          <Popconfirm
                            content="确定删除这个智能体吗？"
                            onConfirm={() => {
                              onDelete(agent.id)
                                .then(() => toast.success('智能体已删除'))
                                .catch((error: any) =>
                                  toast.error(
                                    error?.message || '删除失败，请重试'
                                  )
                                );
                            }}
                          >
                            <Button
                              variant="glass"
                              className="glisse-text-button"
                              size="sm"
                              icon={<DeleteIcon />}
                            />
                          </Popconfirm>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </TabSection>
  );
}

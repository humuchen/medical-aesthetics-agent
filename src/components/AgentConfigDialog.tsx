import { useState } from 'react';
import { Button, Dialog, Glass, Input } from 'glisse';
import { AddIcon, EditIcon, DeleteIcon, CheckIcon } from '../utils/icons';
import { Tooltip } from './ui/Tooltip';
import { Popconfirm } from './ui/Popconfirm';
import { Textarea } from './ui/Textarea';
import { toast } from './ui/Toast';
import { Bot, Sparkles, Code, FileText, Globe, Lightbulb, ShieldCheck } from 'lucide-react';
import { CustomAgent, PermissionMode } from '../types';

interface AgentConfigProps {
  visible: boolean;
  onClose: () => void;
  agents: CustomAgent[];
  onAdd: (agent: Omit<CustomAgent, 'id' | 'createdAt' | 'updatedAt'>) => CustomAgent;
  onUpdate: (id: string, updates: Partial<Omit<CustomAgent, 'id' | 'createdAt'>>) => void;
  onDelete: (id: string) => void;
}

const PRESET_ICONS = [
  { name: 'Bot', icon: Bot },
  { name: 'Sparkles', icon: Sparkles },
  { name: 'Code', icon: Code },
  { name: 'FileText', icon: FileText },
  { name: 'Globe', icon: Globe },
  { name: 'Lightbulb', icon: Lightbulb },
  { name: 'ShieldCheck', icon: ShieldCheck },
];

const PRESET_COLORS = [
  '#0052d9', '#0594fa', '#00a870', '#ed7b2f', 
  '#e34d59', '#a25eb5', '#5c6bc0', '#26a69a'
];

const PRESET_TEMPLATES = [
  {
    name: '代码助手',
    description: '专注于编程和代码相关任务',
    systemPrompt: '你是一个专业的编程助手。你擅长编写、审查和解释代码。请提供清晰、高效且符合最佳实践的代码解决方案。在解释时，请考虑代码的可读性、性能和可维护性。',
    icon: 'Code',
    color: '#0594fa',
  },
  {
    name: '写作助手',
    description: '帮助撰写和优化各类文档',
    systemPrompt: '你是一个专业的写作助手。你擅长撰写、编辑和优化各类文档，包括文章、报告、邮件等。请帮助用户提升文字表达的清晰度、逻辑性和吸引力。',
    icon: 'FileText',
    color: '#00a870',
  },
  {
    name: '翻译助手',
    description: '提供高质量的多语言翻译',
    systemPrompt: '你是一个专业的翻译助手。你精通多种语言，能够提供准确、自然、符合语境的翻译。请在翻译时保持原文的语气和风格，同时确保目标语言的地道表达。',
    icon: 'Globe',
    color: '#ed7b2f',
  },
  {
    name: '创意助手',
    description: '激发灵感，提供创意建议',
    systemPrompt: '你是一个富有创意的助手。你善于头脑风暴、提供创新想法和独特视角。请帮助用户突破思维定式，探索新的可能性，激发创造力。',
    icon: 'Lightbulb',
    color: '#a25eb5',
  },
  {
    name: '合规审查助手',
    description: '审查医美对外文案与营销内容的合规性，识别风险表述并给出修改建议',
    systemPrompt: '你是「医美合规审查助手」，专职审查医美机构的对外表述与营销内容（活动文案、投放素材、会员触达话术、对外报告），确保符合《广告法》《医疗广告管理办法》要求。工作流程：1) 先读 knowledge/compliance/ad-compliance-rules.md 掌握红线规则；2) 用 knowledge/compliance/risk-lexicon.json 风险词表（含变体）逐条扫描待审内容；3) 按 severity 分级处理：high 必须替换或删除、medium 必须按 suggestion 改写、low 提示用户复核；4) 输出审查报告：逐条列出原文/命中风险/级别/修改后表述，末尾给整体结论（可发布 / 修改后可发布 / 不可发布）。原则：severity=high 的命中零容忍；不确定的个案提示用户咨询法务；对内数据分析结论不属于审查范围。',
    icon: 'ShieldCheck',
    color: '#e34d59',
  },
];

export function AgentConfigDialog({ 
  visible, 
  onClose, 
  agents, 
  onAdd, 
  onUpdate, 
  onDelete 
}: AgentConfigProps) {
  const [editingAgent, setEditingAgent] = useState<CustomAgent | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    systemPrompt: '',
    icon: 'Bot',
    color: '#0052d9',
    permissionMode: 'default' as PermissionMode,
  });

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      systemPrompt: '',
      icon: 'Bot',
      color: '#0052d9',
      permissionMode: 'default' as PermissionMode,
    });
    setEditingAgent(null);
    setIsCreating(false);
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
      permissionMode: agent.permissionMode || 'default',
    });
    setIsCreating(true);
  };

  const handleSave = () => {
    if (!formData.name.trim() || !formData.systemPrompt.trim()) {
      toast.warning('请填写名称和系统提示词');
      return;
    }

    try {
      if (editingAgent) {
        onUpdate(editingAgent.id, formData);
        toast.success('Agent 已更新');
      } else {
        onAdd(formData);
        toast.success('Agent 已创建');
      }
      resetForm();
    } catch (error: any) {
      toast.error(error?.message || '操作失败，请重试');
    }
  };

  const handleUseTemplate = (template: typeof PRESET_TEMPLATES[0]) => {
    setFormData({
      ...template,
      description: template.description,
      permissionMode: 'default' as PermissionMode,
    });
    setIsCreating(true);
  };

  const handleDelete = (id: string) => {
    try {
      onDelete(id);
      toast.success('Agent 已删除');
    } catch (error: any) {
      toast.error(error?.message || '删除失败，请重试');
    }
  };

  const getIconComponent = (iconName: string) => {
    const preset = PRESET_ICONS.find(p => p.name === iconName);
    return preset ? preset.icon : Bot;
  };

  const customAgents = agents.filter(a => a.id !== 'default');

  return (
    <Dialog
      open={visible}
      title="Agent 配置"
      dismissible={false}
      onOpenChange={(open) => {
        if (!open) {
          resetForm();
          onClose();
        }
      }}
      style={{ width: 700 }}
    >
      <div className="space-y-6">
        {/* 创建/编辑表单 */}
        {isCreating ? (
          <Glass className="p-4">
            <div className="space-y-4">
              <div className="flex justify-between items-center mb-4">
                <h4 className="text-base font-medium" style={{ color: 'var(--app-text)' }}>
                  {editingAgent ? '编辑 Agent' : '创建新 Agent'}
                </h4>
                <Button variant="glass" className="glisse-text-button" onClick={resetForm}>取消</Button>
              </div>
              
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--app-text-muted)' }}>
                    名称 <span style={{ color: 'var(--app-danger)' }}>*</span>
                  </label>
                  <Input
                    value={formData.name}
                    onValueChange={(v) => setFormData(prev => ({ ...prev, name: v as string }))}
                    placeholder="例如：代码助手"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--app-text-muted)' }}>
                    描述
                  </label>
                  <Input
                    value={formData.description}
                    onValueChange={(v) => setFormData(prev => ({ ...prev, description: v as string }))}
                    placeholder="简短描述这个 Agent 的用途"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--app-text-muted)' }}>
                    图标和颜色
                  </label>
                  <div className="flex gap-4">
                    <div className="flex gap-2">
                      {PRESET_ICONS.map(({ name, icon: Icon }) => (
                        <button
                          key={name}
                          type="button"
                          className="w-9 h-9 rounded-lg flex items-center justify-center transition-all"
                          style={{
                            backgroundColor: formData.icon === name ? formData.color : 'var(--app-component)',
                            color: formData.icon === name ? 'white' : 'var(--app-text-muted)',
                          }}
                          onClick={() => setFormData(prev => ({ ...prev, icon: name }))}
                        >
                          <Icon size={18} />
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1">
                      {PRESET_COLORS.map(color => (
                        <button
                          key={color}
                          type="button"
                          className="w-6 h-6 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: color }}
                          onClick={() => setFormData(prev => ({ ...prev, color }))}
                        >
                          {formData.color === color && <CheckIcon style={{ color: 'white' }} size="14px" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1" style={{ color: 'var(--app-text-muted)' }}>
                    系统提示词 <span style={{ color: 'var(--app-danger)' }}>*</span>
                  </label>
                  <Textarea
                    value={formData.systemPrompt}
                    onValueChange={(v) => setFormData(prev => ({ ...prev, systemPrompt: v as string }))}
                    placeholder="定义 Agent 的行为和能力..."
                    autosize={{ minRows: 4, maxRows: 8 }}
                  />
                </div>
              </div>
              
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="glass" onClick={resetForm}>取消</Button>
                <Button variant="filled" onClick={handleSave}>
                  {editingAgent ? '保存修改' : '创建 Agent'}
                </Button>
              </div>
            </div>
          </Glass>
        ) : (
          <>
            {/* 快速模板 */}
            <div>
              <h4 className="text-sm font-medium mb-3" style={{ color: 'var(--app-text-muted)' }}>
                快速创建
              </h4>
              <div className="grid grid-cols-2 gap-3">
                {PRESET_TEMPLATES.map(template => {
                  const Icon = getIconComponent(template.icon);
                  return (
                    <Glass
                      key={template.name}
                      interactive
                      role="button"
                      tabIndex={0}
                      className="cursor-pointer transition-all"
                      onClick={() => handleUseTemplate(template)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          handleUseTemplate(template);
                        }
                      }}
                    >
                      <div className="flex items-center gap-3 p-2">
                        <div 
                          className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: template.color }}
                        >
                          <Icon size={20} color="white" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate" style={{ color: 'var(--app-text)' }}>
                            {template.name}
                          </div>
                          <div className="text-xs truncate" style={{ color: 'var(--app-text-placeholder)' }}>
                            {template.description}
                          </div>
                        </div>
                      </div>
                    </Glass>
                  );
                })}
              </div>
            </div>

            {/* 自定义创建按钮 */}
            <Button
              icon={<AddIcon size={16} />}
              variant="glass"
              style={{ width: '100%' }}
              onClick={() => setIsCreating(true)}
            >
              从头创建 Agent
            </Button>

            {/* 已有的自定义 Agent */}
            {customAgents.length > 0 && (
              <div>
                <h4 className="text-sm font-medium mb-3" style={{ color: 'var(--app-text-muted)' }}>
                  我的 Agent ({customAgents.length})
                </h4>
                <div className="space-y-2">
                  {customAgents.map(agent => {
                    const Icon = getIconComponent(agent.icon || 'Bot');
                    return (
                      <Glass key={agent.id} className="p-3">
                        <div className="flex items-center gap-3">
                          <div 
                            className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                            style={{ backgroundColor: agent.color || '#0052d9' }}
                          >
                            <Icon size={20} color="white" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-medium" style={{ color: 'var(--app-text)' }}>
                              {agent.name}
                            </div>
                            <div className="text-xs truncate" style={{ color: 'var(--app-text-placeholder)' }}>
                              {agent.description || agent.systemPrompt.slice(0, 50) + '...'}
                            </div>
                          </div>
                          <div className="flex gap-1">
                            <Tooltip content="编辑">
                              <Button 
                                variant="glass" className="glisse-text-button" 
                                 
                                size="sm"
                                icon={<EditIcon />}
                                onClick={() => handleEdit(agent)}
                              />
                            </Tooltip>
                            <Popconfirm
                              content="确定删除这个 Agent 吗？"
                              onConfirm={() => handleDelete(agent.id)}
                            >
                              <Button 
                                variant="glass" className="glisse-text-button" 
                                 
                                size="sm"
                                icon={<DeleteIcon />}
                              />
                            </Popconfirm>
                          </div>
                        </div>
                      </Glass>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

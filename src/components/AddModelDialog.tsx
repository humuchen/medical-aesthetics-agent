import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { Modal, Button, Input } from 'glisse';
import { ExternalLink, Eye, EyeOff } from 'lucide-react';
import { Select } from './ui/Select';
import { toast } from './ui/Toast';
import { MODEL_PROVIDERS, DEFAULT_BASE_URL } from '../constants/model';
import { CustomModel } from '../types';

export interface ModelFormValues {
  provider: string;
  baseUrl: string;
  modelId: string;
  name: string;
  description: string;
  apiKey: string;
}

interface AddModelDialogProps {
  open: boolean;
  /** 编辑时传入已有模型，新增时传 null */
  editing: CustomModel | null;
  onClose: () => void;
  onSave: (values: ModelFormValues, editingId?: string) => Promise<void>;
}

const FIELD_LABEL_STYLE: CSSProperties = { color: 'var(--app-text)' };

/**
 * 添加模型弹框
 * 使用 glisse Modal 承载，表单控件为 glisse Input / Select：
 * 供应商（OpenAI 兼容协议 API）/ API Key + 测试连接 / 模型名称等，
 * 内容沿用原「设置 → 自定义模型」表单
 */
export function AddModelDialog({
  open,
  editing,
  onClose,
  onSave
}: AddModelDialogProps) {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState<ModelFormValues>({
    provider: 'openai',
    baseUrl: DEFAULT_BASE_URL,
    modelId: '',
    name: '',
    description: '',
    apiKey: ''
  });

  // 打开时初始化表单
  useEffect(() => {
    if (!open) return;
    setShowKey(false);
    setTesting(false);
    setSaving(false);
    if (editing) {
      setFormData({
        provider: editing.provider,
        baseUrl: editing.baseUrl,
        modelId: editing.modelId,
        name: editing.name,
        description: editing.description || '',
        apiKey: '' // 不回显脱敏的 key，留空表示不修改
      });
    } else {
      setFormData({
        provider: 'openai',
        baseUrl: DEFAULT_BASE_URL,
        modelId: '',
        name: '',
        description: '',
        apiKey: ''
      });
    }
  }, [open, editing]);

  const handleProviderChange = (provider: string) => {
    const preset = MODEL_PROVIDERS.find((p) => p.value === provider);
    setFormData((prev) => ({
      ...prev,
      provider,
      baseUrl: preset?.baseUrl || prev.baseUrl
    }));
  };

  // 测试连接（原型演示：模拟请求）
  const handleTestConnection = async () => {
    if (!formData.baseUrl.trim() || !formData.apiKey.trim()) {
      toast.warning('请先填写 Base URL 和 API Key');
      return;
    }
    setTesting(true);
    await new Promise((resolve) => setTimeout(resolve, 900));
    setTesting(false);
    toast.success('连接成功（原型演示，未发起真实请求）');
  };

  const handleSave = async () => {
    if (
      !formData.modelId.trim() ||
      !formData.name.trim() ||
      !formData.baseUrl.trim()
    ) {
      toast.warning('请填写模型 ID、名称和 Base URL');
      return;
    }
    if (!editing && !formData.apiKey.trim()) {
      toast.warning('新增模型请填写 API Key');
      return;
    }
    setSaving(true);
    try {
      await onSave(formData, editing?.id);
      // 保存成功后由调用方关闭
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={editing ? '编辑自定义模型' : '添加模型'}
      closeButton
      size="md"
      footer={
        <>
          <Button variant="glass" onClick={onClose}>
            取消
          </Button>
          <Button variant="filled" onClick={handleSave} loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <div className="p-5 space-y-4">
        {/* 供应商 */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              className="text-[13px] font-medium"
              style={FIELD_LABEL_STYLE}
            >
              供应商（仅支持 OpenAI 兼容协议 API）
            </label>
            <a
              href="https://platform.openai.com/docs/api-reference"
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-1 text-xs hover:underline"
              style={{ color: 'var(--app-accent)' }}
            >
              查看文档
              <ExternalLink size={12} />
            </a>
          </div>
          <Select
            style={{ width: '100%' }}
            value={formData.provider}
            onValueChange={handleProviderChange}
            aria-label="模型提供商"
            items={MODEL_PROVIDERS.map((provider) => ({
              value: provider.value,
              label: provider.label
            }))}
          />
        </div>

        {/* Base URL */}
        <div>
          <label
            className="text-[13px] font-medium block mb-1.5"
            style={FIELD_LABEL_STYLE}
          >
            Base URL <span style={{ color: 'var(--app-danger)' }}>*</span>
          </label>
          <Input
            style={{ width: '100%' }}
            value={formData.baseUrl}
            onValueChange={(v) =>
              setFormData((prev) => ({ ...prev, baseUrl: v }))
            }
            placeholder={DEFAULT_BASE_URL}
          />
        </div>

        {/* API Key + 测试连接 */}
        <div>
          <label
            className="text-[13px] font-medium block mb-1.5"
            style={FIELD_LABEL_STYLE}
          >
            API Key{' '}
            {!editing && <span style={{ color: 'var(--app-danger)' }}>*</span>}
          </label>
          <div className="flex gap-2">
            <Input
              className="flex-1"
              type={showKey ? 'text' : 'password'}
              value={formData.apiKey}
              onValueChange={(v) =>
                setFormData((prev) => ({ ...prev, apiKey: v }))
              }
              placeholder={editing ? '留空则不修改' : '输入你的 API Key'}
              trailing={
                <Button
                  variant="glass"
                  className="glisse-text-button"
                  size="sm"
                  icon={showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  onClick={() => setShowKey(!showKey)}
                />
              }
            />
            <Button
              variant="glass"
              onClick={handleTestConnection}
              loading={testing}
            >
              测试连接
            </Button>
          </div>
        </div>

        {/* 模型名称（显示名称） */}
        <div>
          <label
            className="text-[13px] font-medium block mb-1.5"
            style={FIELD_LABEL_STYLE}
          >
            模型名称 <span style={{ color: 'var(--app-danger)' }}>*</span>
          </label>
          <Input
            style={{ width: '100%' }}
            value={formData.name}
            onValueChange={(v) => setFormData((prev) => ({ ...prev, name: v }))}
            placeholder="例如：GPT-4o、DeepSeek Chat"
          />
        </div>

        {/* 模型 ID */}
        <div>
          <label
            className="text-[13px] font-medium block mb-1.5"
            style={FIELD_LABEL_STYLE}
          >
            模型 ID <span style={{ color: 'var(--app-danger)' }}>*</span>
          </label>
          <Input
            style={{ width: '100%' }}
            value={formData.modelId}
            onValueChange={(v) =>
              setFormData((prev) => ({ ...prev, modelId: v }))
            }
            placeholder="例如：gpt-4o、deepseek-chat"
          />
        </div>

        {/* 描述 */}
        <div>
          <label
            className="text-[13px] font-medium block mb-1.5"
            style={FIELD_LABEL_STYLE}
          >
            描述
          </label>
          <Input
            style={{ width: '100%' }}
            value={formData.description}
            onValueChange={(v) =>
              setFormData((prev) => ({ ...prev, description: v }))
            }
            placeholder="可选的模型描述"
          />
        </div>
      </div>
    </Modal>
  );
}

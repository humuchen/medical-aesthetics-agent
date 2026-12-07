import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { Modal, Button, Input, Sheet } from 'glisse';
import { ExternalLink, Eye, EyeOff } from 'lucide-react';
import { Select } from './ui/Select';
import { toast } from './ui/Toast';
import { MODEL_PROVIDERS, DEFAULT_BASE_URL } from '../constants/model';
import { API_PATHS } from '../constants/api';
import { CustomModel } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';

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
        apiKey: editing.apiKey || '' // 反显脱敏 Key（如 sk-xxx****xxxx），未修改则沿用已存密钥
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

  // 测试连接：经服务端真实请求 OpenAI 兼容 API（浏览器直连外部 API 会有 CORS 限制）
  const handleTestConnection = async () => {
    const key = formData.apiKey.trim();
    // 编辑模式下 Key 为空或仍是回显的脱敏值 → 由服务端取已存密钥测试
    const useStoredKey = !!editing && (!key || key === (editing.apiKey || '').trim());
    if (!formData.baseUrl.trim()) {
      toast.warning('请先填写 Base URL');
      return;
    }
    if (!key && !useStoredKey) {
      toast.warning('请先填写 API Key');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch(API_PATHS.customModelsTest, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: formData.baseUrl.trim(),
          apiKey: useStoredKey ? '' : key,
          // 填了模型 ID 时顺带验证模型可用性
          modelId: formData.modelId.trim(),
          // 编辑模式沿用已存密钥时由服务端按 ID 取值
          existingId: editing?.id
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || `测试连接失败 (${res.status})`);
        return;
      }
      toast.success(
        `${data.message || '连接成功'}（耗时 ${Math.round(
          data.latencyMs || 0
        )}ms）`
      );
    } catch (e: any) {
      const reason = e?.message ? `（${e.message}）` : '';
      toast.error(`测试连接失败：无法访问服务端${reason}`);
    } finally {
      setTesting(false);
    }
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
      // 编辑模式下未修改的脱敏 Key 提交空值，服务端将沿用已存密钥
      const key = formData.apiKey.trim();
      const keyUnchanged =
        !!editing && (!key || key === (editing.apiKey || '').trim());
      await onSave(
        keyUnchanged ? { ...formData, apiKey: '' } : formData,
        editing?.id
      );
      // 保存成功后由调用方关闭
    } finally {
      setSaving(false);
    }
  };

  const isMobile = useIsMobile();

  // 表单主体（桌面 Modal 与移动端 Sheet 共用）
  const formBody = (
    <>
        {/* 供应商 */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              className="text-[13px] font-medium min-w-0"
              style={FIELD_LABEL_STYLE}
            >
              供应商（仅支持 OpenAI 兼容协议 API）
            </label>
            <a
              href="https://platform.openai.com/docs/api-reference"
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-1 text-xs hover:underline flex-shrink-0 whitespace-nowrap"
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
              // 回显的脱敏 Key（含 ****）本身无敏感信息，明文展示；新输入的真实 Key 用掩码
              type={showKey || formData.apiKey.includes('****') ? 'text' : 'password'}
              value={formData.apiKey}
              onValueChange={(v) =>
                setFormData((prev) => ({ ...prev, apiKey: v }))
              }
              placeholder={editing ? '已回显脱敏 Key，输入新值可替换' : '输入你的 API Key'}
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
              className="flex-shrink-0"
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
    </>
  );

  // 移动端：底部抽屉（Sheet）承载；桌面端仍为居中 Modal
  if (isMobile) {
    return (
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={editing ? '编辑自定义模型' : '添加模型'}
        handle
        closeButton
        dismissible={false}
        aria-label={editing ? '编辑自定义模型' : '添加模型'}
      >
        <div className="space-y-4 pb-4">{formBody}</div>
        <div className="flex justify-end gap-2 pb-2">
          <Button variant="glass" onClick={onClose}>
            取消
          </Button>
          <Button variant="filled" onClick={handleSave} loading={saving}>
            保存
          </Button>
        </div>
      </Sheet>
    );
  }

  return (
    <Modal
      open={open}
      dismissible={false}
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
      <div className="p-5 space-y-4">{formBody}</div>
    </Modal>
  );
}

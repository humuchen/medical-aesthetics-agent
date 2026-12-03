import { useEffect, useMemo, useState } from 'react';
import { Button, Combobox, Dialog } from 'glisse';
import { CustomAgent, Model } from '../types';

interface NewChatDialogProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (agentId: string, model: string, cwd?: string) => void;
  agents: CustomAgent[];
  models: Model[];
  defaultModel: string;
  defaultAgentId?: string;
  defaultCwd?: string;
}

export function NewChatDialog({
  visible,
  onClose,
  onConfirm,
  models,
  defaultModel,
  defaultAgentId = 'default',
  defaultCwd,
}: NewChatDialogProps) {
  const [selectedModel, setSelectedModel] = useState(defaultModel);

  const effectiveModel = useMemo(() => {
    if (models.length === 0) return '';
    if (selectedModel && models.some((model) => model.modelId === selectedModel)) {
      return selectedModel;
    }
    if (defaultModel && models.some((model) => model.modelId === defaultModel)) {
      return defaultModel;
    }
    return models[0]?.modelId || '';
  }, [selectedModel, defaultModel, models]);

  useEffect(() => {
    if (models.length === 0) return;
    if (!selectedModel || !models.some((model) => model.modelId === selectedModel)) {
      const validModel =
        defaultModel && models.some((model) => model.modelId === defaultModel)
          ? defaultModel
          : models[0]?.modelId || '';
      setSelectedModel(validModel);
    }
  }, [defaultModel, models, selectedModel]);

  const modelItems = useMemo(
    () => models.map((model) => ({ value: model.modelId, label: model.name })),
    [models],
  );

  const handleConfirm = () => {
    onConfirm(defaultAgentId, effectiveModel, defaultCwd || undefined);
    setSelectedModel(effectiveModel);
  };

  const handleClose = () => {
    setSelectedModel(effectiveModel);
    onClose();
  };

  return (
    <Dialog
      open={visible}
      title="新建对话"
      actions={
        <>
          <Button onClick={handleClose}>取消</Button>
          <Button variant="filled" onClick={handleConfirm} disabled={!effectiveModel}>
            开始对话
          </Button>
        </>
      }
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      style={{ width: 500 }}
    >
      <div className="space-y-5 py-2">
        <div>
          <label
            className="block text-sm font-medium mb-2"
            style={{ color: 'var(--app-text)' }}
          >
            选择模型
          </label>
          <Combobox
            items={modelItems}
            value={effectiveModel || null}
            placeholder="选择模型"
            style={{ width: '100%' }}
            empty="无匹配模型"
            readOnly
            aria-label="选择模型"
            onValueChange={(value) => value && setSelectedModel(value)}
          />
        </div>

        <p className="text-xs" style={{ color: 'var(--app-text-placeholder)' }}>
          Agent 和工作目录请在「设置 → 默认对话配置」中修改
        </p>
      </div>
    </Dialog>
  );
}

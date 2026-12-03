import { useState } from 'react';
import { Button } from 'glisse';
import { Sparkles, RefreshCw } from 'lucide-react';
import { EditIcon, DeleteIcon } from '../../utils/icons';
import { Tooltip } from '../ui/Tooltip';
import { Popconfirm } from '../ui/Popconfirm';
import { Tag } from '../ui/Tag';
import { toast } from '../ui/Toast';
import { TabSection } from './shared';
import { AddModelDialog, ModelFormValues } from '../AddModelDialog';
import { CustomModel } from '../../types';
import { MODEL_PROVIDERS } from '../../constants/model';

interface ModelsTabProps {
  customModels: CustomModel[];
  onSaveCustomModel: (
    values: ModelFormValues,
    editingId?: string
  ) => Promise<void>;
  onDeleteCustomModel: (id: string) => void;
  onRefreshModels: () => void;
}

/** 模型设置（迁移自原「设置页 → 自定义模型」，添加模型改为弹框 · 图7） */
export function ModelsTab({
  customModels,
  onSaveCustomModel,
  onDeleteCustomModel,
  onRefreshModels
}: ModelsTabProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<CustomModel | null>(null);

  const openCreate = () => {
    setEditingModel(null);
    setDialogOpen(true);
  };

  const openEdit = (model: CustomModel) => {
    setEditingModel(model);
    setDialogOpen(true);
  };

  const handleSave = async (values: ModelFormValues, editingId?: string) => {
    try {
      await onSaveCustomModel(values, editingId);
      toast.success(editingId ? '自定义模型已更新' : '自定义模型已添加');
      setDialogOpen(false);
    } catch (error: any) {
      toast.error(error?.message || '操作失败，请重试');
    }
  };

  return (
    <TabSection
      title="模型"
      description="管理自定义模型（OpenAI 兼容协议 API），添加模型通过弹框完成"
      action={
        <div className="flex gap-2">
          <Button
            variant="glass"
            className="glisse-text-button"
            size="sm"
            icon={<RefreshCw size={14} />}
            onClick={onRefreshModels}
          >
            刷新列表
          </Button>
          <Button variant="filled" size="sm" onClick={openCreate}>
            添加模型
          </Button>
        </div>
      }
    >
      {customModels.length === 0 ? (
        <div
          className="p-8 rounded-xl text-center text-sm"
          style={{
            backgroundColor: 'var(--app-surface)',
            color: 'var(--app-text-placeholder)'
          }}
        >
          还没有自定义模型，点击右上角「添加模型」创建
        </div>
      ) : (
        <div className="space-y-2">
          {customModels.map((model) => {
            const providerLabel =
              MODEL_PROVIDERS.find((p) => p.value === model.provider)?.label ||
              model.provider;
            return (
              <div
                key={model.id}
                className="p-3 rounded-lg"
                style={{ backgroundColor: 'var(--app-component)' }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: '#0594fa' }}
                  >
                    <Sparkles size={20} color="white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="font-medium"
                        style={{ color: 'var(--app-text)' }}
                      >
                        {model.name}
                      </span>
                      <Tag
                        size="small"
                        variant="outline"
                        style={{ fontSize: '10px' }}
                      >
                        {providerLabel}
                      </Tag>
                    </div>
                    <div
                      className="text-xs truncate"
                      style={{ color: 'var(--app-text-placeholder)' }}
                    >
                      {model.modelId} · {model.baseUrl}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Tooltip content="编辑">
                      <Button
                        variant="glass"
                        className="glisse-text-button"
                        size="sm"
                        icon={<EditIcon />}
                        onClick={() => openEdit(model)}
                      />
                    </Tooltip>
                    <Popconfirm
                      content="确定删除这个模型吗？"
                      onConfirm={() => {
                        onDeleteCustomModel(model.id);
                        toast.success('自定义模型已删除');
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
      )}

      {/* 添加 / 编辑模型弹框 */}
      <AddModelDialog
        open={dialogOpen}
        editing={editingModel}
        onClose={() => setDialogOpen(false)}
        onSave={handleSave}
      />
    </TabSection>
  );
}

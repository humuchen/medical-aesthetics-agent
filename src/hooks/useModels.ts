import { useState, useEffect, useCallback, useRef } from 'react';
import { Model, CustomModel } from '../types';
import { API_PATHS } from '../constants/api';
import { useSettings } from '../contexts/SettingsContext';

// 将 CustomModel 转为 Model
function customModelToModel(cm: CustomModel): Model {
  return {
    modelId: cm.modelId,
    name: `⭐ ${cm.name}`,  // 加星号标识自定义模型
    description: `${cm.provider} | ${cm.baseUrl}`,
    isCustom: true,
  };
}

export function useModels() {
  const { ready, settings, updateSetting } = useSettings();
  const [models, setModels] = useState<Model[]>([]);
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [selectedModel, setSelectedModelState] = useState<string>('');

  // 账户默认模型加载后应用（以服务端为准）
  const appliedDefaultRef = useRef(false);
  useEffect(() => {
    if (!ready || appliedDefaultRef.current) return;
    appliedDefaultRef.current = true;
    if (settings.defaultModel) {
      setSelectedModelState(settings.defaultModel);
    }
  }, [ready, settings.defaultModel]);

  const setSelectedModel = useCallback((modelId: string) => {
    setSelectedModelState(modelId);
  }, []);

  const fetchCustomModels = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.customModels);
      const data = await res.json();
      const cms: CustomModel[] = (data.models || []).map((m: any) => ({
        id: m.id,
        modelId: m.model_id,
        name: m.name,
        description: m.description || undefined,
        provider: m.provider,
        baseUrl: m.base_url,
        apiKey: m.api_key,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      }));
      setCustomModels(cms);
      return cms;
    } catch (error) {
      console.error('Failed to fetch custom models:', error);
      return [];
    }
  }, []);

  const fetchModels = useCallback(async () => {
    try {
      // 并行获取 API 模型和自定义模型
      const [apiRes, cms] = await Promise.all([
        fetch(API_PATHS.models).then(r => r.json()),
        fetchCustomModels(),
      ]);

      const apiModels: Model[] = apiRes.models || [];
      const customModelList: Model[] = cms.map(customModelToModel);

      // 合并：自定义模型放在前面
      const allModels = [...customModelList, ...apiModels];
      setModels(allModels);

      // 无选中模型时的兜底选择（仅本地，账户默认模型以显式修改入库为准）
      if (allModels.length > 0 && !selectedModel) {
        const modelToUse = apiRes.defaultModel || allModels[0].modelId;
        setSelectedModelState(modelToUse);
      }
    } catch (error) {
      console.error('Failed to fetch models:', error);
    }
  }, [selectedModel, fetchCustomModels]);

  // 初始加载
  useEffect(() => {
    fetchModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    models,
    customModels,
    selectedModel,
    setSelectedModel,
    fetchModels,
    fetchCustomModels,
    /** 新对话中显式修改模型时调用：同步更新“默认模型”配置入库 */
    persistDefaultModel: useCallback(
      (modelId: string) => {
        updateSetting('defaultModel', modelId);
      },
      [updateSetting],
    ),
  };
}

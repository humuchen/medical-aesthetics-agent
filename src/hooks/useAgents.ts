import { useState, useEffect, useCallback } from 'react';
import { CustomAgent } from '../types';
import { API_PATHS } from '../constants/api';
import { DEFAULT_AGENT_CONFIG } from '../constants/agent';

// 默认的 Agent（内置，不入库）
const DEFAULT_AGENT: CustomAgent = {
  ...DEFAULT_AGENT_CONFIG,
  createdAt: new Date(),
  updatedAt: new Date(),
};

/** 服务端字段 → 前端类型 */
function mapAgent(a: any): CustomAgent {
  return {
    id: a.id,
    name: a.name,
    description: a.description,
    systemPrompt: a.systemPrompt,
    icon: a.icon,
    color: a.color,
    permissionMode: a.permissionMode,
    createdAt: new Date(a.createdAt),
    updatedAt: new Date(a.updatedAt),
  };
}

/**
 * 智能体：以登录账户入库为准（custom_agents 表，服务端按身份隔离）。
 * 增 / 删 / 改均立即入库，失败时抛错由调用方提示。
 */
export function useAgents() {
  const [agents, setAgents] = useState<CustomAgent[]>([DEFAULT_AGENT]);

  // 从服务端加载当前账户的智能体列表
  const fetchAgents = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.customAgents);
      if (!res.ok) throw new Error(`加载智能体失败 (${res.status})`);
      const data = await res.json();
      const list: CustomAgent[] = (data.agents || []).map(mapAgent);
      setAgents([DEFAULT_AGENT, ...list]);
    } catch (e) {
      console.error('Failed to load agents:', e);
    }
  }, []);

  useEffect(() => {
    fetchAgents();
  }, [fetchAgents]);

  // 新增（立即入库）
  const addAgent = useCallback(
    async (
      agent: Omit<CustomAgent, 'id' | 'createdAt' | 'updatedAt'>
    ): Promise<CustomAgent> => {
      const res = await fetch(API_PATHS.customAgents, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(agent),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '创建智能体失败');
      await fetchAgents();
      return mapAgent(data.agent);
    },
    [fetchAgents],
  );

  // 更新（立即入库）
  const updateAgent = useCallback(
    async (id: string, updates: Partial<Omit<CustomAgent, 'id' | 'createdAt'>>) => {
      const res = await fetch(`${API_PATHS.customAgents}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '更新智能体失败');
      await fetchAgents();
    },
    [fetchAgents],
  );

  // 删除（立即入库）
  const deleteAgent = useCallback(
    async (id: string) => {
      if (id === 'default') return; // 不能删除默认 agent
      const res = await fetch(`${API_PATHS.customAgents}/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '删除智能体失败');
      await fetchAgents();
    },
    [fetchAgents],
  );

  const getAgent = useCallback(
    (id: string) => {
      return agents.find((a) => a.id === id);
    },
    [agents],
  );

  return {
    agents,
    addAgent,
    updateAgent,
    deleteAgent,
    getAgent,
    refreshAgents: fetchAgents,
    defaultAgent: DEFAULT_AGENT,
  };
}

import { useState, useEffect, useCallback } from 'react';
import { McpServer, McpMarketplaceItem, McpServerType } from '../types';
import { API_PATHS } from '../constants/api';

export interface McpServerInput {
  name: string;
  description?: string;
  type: McpServerType;
  command?: string;
  args?: string[] | string;
  env?: Record<string, string> | string;
  url?: string;
  headers?: Record<string, string> | string;
  enabled?: boolean;
  source?: 'manual' | 'marketplace';
}

export function useMcpServers() {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [marketplace, setMarketplace] = useState<McpMarketplaceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);

  // 将后端返回的字段映射为前端 McpServer
  const mapServer = (s: any): McpServer => ({
    id: s.id,
    name: s.name,
    description: s.description || undefined,
    type: s.type,
    command: s.command || undefined,
    args: s.args || undefined,
    env: s.env || undefined,
    url: s.url || undefined,
    headers: s.headers || undefined,
    enabled: Boolean(s.enabled),
    source: s.source,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  });

  const fetchServers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(API_PATHS.mcpServers);
      const data = await res.json();
      setServers((data.servers || []).map(mapServer));
    } catch (error) {
      console.error('Failed to fetch MCP servers:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchMarketplace = useCallback(async () => {
    setMarketplaceLoading(true);
    try {
      const res = await fetch(API_PATHS.mcpMarketplace);
      const data = await res.json();
      setMarketplace(data.servers || []);
    } catch (error) {
      console.error('Failed to fetch MCP marketplace:', error);
    } finally {
      setMarketplaceLoading(false);
    }
  }, []);

  const addServer = useCallback(async (input: McpServerInput) => {
    const res = await fetch(API_PATHS.mcpServers, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `添加失败 (${res.status})`);
    }
    await fetchServers();
  }, [fetchServers]);

  const updateServer = useCallback(async (id: string, updates: Partial<McpServerInput>) => {
    const res = await fetch(`${API_PATHS.mcpServers}/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `更新失败 (${res.status})`);
    }
    await fetchServers();
  }, [fetchServers]);

  const deleteServer = useCallback(async (id: string) => {
    const res = await fetch(`${API_PATHS.mcpServers}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `删除失败 (${res.status})`);
    }
    await fetchServers();
  }, [fetchServers]);

  const toggleServer = useCallback(async (id: string, enabled: boolean) => {
    // 乐观更新
    setServers(prev => prev.map(s => s.id === id ? { ...s, enabled } : s));
    try {
      const res = await fetch(`${API_PATHS.mcpServers}/${id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `切换失败 (${res.status})`);
      }
    } catch (error) {
      // 回滚
      setServers(prev => prev.map(s => s.id === id ? { ...s, enabled: !enabled } : s));
      throw error;
    }
  }, []);

  // 从市场添加：使用市场条目作为模板，可附加 env / headers 等用户输入
  const addFromMarketplace = useCallback(async (item: McpMarketplaceItem, overrides?: {
    env?: Record<string, string>;
    headers?: Record<string, string>;
    args?: string[];
  }) => {
    await addServer({
      name: item.name,
      description: item.description,
      type: item.type,
      command: item.command,
      args: overrides?.args || item.args,
      env: overrides?.env,
      url: item.url,
      headers: overrides?.headers,
      enabled: true,
      source: 'marketplace',
    });
  }, [addServer]);

  useEffect(() => {
    fetchServers();
  }, [fetchServers]);

  return {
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
  };
}

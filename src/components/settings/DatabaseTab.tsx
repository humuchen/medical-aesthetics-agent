import { useState, useCallback } from 'react';
import { Button } from 'glisse';
import { RefreshIcon, DeleteIcon } from '../../utils/icons';
import { Tag } from '../ui/Tag';
import { Popconfirm } from '../ui/Popconfirm';
import { toast } from '../ui/Toast';
import { TabSection } from './shared';
import { API_PATHS } from '../../constants/api';

interface DbStats {
  sessions: number;
  messages: number;
  customModels: number;
  customAgents: number;
  settings: number;
  dbSizeKB: number;
  tables: string[];
}

/** 数据库管理（迁移自原「设置页 → 数据库管理」） */
export function DatabaseTab() {
  const [dbStats, setDbStats] = useState<DbStats | null>(null);
  const [dbStatsLoading, setDbStatsLoading] = useState(false);

  const fetchDbStats = useCallback(async () => {
    setDbStatsLoading(true);
    try {
      const res = await fetch(API_PATHS.dbStats);
      const data = await res.json();
      setDbStats(data);
    } catch (error) {
      console.error('Failed to fetch db stats:', error);
    } finally {
      setDbStatsLoading(false);
    }
  }, []);

  const handleClearDb = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.dbClear, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast.success('数据库已清空');
        fetchDbStats();
      } else {
        toast.error(data.error || '清空失败');
      }
    } catch (error: any) {
      toast.error(error?.message || '清空数据库失败');
    }
  }, [fetchDbStats]);

  return (
    <TabSection
      title="数据库管理"
      description="查看数据库状态和管理数据"
      action={
        <Button
          variant="glass"
          className="glisse-text-button"
          size="sm"
          icon={<RefreshIcon size={14} />}
          onClick={fetchDbStats}
          loading={dbStatsLoading}
        >
          刷新
        </Button>
      }
    >
      {dbStats ? (
        <div className="space-y-4">
          {/* 统计卡片 */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { value: dbStats.sessions, label: '会话' },
              { value: dbStats.messages, label: '消息' },
              { value: dbStats.customModels, label: '自定义模型' },
              { value: dbStats.customAgents, label: '自定义智能体' },
              { value: dbStats.settings, label: '账户设置项' },
              {
                value:
                  dbStats.dbSizeKB >= 1024
                    ? `${(dbStats.dbSizeKB / 1024).toFixed(1)}M`
                    : `${dbStats.dbSizeKB}K`,
                label: '文件大小',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="p-4 rounded-lg text-center"
                style={{ backgroundColor: 'var(--app-component)' }}
              >
                <div className="text-2xl font-semibold" style={{ color: 'var(--app-accent)' }}>
                  {item.value}
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--app-text-placeholder)' }}>
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          {/* 表信息 */}
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--app-component)' }}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                  数据表
                </span>
                <span className="text-xs font-mono" style={{ color: 'var(--app-text-placeholder)' }}>
                  ({dbStats.tables.length})
                </span>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {dbStats.tables.map((table) => (
                  <Tag key={table} size="small" variant="outline" style={{ fontSize: '10px' }}>
                    {table}
                  </Tag>
                ))}
              </div>
            </div>
          </div>

          {/* 危险操作 */}
          <div
            className="p-4 rounded-lg border"
            style={{ backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-danger-border, #fde2e2)' }}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
                  清空数据库
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--app-text-placeholder)' }}>
                  删除所有会话、消息和自定义模型配置，此操作不可恢复
                </div>
              </div>
              <Popconfirm
                content="确定要清空数据库吗？所有数据将被永久删除且无法恢复！"
                onConfirm={handleClearDb}
              >
                <Button destructive variant="glass" size="sm" icon={<DeleteIcon />}>
                  清空
                </Button>
              </Popconfirm>
            </div>
          </div>
        </div>
      ) : (
        <Button variant="glass" onClick={fetchDbStats} loading={dbStatsLoading}>
          加载数据库信息
        </Button>
      )}
    </TabSection>
  );
}

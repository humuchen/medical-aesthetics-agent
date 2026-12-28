import { ReactNode } from 'react';

/** 设置弹框 Tab 键 */
export type SettingsTabKey =
  | 'general'
  | 'profile'
  | 'personalize'
  | 'agents'
  | 'models'
  | 'assistant'
  | 'reports'
  | 'database';

/** 设置分区标题 + 内容容器 */
export function TabSection({
  title,
  description,
  action,
  children
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-8">
      {/* 窄容器时标题与右侧动作换行排列，避免按钮被挤压成一字一行 */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="min-w-0">
          <h2
            className="text-[15px] font-semibold"
            style={{ color: 'var(--app-text)' }}
          >
            {title}
          </h2>
          {description && (
            <p
              className="text-xs mt-1"
              style={{ color: 'var(--app-text-muted)' }}
            >
              {description}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 设置行卡片（标题/描述在左，控件在右） */
export function SettingRow({
  title,
  description,
  children
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="setting-row mb-3">
      <div className="min-w-0">
        <div
          className="text-sm font-medium"
          style={{ color: 'var(--app-text)' }}
        >
          {title}
        </div>
        {description && (
          <div
            className="text-xs mt-1"
            style={{ color: 'var(--app-text-muted)' }}
          >
            {description}
          </div>
        )}
      </div>
      <div className="flex-shrink-0 flex items-center gap-2">{children}</div>
    </div>
  );
}

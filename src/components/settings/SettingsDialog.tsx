import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import {
  X,
  Search,
  SlidersHorizontal,
  UserRound,
  Palette,
  Bot,
  Boxes,
  Headset,
  Database
} from 'lucide-react';
import { Button, Glass, SearchField } from 'glisse';
import { SettingsTabKey } from './shared';
import { GeneralTab, ProfileTab, PersonalizeTab } from './BasicTabs';
import { AgentsTab } from './AgentsTab';
import { ModelsTab } from './ModelsTab';
import { AssistantTab } from './AssistantTab';
import { DatabaseTab } from './DatabaseTab';
import { Theme, CustomAgent, CustomModel } from '../../types';
import { ModelFormValues } from '../AddModelDialog';

interface SettingsDialogProps {
  open: boolean;
  /** 打开时定位到的 Tab */
  initialTab?: SettingsTabKey;
  onClose: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  accentColor: string | null;
  onAccentChange: (color: string) => void;
  onAccentReset: () => void;
  agents: CustomAgent[];
  onAddAgent: (
    agent: Omit<CustomAgent, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<CustomAgent>;
  onUpdateAgent: (
    id: string,
    updates: Partial<Omit<CustomAgent, 'id' | 'createdAt'>>
  ) => Promise<void>;
  onDeleteAgent: (id: string) => Promise<void>;
  customModels: CustomModel[];
  onSaveCustomModel: (
    values: ModelFormValues,
    editingId?: string
  ) => Promise<void>;
  onDeleteCustomModel: (id: string) => void;
  onRefreshModels: () => void;
}

/** 左侧菜单定义（分组菜单） */
const MENU_GROUPS: {
  label: string;
  items: {
    key: SettingsTabKey;
    label: string;
    icon: typeof SlidersHorizontal;
  }[];
}[] = [
  {
    label: '设置',
    items: [
      { key: 'general', label: '通用', icon: SlidersHorizontal },
      { key: 'profile', label: '个人主页', icon: UserRound }
    ]
  },
  {
    label: '功能',
    items: [
      { key: 'personalize', label: '个性化', icon: Palette },
      { key: 'agents', label: '智能体', icon: Bot },
      { key: 'models', label: '模型', icon: Boxes },
      { key: 'assistant', label: '助理', icon: Headset }
    ]
  },
  {
    label: '数据与安全',
    items: [{ key: 'database', label: '数据库管理', icon: Database }]
  }
];

const TAB_TITLES: Record<SettingsTabKey, string> = {
  general: '通用',
  profile: '个人主页',
  personalize: '个性化',
  agents: '智能体',
  models: '模型',
  assistant: '助理',
  database: '数据库管理'
};

/** 菜单项通用布局（内容靠左） */
const MENU_ROW_STYLE: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  gap: 10
};

/**
 * 设置弹框（原型 · 图3）
 * Glass 玻璃面板 + glisse SearchField / Button：
 * 左侧：搜索 + 分组菜单；右侧：对应设置内容（迁移自原设置页）
 */
export function SettingsDialog({
  open,
  initialTab,
  onClose,
  theme,
  onToggleTheme,
  accentColor,
  onAccentChange,
  onAccentReset,
  agents,
  onAddAgent,
  onUpdateAgent,
  onDeleteAgent,
  customModels,
  onSaveCustomModel,
  onDeleteCustomModel,
  onRefreshModels
}: SettingsDialogProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>(
    initialTab || 'general'
  );
  const [search, setSearch] = useState('');

  // 每次打开时重置到指定 Tab
  useEffect(() => {
    if (open) {
      setActiveTab(initialTab || 'general');
      setSearch('');
    }
  }, [open, initialTab]);

  // Esc 关闭
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const keyword = search.trim().toLowerCase();
  const filteredGroups = MENU_GROUPS.map((group) => ({
    ...group,
    items: keyword
      ? group.items.filter((item) => item.label.toLowerCase().includes(keyword))
      : group.items
  })).filter((group) => group.items.length > 0);

  return (
    <div
      className="app-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <Glass
        className="flex"
        style={{
          width: 'min(920px, 100%)',
          height: 'min(640px, 100%)',
          borderRadius: 16,
          overflow: 'hidden'
        }}
        role="dialog"
        aria-modal="true"
        aria-label="设置"
      >
        {/* ===== 左侧菜单 ===== */}
        <aside
          className="w-56 flex-shrink-0 border-r flex flex-col p-3"
          style={{ borderColor: 'var(--app-border)' }}
        >
          {/* 搜索设置项 */}
          <SearchField
            size="sm"
            placeholder="搜索设置项"
            aria-label="搜索设置项"
            value={search}
            onValueChange={(v) => setSearch(v)}
          />

          {/* 菜单分组 */}
          <nav className="flex-1 overflow-y-auto mt-2">
            {filteredGroups.map((group) => (
              <div key={group.label}>
                <span className="settings-menu-label">{group.label}</span>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = item.key === activeTab;
                    return (
                      <Button
                        key={item.key}
                        variant="glass"
                        className="glisse-text-button"
                        size="md"
                        icon={<Icon size={16} />}
                        style={{
                          ...MENU_ROW_STYLE,
                          ...(isActive
                            ? {
                                background: 'var(--app-accent-soft)',
                                color: 'var(--app-accent)'
                              }
                            : {})
                        }}
                        onClick={() => setActiveTab(item.key)}
                      >
                        <span className="flex-1 text-left">{item.label}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            ))}
            {filteredGroups.length === 0 && (
              <div
                className="px-3 py-4 text-xs"
                style={{ color: 'var(--app-text-placeholder)' }}
              >
                未找到匹配的设置项
              </div>
            )}
          </nav>
        </aside>

        {/* ===== 右侧内容 ===== */}
        <section className="flex-1 flex flex-col min-w-0">
          <header
            className="flex items-center justify-between px-6 py-4 border-b flex-shrink-0"
            style={{ borderColor: 'var(--app-border)' }}
          >
            <h2
              className="text-base font-semibold"
              style={{ color: 'var(--app-text)' }}
            >
              {TAB_TITLES[activeTab]}
            </h2>
            <Button
              variant="glass"
              className="glisse-text-button"
              icon={<X size={16} />}
              aria-label="关闭设置"
              onClick={onClose}
            />
          </header>

          <div className="flex-1 overflow-y-auto p-6">
            <div className="max-w-2xl">
              {activeTab === 'general' && <GeneralTab />}
              {activeTab === 'profile' && <ProfileTab />}
              {activeTab === 'personalize' && (
                <PersonalizeTab
                  theme={theme}
                  onToggleTheme={onToggleTheme}
                  accentColor={accentColor}
                  onAccentChange={onAccentChange}
                  onAccentReset={onAccentReset}
                />
              )}
              {activeTab === 'agents' && (
                <AgentsTab
                  agents={agents}
                  onAdd={onAddAgent}
                  onUpdate={onUpdateAgent}
                  onDelete={onDeleteAgent}
                />
              )}
              {activeTab === 'models' && (
                <ModelsTab
                  customModels={customModels}
                  onSaveCustomModel={onSaveCustomModel}
                  onDeleteCustomModel={onDeleteCustomModel}
                  onRefreshModels={onRefreshModels}
                />
              )}
              {activeTab === 'assistant' && <AssistantTab agents={agents} />}
              {activeTab === 'database' && <DatabaseTab />}
            </div>
          </div>
        </section>
      </Glass>
    </div>
  );
}

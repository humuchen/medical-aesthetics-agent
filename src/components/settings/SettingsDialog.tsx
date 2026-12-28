import { useState, useEffect } from 'react';
import {
  X,
  SlidersHorizontal,
  UserRound,
  Palette,
  Bot,
  Boxes,
  Headset,
  Database,
  FileClock
} from 'lucide-react';
import {
  Button,
  Glass,
  SearchField,
  Sheet,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar
} from 'glisse';
import { APP_CONFIG } from '../../config';
import { SettingsTabKey } from './shared';
import { GeneralTab, ProfileTab, PersonalizeTab } from './BasicTabs';
import { AgentsTab } from './AgentsTab';
import { ModelsTab } from './ModelsTab';
import { AssistantTab } from './AssistantTab';
import { DatabaseTab } from './DatabaseTab';
import { ReportsTab } from './ReportsTab';
import { Theme, CustomAgent, CustomModel } from '../../types';
import { ModelFormValues } from '../AddModelDialog';
import { useIsMobile } from '../../hooks/useIsMobile';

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
      { key: 'assistant', label: '助理', icon: Headset },
      { key: 'reports', label: '报告与自动化', icon: FileClock }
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
  reports: '报告与自动化',
  database: '数据库管理'
};

/** 全部设置项（移动端 Sheet 顶部的横向 tab 栏） */
const ALL_TABS = MENU_GROUPS.flatMap((group) => group.items);

/** 侧边栏顶部搜索：折叠成图标栏时随宽度收起 */
function SidebarSearch({
  value,
  onChange
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { state } = useSidebar();
  if (state === 'collapsed') return null;
  return (
    <SearchField
      size="sm"
      placeholder="搜索设置项"
      aria-label="搜索设置项"
      value={value}
      onValueChange={onChange}
    />
  );
}

/** 侧边栏底部应用标识：折叠成图标栏时收起 */
function SidebarAppInfo() {
  const { state } = useSidebar();
  if (state === 'collapsed') return null;
  return (
    <SidebarFooter>
      <div className="settings-sidebar-app">
        <span className="settings-sidebar-avatar" aria-hidden="true">
          {APP_CONFIG.nameInitial}
        </span>
        <div className="settings-sidebar-app-text">
          <span className="settings-sidebar-name">{APP_CONFIG.name}</span>
          <span className="settings-sidebar-version">
            V{APP_CONFIG.version}
          </span>
        </div>
      </div>
    </SidebarFooter>
  );
}

/**
 * 设置弹框
 * 左侧：glisse Sidebar（可折叠玻璃列，对齐 glisse Sidebar 文档样式）：
 * 折叠按钮 + 搜索 + 分组菜单 + 应用标识底栏；
 * 右侧：SidebarInset 承载对应设置内容（迁移自原设置页）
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
  const isMobile = useIsMobile();

  // 每次打开时重置到指定 Tab
  useEffect(() => {
    if (open) {
      setActiveTab(initialTab || 'general');
      setSearch('');
    }
  }, [open, initialTab]);

  // 保存/编辑类弹框：禁止点击遮罩空白处或 Esc 关闭，只能通过右上角 X 按钮关闭

  if (!open) return null;

  const keyword = search.trim().toLowerCase();
  const filteredGroups = MENU_GROUPS.map((group) => ({
    ...group,
    items: keyword
      ? group.items.filter((item) => item.label.toLowerCase().includes(keyword))
      : group.items
  })).filter((group) => group.items.length > 0);

  /** 当前 Tab 的设置内容（桌面侧栏布局与移动端 Sheet 共用） */
  const renderTabContent = () => (
    <div className={isMobile ? '' : 'max-w-2xl'}>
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
      {activeTab === 'reports' && <ReportsTab />}
    </div>
  );

  // 移动端：底部抽屉（Sheet）承载，顶部横向 tab 切换；桌面端仍用侧栏弹框
  if (isMobile) {
    return (
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={TAB_TITLES[activeTab]}
        handle
        closeButton
        snapPoints={[0.94]}
        aria-label="设置"
      >
        <div
          className="settings-sheet-tabs"
          role="tablist"
          aria-label="设置导航"
        >
          {ALL_TABS.map((item) => {
            const Icon = item.icon;
            const active = item.key === activeTab;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`settings-sheet-tab${
                  active ? ' settings-sheet-tab--active' : ''
                }`}
                onClick={() => setActiveTab(item.key)}
              >
                <Icon size={14} />
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="pb-6">{renderTabContent()}</div>
      </Sheet>
    );
  }

  return (
    <div className="app-overlay">
      <Glass
        className="flex"
        style={{
          width: 'min(920px, 100%)',
          height: 'min(640px, 100%)',
          borderRadius: 20,
          overflow: 'hidden'
        }}
        role="dialog"
        aria-modal="true"
        aria-label="设置"
      >
        {/* Provider 承载侧边栏与内容；覆盖 wrapper 的 min-height: 100svh 以适配弹框高度 */}
        <SidebarProvider
          shortcut={false}
          style={{ height: '100%', minHeight: 0 }}
        >
          <Sidebar
            collapsible="icon"
            value={activeTab}
            onValueChange={(value) => setActiveTab(value as SettingsTabKey)}
            aria-label="设置导航"
          >
            {/* 折叠按钮悬于面板右上角，折叠后仍停留在内容区角落 */}
            <SidebarHeader>
              <SidebarTrigger aria-label="收起或展开设置菜单" />
              <SidebarSearch value={search} onChange={setSearch} />
            </SidebarHeader>

            <SidebarContent>
              {filteredGroups.map((group) => (
                <SidebarGroup key={group.label}>
                  <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <SidebarMenuItem key={item.key}>
                            {/* value 与 Sidebar 的 activeTab 联动，选中行自动高亮 */}
                            <SidebarMenuButton
                              value={item.key}
                              tooltip={item.label}
                            >
                              <Icon />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
              {filteredGroups.length === 0 && (
                <p className="settings-sidebar-empty">未找到匹配的设置项</p>
              )}
            </SidebarContent>

            <SidebarAppInfo />
          </Sidebar>

          {/* ===== 右侧内容 ===== */}
          <SidebarInset>
            <header
              className="settings-inset-header flex items-center justify-between px-6 py-4 border-b flex-shrink-0"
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
              {renderTabContent()}
            </div>
          </SidebarInset>
        </SidebarProvider>
      </Glass>
    </div>
  );
}

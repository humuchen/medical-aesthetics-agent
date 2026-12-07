import { Settings, Info, MessageSquareText, LogOut } from 'lucide-react';
import { Glass } from 'glisse';
import { toast } from './ui/Toast';
import { APP_CONFIG } from '../config';
import {
  useSettings,
  IDENTITY_SOURCE_LABELS
} from '../contexts/SettingsContext';

interface UserPanelProps {
  /** 打开设置弹框 */
  onOpenSettings: () => void;

  /** 关闭面板（点击菜单项后调用） */
  onAction: () => void;
}

/**
 * 头像弹出面板（glisse Combobox 同款弹层）
 * 毛玻璃卡片 + 圆角胶囊高亮行：
 * 头部：头像 + 用户名；中间：设置 / 版本 / 意见反馈；底部：退出登录
 */
export function UserPanel({ onOpenSettings, onAction }: UserPanelProps) {
  const { identity } = useSettings();

  const finish = (after?: () => void) => {
    onAction();
    after?.();
  };

  return (
    <Glass
      className="glass-dropdown absolute bottom-[calc(100%+10px)] left-3 z-[1300]"
      style={{ width: 236, borderRadius: 20 }}
      role="menu"
      aria-label="用户菜单"
    >
      {/* 头部：头像 + 名称 */}
      <div
        className="glass-dropdown__header flex items-center gap-3 py-3"
        style={{ borderBottom: '1px solid var(--lg-separator)' }}
      >
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-white text-base font-bold flex-shrink-0"
          style={{
            background: `linear-gradient(135deg, ${identity.avatarColor}, var(--app-accent))`
          }}
        >
          {identity.avatarInitial}
        </div>
        <div className="min-w-0">
          <div
            className="text-sm font-semibold truncate"
            style={{ color: 'var(--app-text)' }}
          >
            {identity.name}
          </div>
          <div
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            {IDENTITY_SOURCE_LABELS[identity.source]}
          </div>
        </div>
      </div>

      {/* 中间：设置 / 版本 / 意见反馈 */}
      <div className="p-2 pb-1 flex flex-col">
        <button
          type="button"
          className="glass-dropdown__item"
          role="menuitem"
          onClick={() => finish(onOpenSettings)}
        >
          <Settings size={16} className="flex-shrink-0" />
          <span className="flex-1 text-left">设置</span>
          <span
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            Ctrl+,
          </span>
        </button>

        <button
          type="button"
          className="glass-dropdown__item"
          role="menuitem"
          onClick={() => finish()}
        >
          <Info size={16} className="flex-shrink-0" />
          <span className="flex-1 text-left">版本</span>
          <span
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            V{APP_CONFIG.version}
          </span>
        </button>

        <button
          type="button"
          className="glass-dropdown__item"
          role="menuitem"
          onClick={() =>
            finish(() =>
              toast.success('意见反馈：原型演示入口，后续接入反馈渠道')
            )
          }
        >
          <MessageSquareText size={16} className="flex-shrink-0" />
          <span className="flex-1 text-left">意见反馈</span>
        </button>
      </div>

      {/* 底部：退出登录 */}
      <div className="p-2 pt-1">
        <div className="glass-dropdown__divider" style={{ marginBottom: 6 }} />
        <button
          type="button"
          className="glass-dropdown__item glass-dropdown__item--destructive"
          role="menuitem"
          onClick={() =>
            finish(() => toast.warning('退出登录：原型演示，未接入真实登录态'))
          }
        >
          <LogOut size={16} className="flex-shrink-0" />
          <span className="flex-1 text-left">退出登录</span>
        </button>
      </div>
    </Glass>
  );
}

import { Settings, Info, MessageSquareText, LogOut } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Button, Glass } from 'glisse';
import { toast } from './ui/Toast';
import { APP_CONFIG } from '../config';
import { USER_INFO } from '../constants/user';

interface UserPanelProps {
  /** 打开设置弹框 */
  onOpenSettings: () => void;
  /** 关闭面板（点击菜单项后调用） */
  onAction: () => void;
}

/** 菜单行通用布局（内容靠左，尾部提示靠右） */
const ROW_STYLE: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  gap: 10
};

/**
 * 头像弹出面板
 * Glass 面板 + glisse Button 菜单行：
 * 头部：头像 + 用户名；中间：设置 / 版本 / 意见反馈；底部：退出登录
 */
export function UserPanel({ onOpenSettings, onAction }: UserPanelProps) {
  const finish = (after?: () => void) => {
    onAction();
    after?.();
  };

  return (
    <Glass
      className="pop-solid absolute bottom-[calc(100%+10px)] left-3 z-[1300] overflow-hidden"
      style={{ width: 236, borderRadius: 14 }}
      role="menu"
      aria-label="用户菜单"
    >
      {/* 头部：头像 + 名称 */}
      <div
        className="flex items-center gap-3 px-4 py-4 border-b"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-white text-base font-bold flex-shrink-0"
          style={{
            background: `linear-gradient(135deg, ${USER_INFO.avatarColor}, var(--app-accent))`
          }}
        >
          {USER_INFO.avatarInitial}
        </div>
        <div className="min-w-0">
          <div
            className="text-sm font-semibold truncate"
            style={{ color: 'var(--app-text)' }}
          >
            {USER_INFO.name}
          </div>
          <div
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            本地账户
          </div>
        </div>
      </div>

      {/* 中间：设置 / 版本 / 意见反馈 */}
      <div className="p-2 space-y-1">
        <Button
          variant="glass"
          className="glisse-text-button"
          size="md"
          icon={<Settings size={16} />}
          style={ROW_STYLE}
          role="menuitem"
          onClick={() => finish(onOpenSettings)}
        >
          <span className="flex-1 text-left">设置</span>
          <span
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            Ctrl+,
          </span>
        </Button>

        <Button
          variant="glass"
          className="glisse-text-button"
          size="md"
          icon={<Info size={16} />}
          style={ROW_STYLE}
          role="menuitem"
          onClick={() => finish()}
        >
          <span className="flex-1 text-left">版本</span>
          <span
            className="text-xs"
            style={{ color: 'var(--app-text-placeholder)' }}
          >
            V{APP_CONFIG.version}
          </span>
        </Button>

        <Button
          variant="glass"
          className="glisse-text-button"
          size="md"
          icon={<MessageSquareText size={16} />}
          style={ROW_STYLE}
          role="menuitem"
          onClick={() =>
            finish(() =>
              toast.success('意见反馈：原型演示入口，后续接入反馈渠道')
            )
          }
        >
          <span className="flex-1 text-left">意见反馈</span>
        </Button>
      </div>

      {/* 底部：退出登录 */}
      <div
        className="p-2 border-t"
        style={{ borderColor: 'var(--app-border)' }}
      >
        <Button
          variant="glass"
          className="glisse-text-button"
          size="md"
          tint="var(--app-danger)"
          icon={<LogOut size={16} />}
          style={ROW_STYLE}
          role="menuitem"
          onClick={() =>
            finish(() => toast.warning('退出登录：原型演示，未接入真实登录态'))
          }
        >
          <span className="flex-1 text-left">退出登录</span>
        </Button>
      </div>
    </Glass>
  );
}

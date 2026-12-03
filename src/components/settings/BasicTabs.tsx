import { useState } from 'react';
import { Button, Input, Select, SegmentedControl, Slider } from 'glisse';
import { Moon, Sun } from 'lucide-react';
import { toast } from '../ui/Toast';
import { TabSection, SettingRow } from './shared';
import { APP_CONFIG } from '../../config';
import { USER_INFO } from '../../constants/user';
import { Theme } from '../../types';

/* ================= 通用 ================= */
export function GeneralTab() {
  return (
    <>
      <TabSection title="常规" description="应用的基础行为设置">
        <SettingRow title="语言" description="界面显示语言（多语言支持开发中）">
          <Select
            size="sm"
            disabled
            value="zh-CN"
            aria-label="语言"
            items={[{ value: 'zh-CN', label: '简体中文' }]}
          />
        </SettingRow>

        <SettingRow title="字体大小" description="第 5、6 档仅适用于对话区域（开发中）">
          <Slider min={0} max={4} step={1} defaultValue={1} style={{ width: 140 }} aria-label="字体大小" />
        </SettingRow>

        <SettingRow title="链接打开方式" description="设置对话中链接的默认打开策略（开发中）">
          <Select
            size="sm"
            disabled
            value="builtin"
            aria-label="链接打开方式"
            items={[{ value: 'builtin', label: '内置打开' }]}
          />
        </SettingRow>
      </TabSection>

      <TabSection title="关于" description="应用版本信息">
        <div className="setting-row mb-3">
          <div>
            <div className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
              {APP_CONFIG.name}
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--app-text-muted)' }}>
              {APP_CONFIG.description}
            </div>
          </div>
          <span
            className="px-2 py-1 rounded-lg text-xs font-mono"
            style={{ backgroundColor: 'var(--app-component)', color: 'var(--app-text-muted)' }}
          >
            V{APP_CONFIG.version}
          </span>
        </div>
      </TabSection>
    </>
  );
}

/* ================= 个人主页 ================= */
export function ProfileTab() {
  const [name, setName] = useState<string>(USER_INFO.name);

  const handleSave = () => {
    if (!name.trim()) {
      toast.warning('用户名不能为空');
      return;
    }
    toast.success('个人主页：原型演示，名称修改未持久化');
  };

  return (
    <TabSection title="个人资料" description="头像与用户名（原型阶段为本地模拟数据）">
      <div className="setting-row mb-3">
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center text-white text-xl font-bold"
            style={{ background: `linear-gradient(135deg, ${USER_INFO.avatarColor}, var(--app-accent))` }}
          >
            {USER_INFO.avatarInitial}
          </div>
          <div>
            <div className="text-sm font-medium" style={{ color: 'var(--app-text)' }}>
              头像
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--app-text-muted)' }}>
              自定义头像上传开发中
            </div>
          </div>
        </div>
        <Button variant="glass" size="sm" onClick={() => toast.success('头像上传：原型演示入口')}>
          更换头像
        </Button>
      </div>

      <SettingRow title="用户名">
        <Input
          style={{ width: 208 }}
          value={name}
          onValueChange={(v) => setName(v)}
          aria-label="用户名"
        />
      </SettingRow>

      <SettingRow title="账号 ID" description="本地账户唯一标识">
        <span className="text-xs font-mono" style={{ color: 'var(--app-text-placeholder)' }}>
          user-local-001
        </span>
      </SettingRow>

      <div className="flex justify-end mt-4">
        <Button variant="filled" onClick={handleSave}>
          保存
        </Button>
      </div>
    </TabSection>
  );
}

/* ================= 个性化 ================= */
export function PersonalizeTab({
  theme,
  onToggleTheme,
}: {
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const [accentColor, setAccentColor] = useState('');
  const ACCENT_PRESETS = ['#b45309', '#e8538a', '#0052d9', '#00a870', '#a25eb5', '#ed7b2f'];

  return (
    <>
      <TabSection title="外观主题" description="切换应用的浅色 / 深色模式">
        <SettingRow title="主题模式">
          <SegmentedControl
            size="sm"
            value={theme}
            onValueChange={(v) => {
              if (v !== theme) onToggleTheme();
            }}
            items={[
              {
                value: 'light',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Sun size={13} />
                    浅色
                  </span>
                ),
              },
              {
                value: 'dark',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Moon size={13} />
                    深色
                  </span>
                ),
              },
            ]}
          />
        </SettingRow>
      </TabSection>

      <TabSection title="强调色" description="界面主色调（原型演示，未持久化）">
        <SettingRow title="强调色">
          <div className="flex items-center gap-2">
            {ACCENT_PRESETS.map((color) => (
              <button
                key={color}
                className="w-7 h-7 rounded-full flex items-center justify-center transition-transform hover:scale-110"
                style={{
                  backgroundColor: color,
                  border: accentColor === color ? '2px solid var(--app-text)' : '2px solid transparent',
                }}
                onClick={() => {
                  setAccentColor(color);
                  toast.success('强调色：原型演示，正式版将持久化保存');
                }}
                aria-label={`强调色 ${color}`}
              />
            ))}
          </div>
        </SettingRow>
      </TabSection>
    </>
  );
}

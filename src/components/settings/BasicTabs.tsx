import { useState, useEffect } from 'react';
import { Button, Input, SegmentedControl, Slider } from 'glisse';
import { Select } from '../ui/Select';
import { Check, Moon, Sun } from 'lucide-react';
import { toast } from '../ui/Toast';
import { TabSection, SettingRow } from './shared';
import { APP_CONFIG } from '../../config';
import { useSettings, IDENTITY_SOURCE_LABELS } from '../../contexts/SettingsContext';
import { Theme } from '../../types';
import { ACCENT_PRESETS } from '../../hooks/useAccentColor';
import { useFontSize } from '../../hooks/useFontSize';

/* ================= 通用 ================= */
export function GeneralTab() {
  const { fontSizeLevel, setFontSizeLevel } = useFontSize();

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

        <SettingRow title="字体大小" description="第 5、6 档仅适用于对话区域">
          <Slider
            min={1}
            max={6}
            step={1}
            value={fontSizeLevel}
            onValueChange={setFontSizeLevel}
            style={{ width: 140 }}
            aria-label="字体大小"
          />
        </SettingRow>

        <SettingRow
          title="链接打开方式"
          description="设置对话中链接的默认打开策略（开发中）"
        >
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
            <div
              className="text-sm font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              {APP_CONFIG.name}
            </div>
            <div
              className="text-xs mt-1"
              style={{ color: 'var(--app-text-muted)' }}
            >
              {APP_CONFIG.description}
            </div>
          </div>
          <span
            className="px-2 py-1 rounded-lg text-xs font-mono"
            style={{
              backgroundColor: 'var(--app-component)',
              color: 'var(--app-text-muted)'
            }}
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
  const { identity, updateProfile } = useSettings();
  const [name, setName] = useState<string>(identity.name);
  const [saving, setSaving] = useState(false);

  // 服务端身份加载 / 更新后同步
  useEffect(() => {
    setName(identity.name);
  }, [identity.name]);

  const handleSave = async () => {
    if (!name.trim()) {
      toast.warning('用户名不能为空');
      return;
    }
    setSaving(true);
    const ok = await updateProfile({ name: name.trim() });
    setSaving(false);
    if (ok) {
      toast.success('个人资料已保存入库');
    }
  };

  return (
    <TabSection
      title="个人资料"
      description="头像与用户名（保存后写入账户主档，按登录账户隔离）"
    >
      <div className="setting-row mb-3">
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center text-white text-xl font-bold"
            style={{
              background: `linear-gradient(135deg, ${identity.avatarColor}, var(--app-accent))`
            }}
          >
            {identity.avatarInitial}
          </div>
          <div>
            <div
              className="text-sm font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              头像
            </div>
            <div
              className="text-xs mt-1"
              style={{ color: 'var(--app-text-muted)' }}
            >
              自定义头像上传开发中
            </div>
          </div>
        </div>
        <Button
          variant="glass"
          size="sm"
          onClick={() => toast.success('头像上传：原型演示入口')}
        >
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

      <SettingRow
        title="账号 ID"
        description={`登录账户唯一标识（${IDENTITY_SOURCE_LABELS[identity.source]}），配置数据按此维度入库`}
      >
        <span
          className="text-xs font-mono break-all"
          style={{ color: 'var(--app-text-placeholder)' }}
        >
          {identity.userId}
        </span>
      </SettingRow>

      <div className="flex justify-end mt-4">
        <Button variant="filled" onClick={handleSave} loading={saving}>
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
  accentColor,
  onAccentChange,
  onAccentReset
}: {
  theme: Theme;
  onToggleTheme: () => void;
  accentColor: string | null;
  onAccentChange: (color: string) => void;
  onAccentReset: () => void;
}) {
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
                )
              },
              {
                value: 'dark',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Moon size={13} />
                    深色
                  </span>
                )
              }
            ]}
          />
        </SettingRow>
      </TabSection>

      <TabSection
        title="强调色"
        description="界面主色调，选择后立即应用并自动保存"
      >
        <SettingRow title="强调色">
          <div className="flex items-center gap-2">
            {ACCENT_PRESETS.map((color) => {
              const selected = accentColor === color;
              return (
                <button
                  key={color}
                  className="w-7 h-7 rounded-full flex items-center justify-center transition-transform hover:scale-110"
                  style={{
                    backgroundColor: color,
                    border: selected
                      ? '2px solid var(--app-text)'
                      : '2px solid transparent'
                  }}
                  onClick={() => {
                    onAccentChange(color);
                  }}
                  aria-label={`强调色 ${color}`}
                >
                  {selected && <Check size={14} color="#ffffff" />}
                </button>
              );
            })}
            <Button
              variant="glass"
              size="sm"
              disabled={!accentColor}
              onClick={() => {
                onAccentReset();
              }}
            >
              恢复默认
            </Button>
          </div>
        </SettingRow>
      </TabSection>
    </>
  );
}

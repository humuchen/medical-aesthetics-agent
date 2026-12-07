import { useCallback, useEffect } from 'react';
import { useSettings } from '../contexts/SettingsContext';

/** 强调色预设（与「设置 - 个性化」面板共用；首项为 Glisse 默认蓝） */
export const ACCENT_PRESETS = [
  '#0088ff',
  '#e8538a',
  '#0052d9',
  '#00a870',
  '#a25eb5',
  '#ed7b2f'
];

type Rgb = [number, number, number];

/** hex -> [r, g, b] */
function hexToRgb(hex: string): Rgb {
  const num = parseInt(hex.replace('#', ''), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/** 与目标色（白/黑）按比例混合，weight 为原色占比 */
function mix(rgb: Rgb, target: Rgb, weight: number): string {
  const [r, g, b] = rgb.map((c, i) =>
    Math.round(c * weight + target[i] * (1 - weight))
  );
  return `rgb(${r}, ${g}, ${b})`;
}

/** 将强调色写入根节点内联样式（内联优先级高于 :root / .dark 主题默认值） */
function applyAccentVars(color: string) {
  const root = document.documentElement;
  const rgb = hexToRgb(color);
  root.style.setProperty('--app-accent', color);
  root.style.setProperty('--app-accent-hover', mix(rgb, [255, 255, 255], 0.85));
  root.style.setProperty('--app-accent-active', mix(rgb, [0, 0, 0], 0.85));
  // 仅覆盖 rgb 三元组，soft 的透明度仍由浅色 / 深色主题各自变量控制
  root.style.setProperty('--app-accent-rgb', rgb.join(', '));
}

/** 清除内联强调色，恢复 CSS 中的主题默认值 */
function clearAccentVars() {
  const root = document.documentElement;
  (
    [
      '--app-accent',
      '--app-accent-hover',
      '--app-accent-active',
      '--app-accent-rgb'
    ] as const
  ).forEach((key) => root.style.removeProperty(key));
}

/**
 * 强调色：以登录账户入库配置为准，选择 / 重置后立即入库，刷新后自动恢复
 */
export function useAccentColor() {
  const { settings, updateSetting } = useSettings();

  // 空字符串表示恢复默认（未设置）
  const accentColor = settings.accentColor || null;

  useEffect(() => {
    if (accentColor) {
      applyAccentVars(accentColor);
    } else {
      clearAccentVars();
    }
  }, [accentColor]);

  const setAccentColor = useCallback(
    (color: string) => {
      updateSetting('accentColor', color);
    },
    [updateSetting]
  );

  const resetAccentColor = useCallback(() => {
    updateSetting('accentColor', '');
  }, [updateSetting]);

  return { accentColor, setAccentColor, resetAccentColor };
}

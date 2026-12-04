import { useEffect, useCallback } from 'react';
import { useSettings } from '../contexts/SettingsContext';

export const MIN_FONT_SIZE_LEVEL = 1;
export const MAX_FONT_SIZE_LEVEL = 6;
const DEFAULT_FONT_SIZE_LEVEL = 3;

/** 全局界面字号：第 5、6 档不再放大全局界面（避免布局过大） */
const APP_FONT_SIZES = [12, 14, 16, 18, 18, 18];
/** 对话区域字号：第 5、6 档仅适用于对话区域 */
const CHAT_FONT_SIZES = [12, 14, 16, 18, 20, 22];

function readStoredLevel(stored: string | undefined): number {
  const saved = Number(stored);
  if (
    Number.isInteger(saved) &&
    saved >= MIN_FONT_SIZE_LEVEL &&
    saved <= MAX_FONT_SIZE_LEVEL
  ) {
    return saved;
  }
  return DEFAULT_FONT_SIZE_LEVEL;
}

/**
 * 字体大小设置：以登录账户入库配置为准。
 * - 滑块拖动为高频操作：本地状态乐观更新即时生效，入库做 300ms 防抖
 * - 档位写入根节点 CSS 变量：
 *   `--app-font-size`（全局界面基准字号）与 `--chat-font-size`（对话区域字号）
 */
export function useFontSize() {
  const { settings, updateSetting } = useSettings();

  const fontSizeLevel = readStoredLevel(settings.fontSize);

  // 应用档位到 DOM
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      '--app-font-size',
      `${APP_FONT_SIZES[fontSizeLevel - 1]}px`
    );
    root.style.setProperty(
      '--chat-font-size',
      `${CHAT_FONT_SIZES[fontSizeLevel - 1]}px`
    );
  }, [fontSizeLevel]);

  const setFontSizeLevel = useCallback(
    (level: number) => {
      const next = Math.min(
        MAX_FONT_SIZE_LEVEL,
        Math.max(MIN_FONT_SIZE_LEVEL, Math.round(level))
      );
      updateSetting('fontSize', String(next), { debounceMs: 300 });
    },
    [updateSetting]
  );

  return {
    fontSizeLevel,
    setFontSizeLevel,
    appFontSize: APP_FONT_SIZES[fontSizeLevel - 1],
    chatFontSize: CHAT_FONT_SIZES[fontSizeLevel - 1],
  };
}

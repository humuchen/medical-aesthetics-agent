import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'fontSize';

export const MIN_FONT_SIZE_LEVEL = 1;
export const MAX_FONT_SIZE_LEVEL = 6;
const DEFAULT_FONT_SIZE_LEVEL = 3;

/** 全局界面字号：第 5、6 档不再放大全局界面（避免布局过大） */
const APP_FONT_SIZES = [12, 14, 16, 18, 18, 18];
/** 对话区域字号：第 5、6 档仅适用于对话区域 */
const CHAT_FONT_SIZES = [12, 14, 16, 18, 20, 22];

function readStoredLevel(): number {
  const saved = Number(localStorage.getItem(STORAGE_KEY));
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
 * 字体大小设置：档位写入根节点 CSS 变量并持久化到 localStorage。
 * - `--app-font-size`：全局界面基准字号（html font-size，Tailwind rem 类随其缩放）
 * - `--chat-font-size`：对话区域字号（消息正文 / 输入框）
 */
export function useFontSize() {
  const [fontSizeLevel, setFontSizeLevel] = useState<number>(readStoredLevel);

  // 应用档位到 DOM 并持久化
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
    localStorage.setItem(STORAGE_KEY, String(fontSizeLevel));
  }, [fontSizeLevel]);

  const changeFontSizeLevel = useCallback((level: number) => {
    const next = Math.min(
      MAX_FONT_SIZE_LEVEL,
      Math.max(MIN_FONT_SIZE_LEVEL, Math.round(level))
    );
    setFontSizeLevel(next);
  }, []);

  return {
    fontSizeLevel,
    setFontSizeLevel: changeFontSizeLevel,
    appFontSize: APP_FONT_SIZES[fontSizeLevel - 1],
    chatFontSize: CHAT_FONT_SIZES[fontSizeLevel - 1],
  };
}

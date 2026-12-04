import { useEffect, useCallback, useMemo } from 'react';
import type { MouseEvent } from 'react';
import { Theme } from '../types';
import { useSettings } from '../contexts/SettingsContext';

type ViewTransitionLike = {
  ready: Promise<void>;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (
    callback: () => void | Promise<void>,
  ) => ViewTransitionLike;
};

/** 应用主题到 DOM：class 供 Tailwind 使用，data-theme 供 Glisse 使用 */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
  }
}

/**
 * 主题模式：以登录账户入库配置为准，每次切换立即 UPSERT 入库；
 * 未设置过主题时跟随系统偏好（不写库）。
 */
export function useTheme() {
  const { settings, updateSetting } = useSettings();

  const theme: Theme = useMemo(() => {
    const stored = settings.theme;
    if (stored === 'dark' || stored === 'light') return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }, [settings.theme]);

  // 主题变化时应用到 DOM
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // 监听系统主题变化：仅在账户未显式设置主题时跟随
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (!settings.theme) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [settings.theme]);

  const setTheme = useCallback(
    (nextTheme: Theme) => {
      updateSetting('theme', nextTheme);
    },
    [updateSetting],
  );

  const toggleTheme = useCallback((event?: MouseEvent<HTMLElement>) => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    const transitionDocument = document as ViewTransitionDocument;

    // 与历史实现保持一致：点击位置圆形扩散；系统降低动态效果时直接切换
    const supportsViewTransition =
      typeof transitionDocument.startViewTransition === 'function' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !!event;

    if (!supportsViewTransition) {
      setTheme(nextTheme);
      return;
    }

    const x = event!.clientX;
    const y = event!.clientY;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const transition = transitionDocument.startViewTransition(() => {
      // 立即应用 DOM 以配合圆形扩散动画；状态随后经设置中心入库
      applyTheme(nextTheme);
      setTheme(nextTheme);
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 400,
            easing: 'ease-in-out',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {
        // 过渡被打断时静默处理，主题已应用
      });
  }, [theme, setTheme]);

  return {
    theme,
    setTheme,
    toggleTheme,
  };
}

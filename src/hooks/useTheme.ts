import { useState, useEffect, useCallback } from 'react';
import type { MouseEvent } from 'react';
import { Theme } from '../types';

const STORAGE_KEY = 'theme';

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return (saved as Theme) || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  });

  // 应用主题到 DOM
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  // 监听系统主题变化
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (!localStorage.getItem(STORAGE_KEY)) {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const toggleTheme = useCallback((event?: MouseEvent<HTMLElement>) => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';

    // 是否支持 View Transitions API（圆形扩散过渡）
    const supportsViewTransition =
      typeof document !== 'undefined' &&
      typeof (document as any).startViewTransition === 'function' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !!event;

    // 不支持时直接切换（由 useEffect 负责 DOM 更新）
    if (!supportsViewTransition) {
      setTheme(nextTheme);
      return;
    }

    const x = event!.clientX;
    const y = event!.clientY;
    // 计算点击点到视口最远角的距离，作为圆形动画最终半径
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const transition = (document as any).startViewTransition(() => {
      // 同步更新 DOM，确保新快照为新主题
      if (nextTheme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      localStorage.setItem(STORAGE_KEY, nextTheme);
      setTheme(nextTheme);
    });

    transition.ready.then(() => {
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
    }).catch(() => {
      // 过渡被打断时静默处理，主题已应用
    });
  }, [theme]);

  return {
    theme,
    setTheme,
    toggleTheme,
  };
}

import { useState, useEffect, useCallback, useRef } from 'react';
import { Theme } from '../types';

const STORAGE_KEY = 'theme';
const TRANSITION_CLASS = 'theme-transition';
const TRANSITION_DURATION = 320;

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return (saved as Theme) || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  });
  const isFirstRender = useRef(true);
  const transitionTimer = useRef<number | undefined>(undefined);

  // 应用主题到 DOM：class 供 Tailwind 使用，data-theme 供 Glisse 使用
  useEffect(() => {
    const root = document.documentElement;

    if (isFirstRender.current) {
      isFirstRender.current = false;
    } else {
      window.clearTimeout(transitionTimer.current);
      root.classList.add(TRANSITION_CLASS);
      transitionTimer.current = window.setTimeout(() => {
        root.classList.remove(TRANSITION_CLASS);
      }, TRANSITION_DURATION);
    }

    if (theme === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => () => window.clearTimeout(transitionTimer.current), []);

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

  const toggleTheme = useCallback(() => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  }, []);

  return {
    theme,
    setTheme,
    toggleTheme,
  };
}

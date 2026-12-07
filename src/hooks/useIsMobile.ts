import { useEffect, useState } from 'react';

/**
 * 视口是否处于移动端宽度（默认 ≤768px，与 glisse SidebarProvider 断点一致）。
 * 用于移动端把弹框降级为 Sheet 底部抽屉等交互。
 */
export function useIsMobile(breakpoint = 768) {
  const query = `(max-width: ${breakpoint - 0.02}px)`;
  const [isMobile, setIsMobile] = useState(() =>
    typeof window === 'undefined'
      ? false
      : window.matchMedia(query).matches
  );

  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    mq.addEventListener('change', onChange);
    setIsMobile(mq.matches);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);

  return isMobile;
}

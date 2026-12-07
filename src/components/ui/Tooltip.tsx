import {
  cloneElement,
  isValidElement,
  ReactElement,
  ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Glass } from 'glisse';

interface TooltipProps {
  content: ReactNode;
  children: ReactElement;
  placement?: 'top' | 'bottom';
}

type Placement = 'top' | 'bottom';

/** 触发元素与气泡的间距 */
const GAP = 8;
/** 气泡距视口边缘的最小间距 */
const EDGE = 8;

export function Tooltip({ content, children, placement = 'top' }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);

  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, {
        'aria-describedby': id,
      })
    : children;

  /**
   * 定位气泡：先居中于触发元素，再依据视口可用空间翻转（上下）与夹取（左右），
   * 最后读取实际渲染位置，抵消 transform / backdrop-filter / 顶层 dialog
   * 等祖先造成的 fixed 包含块偏移，保证边缘、角落与容器边界处完整可见。
   */
  const layoutBubble = useCallback(() => {
    const trigger = triggerRef.current;
    const bubble = bubbleRef.current;
    if (!trigger || !bubble) return;

    const t = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;

    let finalPlacement: Placement = placement;
    const spaceTop = t.top;
    const spaceBottom = vh - t.bottom;
    if (finalPlacement === 'top' && spaceTop < bh + GAP && spaceBottom > spaceTop) {
      finalPlacement = 'bottom';
    } else if (finalPlacement === 'bottom' && spaceBottom < bh + GAP && spaceTop > spaceBottom) {
      finalPlacement = 'top';
    }

    let left = t.left + t.width / 2 - bw / 2;
    left = Math.min(Math.max(left, EDGE), Math.max(EDGE, vw - EDGE - bw));

    let top = finalPlacement === 'top' ? t.top - GAP - bh : t.bottom + GAP;
    top = Math.min(Math.max(top, EDGE), Math.max(EDGE, vh - EDGE - bh));

    left = Math.round(left);
    top = Math.round(top);

    bubble.dataset.placement = finalPlacement;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;

    const rect = bubble.getBoundingClientRect();
    const dx = rect.left - left;
    const dy = rect.top - top;
    if (dx !== 0 || dy !== 0) {
      bubble.style.left = `${Math.round(left - dx)}px`;
      bubble.style.top = `${Math.round(top - dy)}px`;
    }
  }, [placement]);

  // 气泡挂到最近的顶层 <dialog> 内（避免被 top-layer 遮挡），否则挂到 body（逃逸 overflow: hidden）
  useLayoutEffect(() => {
    let node: HTMLElement | null = triggerRef.current?.parentElement ?? null;
    while (node && node.tagName !== 'DIALOG') node = node.parentElement;
    setPortalRoot(node ?? document.body);
  }, []);

  // 打开后于绘制前定位；滚动 / 缩放时跟随，保证临界位置始终完整
  useLayoutEffect(() => {
    if (!open || !portalRoot) return;
    layoutBubble();
    window.addEventListener('resize', layoutBubble);
    window.addEventListener('scroll', layoutBubble, true);
    return () => {
      window.removeEventListener('resize', layoutBubble);
      window.removeEventListener('scroll', layoutBubble, true);
    };
  }, [open, portalRoot, layoutBubble, content]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <span
      ref={triggerRef}
      className="app-tooltip"
      data-open={open ? 'true' : 'false'}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
    >
      {child}
      {portalRoot &&
        createPortal(
          <Glass
            ref={bubbleRef}
            className="app-tooltip__bubble"
            role="tooltip"
            id={id}
            data-open={open ? 'true' : 'false'}
          >
            <span className="app-tooltip__bubble-inner">{content}</span>
          </Glass>,
          portalRoot,
        )}
    </span>
  );
}

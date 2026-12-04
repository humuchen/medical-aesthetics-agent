import { useEffect, useState, type ReactNode } from 'react';
import { Glass } from 'glisse';
import { CircleCheck, TriangleAlert, CircleX, X } from 'lucide-react';

type ToastKind = 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  closing?: boolean;
}

let items: ToastItem[] = [];
let sequence = 0;
const listeners = new Set<() => void>();

const AUTO_DISMISS_MS = 3200;
const CLOSE_ANIMATION_MS = 220;

function notify() {
  listeners.forEach((listener) => listener());
}

function remove(id: number) {
  items = items.filter((item) => item.id !== id);
  notify();
}

function dismiss(id: number) {
  const target = items.find((item) => item.id === id);
  if (!target || target.closing) return;
  items = items.map((item) => (item.id === id ? { ...item, closing: true } : item));
  notify();
  window.setTimeout(() => remove(id), CLOSE_ANIMATION_MS);
}

function push(kind: ToastKind, message: string) {
  const id = ++sequence;
  items = [...items, { id, kind, message }];
  notify();
  window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
}

export const toast = {
  success: (message: string) => push('success', message),
  warning: (message: string) => push('warning', message),
  error: (message: string) => push('error', message),
};

const KIND_ICON: Record<ToastKind, ReactNode> = {
  success: <CircleCheck size={15} strokeWidth={2.2} />,
  warning: <TriangleAlert size={15} strokeWidth={2.2} />,
  error: <CircleX size={15} strokeWidth={2.2} />,
};

export function ToastViewport() {
  const [visibleItems, setVisibleItems] = useState<ToastItem[]>(items);

  useEffect(() => {
    const listener = () => setVisibleItems([...items]);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (visibleItems.length === 0) return null;

  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {visibleItems.map((item) => (
        <Glass
          key={item.id}
          className={`toast-item toast-item--${item.kind}${item.closing ? ' toast-item--closing' : ''}`}
        >
          <span className="toast-item__icon" aria-hidden="true">
            {KIND_ICON[item.kind]}
          </span>
          <span className="toast-item__message">{item.message}</span>
          <button
            type="button"
            className="toast-item__close"
            aria-label="关闭提示"
            onClick={() => dismiss(item.id)}
          >
            <X size={12} strokeWidth={2.5} />
          </button>
        </Glass>
      ))}
    </div>
  );
}

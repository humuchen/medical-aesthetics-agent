import { useEffect, useState } from 'react';

type ToastKind = 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

let items: ToastItem[] = [];
let sequence = 0;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function dismiss(id: number) {
  items = items.filter((item) => item.id !== id);
  notify();
}

function push(kind: ToastKind, message: string) {
  const id = ++sequence;
  items = [...items, { id, kind, message }];
  notify();
  window.setTimeout(() => dismiss(id), 3200);
}

export const toast = {
  success: (message: string) => push('success', message),
  warning: (message: string) => push('warning', message),
  error: (message: string) => push('error', message),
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
        <div key={item.id} className={`toast-item toast-item--${item.kind}`}>
          {item.message}
        </div>
      ))}
    </div>
  );
}

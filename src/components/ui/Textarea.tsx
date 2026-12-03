import { useLayoutEffect, useRef, TextareaHTMLAttributes } from 'react';

interface TextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'defaultValue' | 'onChange'> {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onValueChange?: (value: string) => void;
  autosize?: { minRows?: number; maxRows?: number };
}

export function Textarea({
  value,
  defaultValue,
  onChange,
  onValueChange,
  autosize,
  className = '',
  ...rest
}: TextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const minRows = autosize?.minRows ?? 3;
  const maxRows = autosize?.maxRows ?? 8;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !autosize) return;
    const styles = window.getComputedStyle(element);
    const lineHeight = parseFloat(styles.lineHeight) || 20;
    const padding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const min = minRows * lineHeight + padding;
    const max = maxRows * lineHeight + padding;
    element.style.height = 'auto';
    element.style.height = `${Math.min(Math.max(element.scrollHeight, min), max)}px`;
  }, [value, autosize, minRows, maxRows]);

  return (
    <textarea
      ref={ref}
      className={`app-textarea ${className}`}
      value={value}
      defaultValue={defaultValue}
      onChange={(event) => {
        onChange?.(event.target.value);
        onValueChange?.(event.target.value);
      }}
      {...rest}
    />
  );
}

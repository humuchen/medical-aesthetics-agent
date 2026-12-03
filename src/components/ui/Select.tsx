import type { CSSProperties } from 'react';
import { Combobox, type ComboboxItem } from 'glisse';

interface SelectProps {
  items: ComboboxItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  size?: 'sm' | 'md' | 'lg';
  style?: CSSProperties;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  name?: string;
  'aria-label'?: string;
}

export function Select({ items, value, onValueChange, ...props }: SelectProps) {
  return (
    <Combobox
      {...props}
      items={items}
      value={value ?? null}
      onValueChange={(next) => {
        if (next !== null) onValueChange?.(next);
      }}
      readOnly
      empty="无匹配项"
    />
  );
}

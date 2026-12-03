import { HTMLAttributes, ReactNode } from 'react';

interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  theme?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  variant?: 'outline' | 'light';
  size?: 'small' | 'medium';
  icon?: ReactNode;
}

export function Tag({
  theme = 'default',
  variant = 'outline',
  size = 'medium',
  icon,
  className = '',
  children,
  ...rest
}: TagProps) {
  return (
    <span
      className={`app-tag app-tag--${theme} app-tag--${variant} app-tag--${size} ${className}`}
      {...rest}
    >
      {icon && <span className="app-tag__icon">{icon}</span>}
      {children}
    </span>
  );
}

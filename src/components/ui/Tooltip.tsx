import { cloneElement, isValidElement, ReactElement, ReactNode, useId, useState } from 'react';

interface TooltipProps {
  content: ReactNode;
  children: ReactElement;
  placement?: 'top' | 'bottom';
}

export function Tooltip({ content, children, placement = 'top' }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const id = useId();

  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, {
        'aria-describedby': id,
      })
    : children;

  return (
    <span
      className="app-tooltip"
      data-open={open ? 'true' : 'false'}
      data-placement={placement}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
    >
      {child}
      <span className="app-tooltip__bubble" role="tooltip" id={id}>
        {content}
      </span>
    </span>
  );
}

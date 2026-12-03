import { cloneElement, isValidElement, ReactElement, ReactNode, useState } from 'react';
import { Button, Dialog } from 'glisse';

interface PopconfirmProps {
  content: ReactNode;
  onConfirm: () => void;
  children: ReactElement;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

export function Popconfirm({
  content,
  onConfirm,
  children,
  confirmText = '确认',
  cancelText = '取消',
  destructive = true,
}: PopconfirmProps) {
  const [open, setOpen] = useState(false);

  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<{ onClick?: (event: React.MouseEvent) => void }>, {
        onClick: (event: React.MouseEvent) => {
          event.stopPropagation();
          setOpen(true);
        },
      })
    : children;

  return (
    <>
      {trigger}
      <Dialog
        open={open}
        title={content}
        description="此操作确认后立即执行"
        actions={
          <>
            <Button onClick={() => setOpen(false)}>{cancelText}</Button>
            <Button
              variant="filled"
              destructive={destructive}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmText}
            </Button>
          </>
        }
        onOpenChange={setOpen}
      />
    </>
  );
}

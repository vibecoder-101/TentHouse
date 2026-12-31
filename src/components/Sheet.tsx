import { useEffect, useRef } from 'react';
import './admin.css';

/**
 * A centred dialog on large screens and a bottom sheet on phones. It always scrolls when it is
 * taller than the screen. The native element supplies focus trapping, Esc and Android's back button.
 */
export function Sheet({ onClose, dismissable = false, className = '', children, ...rest }: {
  onClose: () => void;
  /** Close when the area outside is tapped. Leave off for forms, where a stray tap would lose what was typed. */
  dismissable?: boolean;
  className?: string;
  children: React.ReactNode;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'data-testid'?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
  }, []);

  // onClose, not onCancel: dismissing a photo picker inside a dialog also fires "cancel" on it.
  return (
    <dialog
      ref={ref}
      className={`sheet ${className}`}
      onClose={onClose}
      onClick={(e) => {
        if (dismissable && e.target === e.currentTarget) onClose();
      }}
      {...rest}
    >
      {children}
    </dialog>
  );
}

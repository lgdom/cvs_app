import { useEffect, useId, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close('cancel');
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const result = dialog.returnValue;
    dialog.returnValue = '';
    if (result === 'confirm') onConfirm();
    else onCancel();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto w-[min(92vw,400px)] rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-sheet)] text-[var(--ink-primary)] p-6"
    >
      <h1 id={titleId} className="text-lg font-bold text-[var(--ink-primary)]">
        {title}
      </h1>
      <p className="mt-2 text-sm text-[var(--ink-secondary)] leading-relaxed">{message}</p>
      <form method="dialog" className="mt-6 flex justify-end gap-2.5">
        <button
          value="cancel"
          autoFocus
          className="min-h-11 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-4 py-2 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
        >
          {cancelLabel}
        </button>
        <button
          value="confirm"
          className={`min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-white ${
            danger ? 'bg-[var(--brand)] hover:bg-[var(--brand-hover)]' : 'bg-[var(--ink-primary)]'
          }`}
        >
          {confirmLabel}
        </button>
      </form>
    </dialog>
  );
}

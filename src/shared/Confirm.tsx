import { useEffect, useId, useRef, type ReactNode } from "react";

/** An in-app confirmation, used instead of the browser's own dialogs. */
export function Confirm({
  open, title, children, confirmLabel, danger = false, confirmDisabled = false, onConfirm, onCancel, other,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Holds the main choice back, such as until a box is ticked */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** A third choice, between Cancel and the main one */
  other?: { label: string; onClick: () => void };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); onCancel(); }} aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      <div className="confirm-body">{children}</div>
      <div className="actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
        {other && <button type="button" className="btn" onClick={other.onClick}>{other.label}</button>}
        <button type="button" className={danger ? "btn btn-danger" : "btn"} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}

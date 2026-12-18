// "Weigh-in deleted. Undo": a way back from something that went straight away. One at a time; a newer one
// takes its place, and it goes by itself after a while or when the screen changes.
import { useEffect, useSyncExternalStore } from "react";

interface Offer { id: number; text: string; undo: () => Promise<void> | void }

let current: Offer | null = null;
let next = 1;
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

/** Offers a way back from what just happened, such as "Weigh-in on 5 Nov deleted." */
export function offerUndo(text: string, undo: () => Promise<void> | void): void {
  current = { id: next++, text, undo };
  tell();
}

export function clearUndo(): void {
  if (!current) return;
  current = null;
  tell();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** How long an offer stays */
export const UNDO_MS = 30_000;

/** `raised` sits it above the rest timer during a workout. */
export function UndoBar({ raised = false }: { raised?: boolean }) {
  const offer = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!offer) return;
    const timer = window.setTimeout(() => { if (current?.id === offer.id) clearUndo(); }, UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [offer]);
  // Leaving the screen drops it
  useEffect(() => () => clearUndo(), []);
  if (!offer) return null;
  return (
    <div className={`undo-bar${raised ? " is-raised" : ""}`} aria-live="polite">
      <span>{offer.text}</span>
      <button type="button" className="btn btn-quiet btn-small" onClick={() => { clearUndo(); void offer.undo(); }}>Undo</button>
    </div>
  );
}

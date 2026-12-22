import { useRef, useState } from "react";
import type { Programme } from "../formats/programme.ts";
import type { DraftState } from "./useDraft.ts";

export interface History {
  /** Makes a change that Undo can take back. Typing in one box counts as one change until you move on. */
  update: (change: (p: Programme) => Programme, key?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

const LIMIT = 100;
/** Changes with the same key this close together are one step: typing "100" isn't three. */
const TOGETHER_MS = 1500;

/** Undo and redo for the wide builder, on top of the draft (which still keeps every change straight away). */
export function useHistory(draft: DraftState): History {
  const past = useRef<Programme[]>([]);
  const future = useRef<Programme[]>([]);
  const last = useRef<{ key: string; at: number } | null>(null);
  const [, setTick] = useState(0);
  const bump = () => setTick((n) => n + 1);

  const update: History["update"] = (change, key) => {
    // The draft hands over its latest programme, so quick changes one after another build on each other
    draft.update((before) => {
      const next = change(before);
      if (next === before) return before;
      const now = Date.now();
      const together = key !== undefined && last.current?.key === key && now - last.current.at < TOGETHER_MS;
      if (!together) past.current = [...past.current, before].slice(-LIMIT);
      last.current = key !== undefined ? { key, at: now } : null;
      future.current = [];
      return next;
    });
    bump();
  };

  const step = (from: React.MutableRefObject<Programme[]>, to: React.MutableRefObject<Programme[]>) => {
    const target = from.current.at(-1);
    if (!target) return;
    draft.update((current) => {
      from.current = from.current.slice(0, -1);
      to.current = [...to.current, current];
      last.current = null;
      return target;
    });
    bump();
  };

  return {
    update,
    undo: () => step(past, future),
    redo: () => step(future, past),
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
  };
}

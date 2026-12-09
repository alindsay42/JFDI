// Whether this is the home PC (a wide screen with a mouse) rather than a tablet or phone. Changes that affect
// the whole household, such as removing a person or restoring a backup, are made on the PC.
import { useSyncExternalStore } from "react";

export const PC_QUERY = "(min-width: 1280px) and (hover: hover) and (pointer: fine)";

const query = () => (typeof matchMedia === "undefined" ? null : matchMedia(PC_QUERY));

export const isPC = () => query()?.matches ?? false;

function subscribe(cb: () => void) {
  const q = query();
  q?.addEventListener("change", cb);
  return () => q?.removeEventListener("change", cb);
}

export function usePC(): boolean {
  return useSyncExternalStore(subscribe, isPC);
}

// Keeps this device in step with the home PC while the app is open: on opening, every 30 seconds, a few
// seconds after any change, and on coming back online or back on screen. Going off screen notes what's
// changed, so each change keeps the time it was made.
import Dexie from "dexie";
import type { JfdiDatabase } from "../store/db.ts";
import { getConfig, scan, syncOnce, type SyncResult } from "./sync.ts";

let running: Promise<SyncResult | null> | null = null;

/** One sync now, unless one's already under way. Failures are kept for the status line, not thrown. */
export function syncNow(db: JfdiDatabase): Promise<SyncResult | null> {
  running ??= (async () => {
    if (!(await getConfig(db))) return null;
    try {
      return await syncOnce(db, db.name);
    } catch (err) {
      await db.syncState.bulkPut([
        { key: "lastError", value: err instanceof Error ? err.message : String(err) },
        { key: "lastAttemptAt", value: Date.now() },
      ]);
      return null;
    }
  })().finally(() => { running = null; });
  return running;
}

export function startSyncing(db: JfdiDatabase): void {
  const visible = () => document.visibilityState === "visible";
  const tick = () => { if (visible()) void syncNow(db); };
  tick();
  setInterval(tick, 30_000);
  addEventListener("online", tick);
  document.addEventListener("visibilitychange", () => {
    if (visible()) tick();
    else void getConfig(db).then((c) => (c ? scan(db) : undefined)).catch(() => undefined);
  });
  // A change made here goes a few seconds later; the sync's own notes don't count as changes
  let timer: ReturnType<typeof setTimeout> | undefined;
  Dexie.on("storagemutated", (parts: Record<string, unknown>) => {
    const changed = Object.keys(parts).filter((p) => p.startsWith(`idb://${db.name}/`) && !/\/sync(Meta|State)\//.test(p));
    if (!changed.length) return;
    clearTimeout(timer);
    timer = setTimeout(tick, 3000);
  });
}

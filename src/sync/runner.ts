// Keeps this device in step with the home PC while the app is open. The device keeps a request open with the
// PC that comes back the moment another device sends a change, so changes arrive within a second or two; and
// a change made here goes a second later. While that request is held, the PC is known to be there (the green
// dot); if it fails, the PC can't be reached (the orange dot), and the device tries again every few seconds,
// with a separate timer as well, so a device opened before the PC is switched on still finds it.
// Going off screen notes what's changed, so each change keeps the time it was made.
import Dexie from "dexie";
import { useSyncExternalStore } from "react";
import type { JfdiDatabase } from "../store/db.ts";
import { getConfig, heardUpTo, scan, syncOnce, waitForChange, type SyncResult } from "./sync.ts";

/** Whether this device can reach the home PC: "none" when it doesn't sync, "checking" until it knows. */
export type Link = "none" | "checking" | "on" | "off";

let link: Link = "checking";
/** Read through a function, since it changes while the loop below awaits */
const linkNow = (): Link => link;
const listeners = new Set<() => void>();
function setLink(next: Link) {
  if (next === link) return;
  link = next;
  for (const l of listeners) l();
}

/** The link to the home PC, kept live. */
export function useLink(): Link {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    linkNow,
  );
}

let running: Promise<SyncResult | null> | null = null;
let queued: Promise<SyncResult | null> | null = null;

/**
 * One sync now. If one's already under way, another follows it, since a change made meanwhile may have missed
 * it and would otherwise wait for the next change from elsewhere. Failures are kept for the status line, not thrown.
 */
export function syncNow(db: JfdiDatabase): Promise<SyncResult | null> {
  if (running) {
    queued ??= running.then(() => { queued = null; return syncNow(db); });
    return queued;
  }
  running = (async () => {
    if (!(await getConfig(db))) { setLink("none"); return null; }
    try {
      const r = await syncOnce(db, db.name);
      setLink("on");
      return r;
    } catch (err) {
      setLink("off");
      await db.syncState.bulkPut([
        { key: "lastError", value: err instanceof Error ? err.message : String(err) },
        { key: "lastAttemptAt", value: Date.now() },
      ]);
      return null;
    }
  })().finally(() => { running = null; });
  return running;
}

// The watch loop sleeps between tries; anything that should make it look again at once wakes it
let wakeWatch = () => {};
const nap = (ms: number) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  wakeWatch = () => { clearTimeout(timer); resolve(); };
});

/** Look again now: just connected or disconnected, back on screen, or back online. */
export function nudgeSync(): void {
  wakeWatch();
}

async function watch(db: JfdiDatabase): Promise<never> {
  for (;;) {
    if (document.visibilityState !== "visible") { await nap(60_000); continue; }
    const config = await getConfig(db).catch(() => null);
    if (!config) { setLink("none"); await nap(60_000); continue; }
    // Not connected yet, or the PC was away: a plain sync every few seconds until it answers
    if (linkNow() !== "on") { await syncNow(db); if (linkNow() === "off") { await nap(5000); continue; } }
    try {
      const since = await heardUpTo(db);
      const news = await waitForChange(config, db.name, since);
      setLink("on");
      if (news === null) await nap(30_000); // an older sync program: check every 30 seconds instead
      if (news && news.seq < since) await db.syncState.put({ key: "seq", value: 0 }); // the PC started afresh
      if (news === null || news.seq !== since) await syncNow(db);
      if (linkNow() === "off") await nap(5000);
    } catch {
      // Stopped syncing meanwhile, or the PC went away
      if (!(await getConfig(db).catch(() => null))) continue;
      setLink("off");
      await nap(5000);
      await syncNow(db);
    }
  }
}

/** How often a device that can't reach the PC tries again on its own, whatever the watch loop is waiting on */
export const RETRY_MS = 15_000;

export function startSyncing(db: JfdiDatabase): void {
  void watch(db);
  // A second, separate try while the dot is orange, so the PC coming on is always noticed
  setInterval(() => {
    if (document.visibilityState !== "visible" || linkNow() !== "off") return;
    void syncNow(db).then(() => { if (linkNow() === "on") nudgeSync(); });
  }, RETRY_MS);
  addEventListener("online", nudgeSync);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") nudgeSync();
    else void getConfig(db).then((c) => (c ? scan(db) : undefined)).catch(() => undefined);
  });
  // A change made here goes a second later; the sync's own notes don't count as changes
  let timer: ReturnType<typeof setTimeout> | undefined;
  Dexie.on("storagemutated", (parts: Record<string, unknown>) => {
    const changed = Object.keys(parts).filter((p) => p.startsWith(`idb://${db.name}/`) && !/\/sync(Meta|State)\//.test(p));
    if (!changed.length) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (document.visibilityState === "visible") void syncNow(db); }, 1000);
  });
}

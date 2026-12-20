// Syncing with the home PC (docs: the sync and dashboard spec). Every device keeps its full copy and works
// alone; when the PC can be reached, changes go both ways.
//
// How a change is found: each pass compares every synced record with how it looked last time (a hash kept in
// syncMeta). Anything new, changed or gone is marked pending, with the time it was noticed. Pending changes go
// to the PC, which takes a change to the copy the device last heard of, settles a clash between two devices
// (a day's record keeps both; anything else keeps the later change, with the times put right for a device
// whose clock is out), and sends back everything this device hasn't had, including its copy of anything it
// turned down. A change from the PC is taken unless this device changed the same record since.
import type { JfdiDatabase, SyncMeta } from "../store/db.ts";

export const SYNCED_TABLES = ["profiles", "programmes", "sessions", "days", "weighIns", "settings"] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** Settings that belong to this device, not the household */
const DEVICE_SETTINGS = new Set(["currentProfile", "seenVersion", "testCopyDemoLoaded", "lastBackupAt", "lastChangeAt", "beforeRestore"]);

type Row = Record<string, unknown>;
type Key = string | [string, string];

/** Whether a record is shared with the other devices. A workout in progress stays here until it's finished. */
export function isSynced(table: SyncedTable, r: Row): boolean {
  if (table === "settings") return !DEVICE_SETTINGS.has(r.key as string);
  if (table === "sessions") return r.status !== "active";
  return true;
}

export function keyOf(table: SyncedTable, r: Row): Key {
  if (table === "settings") return r.key as string;
  if (table === "sessions") return [r.profile as string, r.id as string];
  if (table === "days" || table === "weighIns") return [r.profile as string, r.date as string];
  return r.id as string;
}

export const metaKey = (table: string, key: unknown) => `${table}|${JSON.stringify(key)}`;

/** The same record always gives the same text, whatever order its fields were written in. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().filter((k) => (v as Row)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson((v as Row)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** A short fingerprint of a record (cyrb53). */
export function hashOf(v: unknown): string {
  const s = stableJson(v);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const tables = (db: JfdiDatabase) => SYNCED_TABLES.map((t) => db.table(t));

/** Marks everything that's changed since the last pass as waiting to go to the PC. Returns how many are waiting. */
export async function scan(db: JfdiDatabase, now = Date.now()): Promise<number> {
  return db.transaction("rw", [...tables(db), db.syncMeta], async () => {
    const seen = new Set<string>();
    const metas = new Map((await db.syncMeta.toArray()).map((m) => [m.k, m]));
    const writes: SyncMeta[] = [];
    for (const table of SYNCED_TABLES) {
      for (const r of (await db.table(table).toArray()) as Row[]) {
        if (!isSynced(table, r)) continue;
        const k = metaKey(table, keyOf(table, r));
        seen.add(k);
        const hash = hashOf(r);
        const m = metas.get(k);
        if (!m || m.deleted || m.hash !== hash) writes.push({ k, hash, at: now, pending: true });
      }
    }
    for (const m of metas.values()) if (!seen.has(m.k) && !m.deleted) writes.push({ k: m.k, hash: "", at: now, pending: true, deleted: true });
    await db.syncMeta.bulkPut(writes);
    return db.syncMeta.filter((m) => m.pending).count();
  });
}

/** A pairing code as the PC shows it (ABCD-2345), however it was typed: spaces, no dash, small letters. */
export function tidyCode(code: string): string {
  const bare = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return bare.length === 8 ? `${bare.slice(0, 4)}-${bare.slice(4)}` : code.trim().toUpperCase();
}

export interface SyncConfig {
  /** The PC's address, such as 192.168.1.20:8765 */
  address: string;
  /** The pairing code the PC shows */
  code: string;
}

export interface Change {
  table: SyncedTable;
  key: Key;
  at: number;
  value?: Row;
  deleted?: boolean;
}

/** The PC's address as a URL: a plain address gets http:// and the usual port. */
export function urlOf(address: string): string {
  const a = address.trim().replace(/\/+$/, "");
  const withScheme = /^https?:\/\//.test(a) ? a : `http://${a}`;
  return /:\d+$/.test(withScheme.replace(/^https?:\/\//, "")) ? withScheme : `${withScheme}:8765`;
}

export type Fetch = typeof fetch;

async function call<T>(config: SyncConfig, path: string, space: string, f: Fetch, body?: unknown, wait = 15000, query = ""): Promise<T> {
  let res: Response;
  try {
    res = await f(`${urlOf(config.address)}${path}?space=${encodeURIComponent(space)}${query}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${tidyCode(config.code)}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(wait),
    });
  } catch {
    throw new SyncError("Can't reach the home PC");
  }
  const out = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new SyncError(out.error ?? `The home PC answered ${res.status}`);
  return out as T;
}

export class SyncError extends Error {}

/**
 * Waits until the PC has something newer than `since` (up to about 25 seconds), and says how far it's got.
 * Null from an older sync program that can't wait: the device then checks now and then instead.
 */
export async function waitForChange(config: SyncConfig, space: string, since: number, f: Fetch = fetch): Promise<{ seq: number } | null> {
  try {
    return await call<{ seq: number }>(config, "/api/wait", space, f, undefined, 40_000, `&since=${since}`);
  } catch (err) {
    if (err instanceof SyncError && err.message === "Not found") return null;
    throw err;
  }
}

/** How far this device has heard from the PC */
export async function heardUpTo(db: JfdiDatabase): Promise<number> {
  return ((await get(db, "seq")) as number | undefined) ?? 0;
}

/** Asks the PC whether it's there and how much it already holds for this app. */
export async function hello(config: SyncConfig, space: string, f: Fetch = fetch): Promise<{ records: number }> {
  // Long enough to answer Chrome's "reach devices on your network" question, which holds the request meanwhile
  return call(config, "/api/hello", space, f, undefined, 120_000);
}

const get = async (db: JfdiDatabase, key: string) => (await db.syncState.get(key))?.value;

export async function getConfig(db: JfdiDatabase): Promise<SyncConfig | null> {
  return ((await get(db, "config")) as SyncConfig | undefined) ?? null;
}

export interface SyncResult { sent: number; received: number; turnedDown: number }

/**
 * One pass: find what's changed, send it, and take in what's new from the PC. `space` keeps this app's data
 * apart from the test copy's and the test versions' on the same PC.
 */
export async function syncOnce(db: JfdiDatabase, space: string, f: Fetch = fetch, now = Date.now()): Promise<SyncResult> {
  const config = await getConfig(db);
  if (!config) throw new SyncError("Not connected to a home PC");
  await scan(db, now);
  const since = ((await get(db, "seq")) as number | undefined) ?? 0;
  const pending = await db.syncMeta.filter((m) => m.pending).toArray();
  const changes: Change[] = [];
  for (const m of pending) {
    const bar = m.k.indexOf("|");
    const table = m.k.slice(0, bar) as SyncedTable, key = JSON.parse(m.k.slice(bar + 1)) as Key;
    if (m.deleted) changes.push({ table, key, at: m.at, deleted: true });
    else {
      const value = (await db.table(table).get(key)) as Row | undefined;
      if (value) changes.push({ table, key, at: m.at, value });
    }
  }
  const answer = await call<{ seq: number; changes: Change[]; rejected: string[] }>(config, "/api/sync", space, f, { since, changes, clock: now });

  let received = 0;
  await db.transaction("rw", [...tables(db), db.syncMeta, db.syncState], async () => {
    // What was sent is now in step, unless it changed again meanwhile
    const sentAt = new Map(changes.map((c) => [metaKey(c.table, c.key), c.at]));
    for (const m of pending) if (sentAt.get(m.k) === m.at) await db.syncMeta.update(m.k, { pending: false });
    for (const c of answer.changes) {
      const k = metaKey(c.table, c.key);
      const m = await db.syncMeta.get(k);
      if (m?.pending && m.at > c.at) continue; // changed here since: this device's change goes next time
      if (m && !m.pending && (c.deleted ? m.deleted : m.hash === hashOf(c.value))) {
        // Already in step; the PC may have put the time right (a device clock that's out)
        if (m.at !== c.at) await db.syncMeta.put({ ...m, at: c.at });
        continue;
      }
      const table = db.table(c.table);
      if (c.deleted) await table.delete(c.key);
      else await table.put(c.value);
      await db.syncMeta.put({ k, hash: c.deleted ? "" : hashOf(c.value), at: c.at, pending: false, ...(c.deleted ? { deleted: true } : {}) });
      received++;
    }
    await db.syncState.bulkPut([{ key: "seq", value: answer.seq }, { key: "lastSyncAt", value: now }, { key: "lastError", value: null }]);
  });
  return { sent: changes.length - answer.rejected.length, received, turnedDown: answer.rejected.length };
}

export type FirstSync = "combine" | "use-pc";

/**
 * Connects this device. "combine" sends everything here to the PC and takes everything from it (where both
 * have the same record, this device's copy wins); "use-pc" replaces what's here with the PC's copy.
 */
export async function connect(db: JfdiDatabase, config: SyncConfig, first: FirstSync, space: string, f: Fetch = fetch): Promise<SyncResult> {
  await hello(config, space, f);
  await db.transaction("rw", [...tables(db), db.syncMeta, db.syncState], async () => {
    await db.syncMeta.clear();
    if (first === "use-pc") {
      for (const table of SYNCED_TABLES) {
        if (table === "settings") await db.settings.filter((s) => isSynced("settings", s as unknown as Row)).delete();
        else await db.table(table).filter((r: Row) => isSynced(table, r)).delete();
      }
    }
    await db.syncState.bulkPut([{ key: "config", value: config }, { key: "seq", value: 0 }, { key: "lastError", value: null }]);
  });
  return syncOnce(db, space, f);
}

/** Stops syncing. Everything stays on this device. */
export async function disconnect(db: JfdiDatabase): Promise<void> {
  await db.transaction("rw", [db.syncMeta, db.syncState], async () => {
    await db.syncMeta.clear();
    await db.syncState.clear();
  });
}

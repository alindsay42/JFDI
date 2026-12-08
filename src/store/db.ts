// The on-device database. Records are stored in the shapes defined in schema/, so a backup is
// just these records written out, and a restore reads them back (architecture.md, "Storage").
import Dexie, { type EntityTable, type Table } from "dexie";
import { upgradeProgramme, upgradeSession } from "../formats/upgrade.js";
import { TYPICAL_GYM, type Gym } from "./gym-templates.ts";
import { equipment } from "./household.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import type { JFDIProgrammeFile } from "../formats/generated/programme.ts";
import type { Day, Session, WeighIn } from "../formats/generated/log.ts";

/**
 * What this device last knew of one synced record. `k` is "table|key". `hash` is the record as last in step
 * with the PC (or as last seen here), `at` when it last changed, and `pending` that the PC hasn't had it yet.
 */
export interface SyncMeta {
  k: string;
  hash: string;
  at: number;
  pending: boolean;
  deleted?: boolean;
}

export interface Setting {
  key: string;
  value: unknown;
}

/** A log's sessions, days and weigh-ins are stored one per row, each tagged with whose it is. */
export type SessionRecord = Session & { profile: string };
export type DayRecord = Day & { profile: string };
export type WeighInRecord = WeighIn & { profile: string };

export class JfdiDatabase extends Dexie {
  profiles!: EntityTable<JFDIProfile, "id">;
  settings!: EntityTable<Setting, "key">;
  programmes!: EntityTable<JFDIProgrammeFile, "id">;
  sessions!: Table<SessionRecord, [string, string]>;
  days!: Table<DayRecord, [string, string]>;
  weighIns!: Table<WeighInRecord, [string, string]>;
  /** Syncing with the home PC: what each record looked like when last in step, and this device's sync settings */
  syncMeta!: Table<SyncMeta, string>;
  syncState!: EntityTable<Setting, "key">;

  constructor(name = "jfdi") {
    super(name);
    // Each version adds to the one before. Never edit a released version; add a new one with any upgrade code.
    this.version(1).stores({
      profiles: "id, name",
      settings: "key",
    });
    this.version(2).stores({
      programmes: "id",
      sessions: "[profile+id], profile, date",
      days: "[profile+date], profile",
      weighIns: "[profile+date], profile",
    });
    // Programme format 2 (week planner, workouts): upgrade stored programmes and logged prescriptions.
    this.version(3).stores({}).upgrade(async (tx) => {
      await tx.table("programmes").toCollection().modify((p, ref) => { ref.value = upgradeProgramme(p); });
      await tx.table("sessions").toCollection().modify((s, ref) => { ref.value = upgradeSession(s); });
    });
    // Gyms: a household that already has data keeps the kit the app came with, as its home gym
    this.version(4).stores({}).upgrade(async (tx) => {
      const gyms: Gym[] = [{ id: "home", kit: structuredClone(equipment) }];
      await tx.table("settings").put({ key: "gyms", value: gyms });
    });
    // Syncing with the home PC keeps its own notes on this device; nothing in them is ever synced
    this.version(5).stores({ syncMeta: "k", syncState: "key" });
    // A brand-new household starts with a typical home gym
    this.on("populate", (tx) => {
      const gyms: Gym[] = [{ id: "home", kit: structuredClone(TYPICAL_GYM) }];
      void tx.table("settings").add({ key: "gyms", value: gyms });
    });
  }
}

/**
 * The live app and every pull request's test version share one web address (alindsay42.github.io), and so
 * would share one database. Each test version gets its own, so trying a change can never touch real training data.
 */
export function databaseName(pathname: string): string {
  const preview = /\/pr-preview\/pr-(\d+)\//.exec(pathname);
  if (preview) return `jfdi-test-pr-${preview[1]}`;
  return isTestCopy(pathname) ? "jfdi-test-copy" : "jfdi";
}

/** Whether this is the standing test copy at /test/, a copy of the live app with its own data to try things in. */
export function isTestCopy(pathname: string): boolean {
  return /\/test\//.test(pathname) && !/\/pr-preview\//.test(pathname);
}

/** The pull request number when this is a test version, otherwise null. */
export function testVersion(pathname: string): number | null {
  const preview = /\/pr-preview\/pr-(\d+)\//.exec(pathname);
  return preview ? Number(preview[1]) : null;
}

export const db = new JfdiDatabase(databaseName(typeof location === "undefined" ? "/" : location.pathname));

/** Ask the browser to keep this site's data even when the device is short of space. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}

/** Remembers when anything last changed, for the backup reminder. Call inside the write's transaction. */
export async function markChanged(db: JfdiDatabase, now = new Date()): Promise<void> {
  await db.settings.put({ key: "lastChangeAt", value: now.toISOString() });
}

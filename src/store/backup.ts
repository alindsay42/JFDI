// Backup, restore, and importing from Rebuild Log (requirement DA-1).
import type { JFDIBackup } from "../formats/generated/backup.ts";
import type { JFDITrainingLog } from "../formats/generated/log.ts";
import { convertRebuildLog } from "../formats/rebuild-log.js";
import { upgradeBackup } from "../formats/upgrade.js";
import { validateBackup, validateLog } from "../formats/validate.js";
import { combine, type Counts } from "../engine/restore.ts";
import { markChanged, type DayRecord, type JfdiDatabase, type SessionRecord, type WeighInRecord } from "./db.ts";
import { getOwnExercises, loadOwnExercises } from "./exercises.ts";
import { getGyms } from "./gyms.ts";
import { getPeople, setPeopleOrderIn } from "./profiles.ts";
import { bundledLibrary, equipment, library } from "./household.ts";
import { localDate, syncBundledProgrammes } from "./programmes.ts";

const strip = <T extends { profile: string }>({ profile: _p, ...rest }: T) => rest;

/** One person's training log, put back together from the database. */
export async function logFor(db: JfdiDatabase, profile: string): Promise<JFDITrainingLog> {
  const [sessions, days, weighIns] = await Promise.all([
    db.sessions.where("profile").equals(profile).sortBy("startedAt"),
    db.days.where("profile").equals(profile).sortBy("date"),
    db.weighIns.where("profile").equals(profile).sortBy("date"),
  ]);
  return {
    format: "jfdi-log",
    formatVersion: 2,
    profile,
    sessions: sessions.map(strip),
    days: days.map(strip),
    bodyweight: weighIns.map(strip),
  };
}

/** Everything the app holds, as one backup file. */
export async function buildBackup(db: JfdiDatabase, app: { version: string; commit?: string }, now = new Date()): Promise<JFDIBackup> {
  return db.transaction("r", [db.profiles, db.programmes, db.sessions, db.days, db.weighIns, db.settings], async () => {
    // In the order they're arranged on Who's training, so a restore keeps it
    const profiles = await getPeople(db);
    const exercises = await getOwnExercises(db);
    return {
      format: "jfdi-backup",
      formatVersion: 2,
      exportedAt: now.toISOString(),
      app,
      profiles,
      programmes: await db.programmes.toArray(),
      gyms: await getGyms(db),
      ...(exercises.length ? { exercises } : {}),
      logs: await Promise.all(profiles.map((p) => logFor(db, p.id))),
    } as JFDIBackup;
  });
}

export function backupFileName(now = new Date()): string {
  return `jfdi-backup-${localDate(now)}.json`;
}

export class BackupError extends Error {
  readonly problems: string[];
  constructor(message: string, problems: string[] = []) {
    super(message);
    this.name = "BackupError";
    this.problems = problems;
  }
}

/** Reads a backup file's text. Throws a BackupError, in words, if it isn't a J.F.D.I. backup or fails a check. */
/**
 * A file check's problem in plainer words: "backup schema: /logs/0/sessions/0/date must match format "date""
 * becomes "In the file, logs 1, sessions 1, date: isn't a real date". Anything else is left as it is.
 */
export function plainProblem(text: string): string {
  const m = /^(?:[\w ]*?)schema: (\S+) (.*)$/.exec(text);
  if (!m) return text;
  const where: string[] = [];
  for (const p of m[1]!.split("/").filter(Boolean)) {
    if (/^\d+$/.test(p) && where.length) where[where.length - 1] += ` ${Number(p) + 1}`;
    else where.push(p.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
  }
  const what = m[2]!
    .replace(/^must match format "date(-time)?"$/, "isn't a real date")
    .replace(/^must have required property '(.+)'$/, "is missing its $1")
    .replace(/^must be <= (\S+)$/, "is more than $1")
    .replace(/^must be >= (\S+)$/, "is less than $1")
    .replace(/^must be equal to constant$/, "isn't what this app expects")
    .replace(/^must NOT have additional properties$/, "has something this app doesn't know")
    .replace(/^must be (string|number|integer|object|array|boolean)$/, "is the wrong kind of value");
  return `In the file, ${where.length ? where.join(", ") : "the whole file"}: ${what}`;
}

export function parseBackup(text: string): JFDIBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError("This file isn't a backup: it can't be read as JSON.");
  }
  const format = (data as { format?: unknown; app?: unknown } | null)?.format;
  if (format !== "jfdi-backup") {
    if ((data as { app?: unknown } | null)?.app === "rebuild-log")
      throw new BackupError("This is a Rebuild Log backup. Use Import from Rebuild Log instead.");
    throw new BackupError("This file isn't a J.F.D.I. backup.");
  }
  const version = (data as { formatVersion?: unknown }).formatVersion;
  if (typeof version === "number" && version > 2) {
    const app = (data as { app?: { version?: unknown } }).app?.version;
    throw new BackupError(`This backup was made by a newer version of the app${typeof app === "string" ? ` (${app})` : ""}. Update the app on this device first: close it and open it again, or use Update now when it's offered. Then choose the backup again.`);
  }
  const upgraded = upgradeBackup(data);
  const problems = validateBackup(upgraded, { equipment, library: bundledLibrary });
  if (problems.length) throw new BackupError("This backup has problems, so nothing was restored.", problems.map(plainProblem));
  return upgraded as JFDIBackup;
}

/**
 * Replaces everything on this device with the backup. All or nothing. `backedUp` (the default) records that
 * the device now matches a backup file, so the "time for a backup" reminder resets.
 */
export async function restoreBackup(db: JfdiDatabase, backup: JFDIBackup, { backedUp = true } = {}): Promise<void> {
  await db.transaction("rw", [db.profiles, db.programmes, db.sessions, db.days, db.weighIns, db.settings], async () => {
    await Promise.all([db.profiles.clear(), db.programmes.clear(), db.sessions.clear(), db.days.clear(), db.weighIns.clear()]);
    await db.programmes.bulkAdd(backup.programmes);
    await db.profiles.bulkAdd(backup.profiles);
    for (const log of backup.logs) {
      const tag = <T,>(r: T) => ({ ...r, profile: log.profile });
      await db.sessions.bulkAdd(log.sessions.map(tag) as SessionRecord[]);
      await db.days.bulkAdd(log.days.map(tag) as DayRecord[]);
      await db.weighIns.bulkAdd(log.bodyweight.map(tag) as WeighInRecord[]);
    }
    // Gyms come with the backup. One made before gyms existed came from a household using the kit the app
    // came with, so that becomes its home gym, as it does when an existing tablet updates
    await db.settings.put({ key: "gyms", value: backup.gyms?.length ? backup.gyms : [{ id: "home", kit: structuredClone(equipment) }] });
    if (backup.exercises?.length) await db.settings.put({ key: "exercises", value: backup.exercises });
    else await db.settings.delete("exercises");
    await setPeopleOrderIn(db, backup.profiles.map((p) => p.id));
    const current = (await db.settings.get("currentProfile"))?.value;
    if (typeof current === "string" && !backup.profiles.some((p) => p.id === current)) {
      await db.settings.put({ key: "currentProfile", value: null });
    }
    const stamp = new Date().toISOString();
    await db.settings.put({ key: "lastChangeAt", value: stamp });
    // The backup matches the device exactly, so nothing is waiting to be backed up.
    if (backedUp) await db.settings.put({ key: "lastBackupAt", value: stamp });
  });
  await loadOwnExercises(db);
  await syncBundledProgrammes(db);
}

/**
 * How a restore treats what's already on the device. "undo" puts back what was there before the last restore;
 * "import" is bringing in a Rebuild Log backup, which can be undone the same way.
 */
export type RestoreKind = "add" | "replace" | "undo" | "import";

/** What was on this device just before the last restore, kept on this device only so the restore can be undone. */
export interface BeforeRestore {
  at: string;
  kind: RestoreKind;
  /** When the backup that was restored was made (for an undo, when the restore it undid happened; for an import, whose history it went into) */
  from: string;
  backup: JFDIBackup;
  /** Everything just after it, to tell what was added since from what it brought (none before 0.41.0) */
  after?: JFDIBackup;
}

export const BEFORE_RESTORE = "beforeRestore";

/**
 * Restores a backup, first keeping a copy of everything on this device so it can be undone.
 * "add" keeps everything here and adds what the backup has that this device doesn't; "replace" makes this
 * device match the backup exactly.
 */
export async function restoreSafely(
  db: JfdiDatabase, file: JFDIBackup, kind: "add" | "replace", app: { version: string; commit?: string }, now = new Date(),
): Promise<{ added: Counts; renamed: Array<{ from: string; to: string }> } | null> {
  const here = await buildBackup(db, app, now);
  const combined = kind === "add" ? combine(here, file) : null;
  const before: BeforeRestore = { at: now.toISOString(), kind, from: file.exportedAt, backup: here };
  await db.settings.put({ key: BEFORE_RESTORE, value: before });
  await restoreBackup(db, combined ? combined.result : file, { backedUp: kind === "replace" });
  await db.settings.put({ key: BEFORE_RESTORE, value: { ...before, after: await buildBackup(db, app, now) } satisfies BeforeRestore });
  return combined ? { added: combined.added, renamed: combined.renamed } : null;
}

/** Puts back everything as it was before the last restore. It can itself be undone, which redoes the restore. */
export async function undoRestore(db: JfdiDatabase, app: { version: string; commit?: string }, now = new Date()): Promise<void> {
  const before = (await db.settings.get(BEFORE_RESTORE))?.value as BeforeRestore | undefined;
  if (!before) throw new BackupError("There's no restore to undo.");
  const here = await buildBackup(db, app, now);
  await db.settings.put({ key: BEFORE_RESTORE, value: { at: now.toISOString(), kind: "undo", from: before.at, backup: here } satisfies BeforeRestore });
  await restoreBackup(db, before.backup, { backedUp: false });
  await db.settings.put({
    key: BEFORE_RESTORE,
    value: { at: now.toISOString(), kind: "undo", from: before.at, backup: here, after: await buildBackup(db, app, now) } satisfies BeforeRestore,
  });
}

export interface ImportSummary {
  sessionsAdded: number;
  sessionsUpdated: number;
  daysAdded: number;
  weighInsAdded: number;
  /** Days and weigh-ins left alone because that date already had one */
  skipped: number;
  /** Anything that couldn't be brought across, such as an exercise with no match */
  problems: string[];
}

/** What a Rebuild Log backup would bring into one person's history, to ask about first. */
export interface ImportCheck {
  sessions: number;
  /** Other people whose history already has these sessions, with how many: importing would double them */
  elsewhere: Array<{ profile: string; name: string; sessions: number }>;
  /** Whether this person's history already has every one of them */
  alreadyHere: boolean;
}

/** Reads a Rebuild Log backup without bringing anything in, to say what an import would do. */
export async function checkRebuildLog(db: JfdiDatabase, profileId: string, text: string): Promise<ImportCheck> {
  const { log } = convertForImport(text, profileId);
  const ids = new Set(log.sessions.map((s) => s.id));
  const imported = await db.sessions.filter((s) => s.importedFrom === "rebuild-log" && ids.has(s.id)).toArray();
  const names = new Map((await db.profiles.toArray()).map((p) => [p.id, p.name]));
  const counts = new Map<string, number>();
  for (const s of imported) counts.set(s.profile, (counts.get(s.profile) ?? 0) + 1);
  const mine = counts.get(profileId) ?? 0;
  counts.delete(profileId);
  return {
    sessions: log.sessions.length,
    elsewhere: [...counts].map(([profile, n]) => ({ profile, name: names.get(profile) ?? profile, sessions: n })),
    alreadyHere: log.sessions.length > 0 && mine === log.sessions.length,
  };
}

/** Imports a Rebuild Log backup, first keeping a copy of everything on this device so it can be undone. */
export async function importRebuildLogSafely(
  db: JfdiDatabase, profileId: string, text: string, app: { version: string; commit?: string }, now = new Date(),
): Promise<ImportSummary> {
  convertForImport(text, profileId);
  const here = await buildBackup(db, app, now);
  const name = (await db.profiles.get(profileId))?.name ?? profileId;
  const summary = await importRebuildLog(db, profileId, text);
  const after = await buildBackup(db, app, now);
  await db.settings.put({ key: BEFORE_RESTORE, value: { at: now.toISOString(), kind: "import", from: name, backup: here, after } satisfies BeforeRestore });
  return summary;
}

function convertForImport(text: string, profileId: string): ReturnType<typeof convertRebuildLog> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError("This file can't be read. Choose the backup file saved from Rebuild Log.");
  }
  if ((data as { format?: unknown } | null)?.format === "jfdi-backup")
    throw new BackupError("This is a J.F.D.I. backup. Use Restore instead.");
  let converted: ReturnType<typeof convertRebuildLog>;
  try {
    converted = convertRebuildLog(data, profileId, library);
  } catch {
    throw new BackupError("This isn't a Rebuild Log backup. In Rebuild Log, use Backup to save one.");
  }
  const errors = validateLog(converted.log, { profiles: null, programmes: new Map(), library });
  if (errors.length) throw new BackupError("This backup couldn't be brought across, so nothing was imported.", errors);
  return converted;
}

/**
 * Brings a Rebuild Log backup into one person's history. Safe to repeat with a newer backup:
 * sessions from Rebuild Log are added or updated, and days and weigh-ins only fill dates that are empty.
 */
export async function importRebuildLog(db: JfdiDatabase, profileId: string, text: string): Promise<ImportSummary> {
  const { log, problems } = convertForImport(text, profileId);

  return db.transaction("rw", [db.profiles, db.sessions, db.days, db.weighIns, db.settings], async () => {
    if (!(await db.profiles.get(profileId))) throw new BackupError(`No profile "${profileId}"`);
    const summary: ImportSummary = { sessionsAdded: 0, sessionsUpdated: 0, daysAdded: 0, weighInsAdded: 0, skipped: 0, problems };
    for (const s of log.sessions) {
      const existing = await db.sessions.get([profileId, s.id]);
      if (existing && existing.importedFrom !== "rebuild-log") { summary.skipped++; continue; }
      await db.sessions.put({ ...s, profile: profileId });
      if (existing) summary.sessionsUpdated++;
      else summary.sessionsAdded++;
    }
    for (const d of log.days) {
      if (await db.days.get([profileId, d.date])) { summary.skipped++; continue; }
      await db.days.add({ ...d, profile: profileId });
      summary.daysAdded++;
    }
    for (const w of log.bodyweight) {
      if (await db.weighIns.get([profileId, w.date])) { summary.skipped++; continue; }
      await db.weighIns.add({ ...w, profile: profileId });
      summary.weighInsAdded++;
    }
    await markChanged(db);
    return summary;
  });
}

const DAY = 24 * 60 * 60 * 1000;
export const BACKUP_REMINDER_DAYS = 7;

/** A backup is due when something has changed since the last one, and that was a week or more ago (or never). */
export function backupDue(lastBackupAt: string | null, lastChangeAt: string | null, now = new Date()): boolean {
  if (!lastChangeAt) return false;
  if (!lastBackupAt) return true;
  return lastChangeAt > lastBackupAt && now.getTime() - Date.parse(lastBackupAt) >= BACKUP_REMINDER_DAYS * DAY;
}

export async function recordBackup(db: JfdiDatabase, now = new Date()): Promise<void> {
  await db.settings.put({ key: "lastBackupAt", value: now.toISOString() });
}

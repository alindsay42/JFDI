// Restoring a backup safely: what a restore would add or take away, and putting a backup together with what's
// already on the device so nothing here is lost.
import type { JFDIBackup } from "../formats/generated/backup.ts";

type Log = JFDIBackup["logs"][number];

/** How many of each kind of record. */
export interface Counts {
  people: number;
  programmes: number;
  sessions: number;
  days: number;
  weighIns: number;
  exercises: number;
  gyms: number;
}

const ZERO: Counts = { people: 0, programmes: 0, sessions: 0, days: 0, weighIns: 0, exercises: 0, gyms: 0 };

/** Whether the device has nothing worth keeping: no one set up and no history. */
export function isEmpty(b: JFDIBackup): boolean {
  return b.profiles.length === 0 && b.logs.every((l) => l.sessions.length + l.days.length + l.bodyweight.length === 0);
}

export function sessionCount(b: JFDIBackup): number {
  return b.logs.reduce((n, l) => n + l.sessions.length, 0);
}

/** The date of the newest session in a backup, if it has any. */
export function newestSession(b: JFDIBackup): string | null {
  let newest: string | null = null;
  for (const l of b.logs) for (const s of l.sessions) if (!newest || s.date > newest) newest = s.date;
  return newest;
}

/** Adds what `extra` has that `base` doesn't, matched by `key`; `base` wins where both have it. */
function union<T>(base: T[], extra: T[], key: (t: T) => string): { all: T[]; added: number } {
  const have = new Set(base.map(key));
  const fresh = extra.filter((t) => !have.has(key(t)));
  return { all: [...base, ...fresh], added: fresh.length };
}

const byId = (t: { id: string }) => t.id;
const byDate = (t: { date: string }) => t.date;

/**
 * Everything on the device, plus whatever the backup has that the device doesn't. Nothing on the device changes:
 * where both have the same person, programme, session, day or weigh-in, the device's is kept.
 */
export function combine(here: JFDIBackup, file: JFDIBackup): { result: JFDIBackup; added: Counts } {
  const profiles = union(here.profiles, file.profiles, byId);
  const programmes = union(here.programmes, file.programmes, byId);
  const gyms = union(here.gyms ?? [], file.gyms ?? [], byId);
  const exercises = union(here.exercises ?? [], file.exercises ?? [], byId);
  const added: Counts = { ...ZERO, people: profiles.added, programmes: programmes.added, gyms: gyms.added, exercises: exercises.added };

  const theirs = new Map(file.logs.map((l) => [l.profile, l]));
  const logs: Log[] = here.logs.map((mine) => {
    const other = theirs.get(mine.profile);
    if (!other) return mine;
    const sessions = union(mine.sessions, other.sessions, byId);
    const days = union(mine.days, other.days, byDate);
    const bodyweight = union(mine.bodyweight, other.bodyweight, byDate);
    added.sessions += sessions.added;
    added.days += days.added;
    added.weighIns += bodyweight.added;
    return { ...mine, sessions: sessions.all, days: days.all, bodyweight: bodyweight.all };
  });
  const mineToo = new Set(here.logs.map((l) => l.profile));
  for (const l of file.logs) {
    if (mineToo.has(l.profile)) continue;
    logs.push(l);
    added.sessions += l.sessions.length;
    added.days += l.days.length;
    added.weighIns += l.bodyweight.length;
  }

  const result: JFDIBackup = {
    ...here,
    profiles: profiles.all,
    programmes: programmes.all,
    logs,
    ...(gyms.all.length ? { gyms: gyms.all } : {}),
    ...(exercises.all.length ? { exercises: exercises.all } : {}),
  };
  return { result, added };
}

/** What replacing everything with `file` would take off the device. */
export interface Loss {
  /** Records on the device that the backup doesn't have */
  removed: Counts;
  /** Names of the people who'd go */
  people: string[];
  /** Names of the programmes that would go */
  programmes: string[];
  /** The newest session on the device and in the backup, when the backup's is older */
  older: { here: string; file: string | null } | null;
}

export function loss(here: JFDIBackup, file: JFDIBackup): Loss {
  const missing = <T>(mine: T[], theirs: T[], key: (t: T) => string) => {
    const have = new Set(theirs.map(key));
    return mine.filter((t) => !have.has(key(t)));
  };
  const people = missing(here.profiles, file.profiles, byId);
  const programmes = missing(here.programmes, file.programmes, byId);
  const removed: Counts = {
    ...ZERO,
    people: people.length,
    programmes: programmes.length,
    gyms: missing(here.gyms ?? [], file.gyms ?? [], byId).length,
    exercises: missing(here.exercises ?? [], file.exercises ?? [], byId).length,
  };
  const theirs = new Map(file.logs.map((l) => [l.profile, l]));
  for (const mine of here.logs) {
    const other = theirs.get(mine.profile);
    removed.sessions += missing(mine.sessions, other?.sessions ?? [], byId).length;
    removed.days += missing(mine.days, other?.days ?? [], byDate).length;
    removed.weighIns += missing(mine.bodyweight, other?.bodyweight ?? [], byDate).length;
  }
  const newestHere = newestSession(here);
  const newestFile = newestSession(file);
  return {
    removed,
    people: people.map((p) => p.name),
    programmes: programmes.map((p) => p.name),
    older: newestHere && (!newestFile || newestFile < newestHere) ? { here: newestHere, file: newestFile } : null,
  };
}

/** Whether any of the counts is above nothing. */
export function anything(c: Counts): boolean {
  return Object.values(c).some((n) => n > 0);
}

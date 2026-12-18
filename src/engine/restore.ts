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

/** A copy with every string that's exactly a key of `ids` swapped for its value. */
function swapIds<T>(v: T, ids: Map<string, string>): T {
  if (typeof v === "string") return (ids.get(v) ?? v) as T;
  if (Array.isArray(v)) return v.map((x) => swapIds(x, ids)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapIds(x, ids)])) as T;
  return v;
}

type OwnExercise = NonNullable<JFDIBackup["exercises"]>[number];

/** What history depends on, which can't change once an exercise is used: what it counts and what it's done with */
const counts = (e: OwnExercise) => JSON.stringify([e.measure, e.implement, e.loadPer ?? null, e.weights ?? null, e.barTypes ?? null]);

/**
 * The backup's own exercises, made safe to add to the device's. One with the same id as an exercise here that
 * counts something else or is done with something else (another device's "Ab wheel rollout", timed with a
 * band, beside this one's with weight and reps, say) gets an id of its own, and
 * the backup's programmes and history follow it. One with the same name as an exercise here gets a number,
 * such as "Hammer curl (2)", so no two share a name. `renamed` says which, for the person to see.
 */
export function ownExercisesApart(here: JFDIBackup, file: JFDIBackup): { file: JFDIBackup; renamed: Array<{ from: string; to: string }> } {
  const mine = new Map((here.exercises ?? []).map((e) => [e.id, e]));
  const taken = new Set([...(here.exercises ?? []), ...(file.exercises ?? [])].map((e) => e.id));
  const names = new Set((here.exercises ?? []).map((e) => e.name.toLowerCase()));
  const ids = new Map<string, string>();
  const renamed: Array<{ from: string; to: string }> = [];
  const exercises: OwnExercise[] = [];
  for (const e of file.exercises ?? []) {
    const same = mine.get(e.id);
    // The same exercise, perhaps renamed since: the device's copy is kept, as for anything else
    if (same && counts(same) === counts(e)) { exercises.push(e); continue; }
    let next = e;
    if (same) {
      // Kept apart before, from this same backup: that copy is the one, so nothing more comes in
      const earlier = [...mine.values()].find((m) => m.id.startsWith(`${e.id}-`) && /^\d+$/.test(m.id.slice(e.id.length + 1)) && counts(m) === counts(e));
      if (earlier) {
        ids.set(e.id, earlier.id);
        exercises.push({ ...e, id: earlier.id, name: earlier.name });
        continue;
      }
      let n = 2;
      while (taken.has(`${e.id}-${n}`)) n++;
      ids.set(e.id, `${e.id}-${n}`);
      taken.add(`${e.id}-${n}`);
      next = { ...e, id: `${e.id}-${n}` };
    }
    if (names.has(e.name.toLowerCase())) {
      let n = 2;
      while (names.has(`${e.name} (${n})`.toLowerCase())) n++;
      next = { ...next, name: `${e.name} (${n})` };
      renamed.push({ from: e.name, to: next.name });
    }
    names.add(next.name.toLowerCase());
    exercises.push(next);
  }
  if (!renamed.length && !ids.size) return { file, renamed };
  return {
    file: { ...file, exercises, programmes: swapIds(file.programmes, ids), logs: swapIds(file.logs, ids) },
    renamed,
  };
}

/**
 * Everything on the device, plus whatever the backup has that the device doesn't. Nothing on the device changes:
 * where both have the same person, programme, session, day or weigh-in, the device's is kept. The backup's own
 * exercises are kept apart from the device's (see ownExercisesApart).
 */
export function combine(here: JFDIBackup, original: JFDIBackup): { result: JFDIBackup; added: Counts; renamed: Array<{ from: string; to: string }> } {
  const { file, renamed } = ownExercisesApart(here, original);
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
  return { result, added, renamed };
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
  /** Workouts under way that would go, such as "Sam's Session A" */
  inProgress: string[];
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
  const inProgress: string[] = [];
  const nameOf = new Map(here.profiles.map((p) => [p.id, p.name]));
  for (const mine of here.logs) {
    const other = theirs.get(mine.profile);
    const gone = missing(mine.sessions, other?.sessions ?? [], byId);
    for (const s of gone) if (s.status === "active") inProgress.push(`${nameOf.get(mine.profile) ?? mine.profile}'s ${s.session.name}`);
    removed.sessions += gone.length;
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
    inProgress,
  };
}

/** Whether any of the counts is above nothing. */
export function anything(c: Counts): boolean {
  return Object.values(c).some((n) => n > 0);
}

// Changing history: editing or deleting a finished workout, weigh-ins, and goals for lifts.
import type { JFDIProfile, Target } from "../formats/generated/profile.ts";
import { validateLog } from "../formats/validate.js";
import { logFor } from "./backup.ts";
import { markChanged, type DayRecord, type JfdiDatabase, type SessionRecord, type WeighInRecord } from "./db.ts";
import { library } from "./household.ts";
import { localDate } from "./programmes.ts";

/** Saves changes to a finished workout. Checked first: nothing is saved if the log would be wrong. */
export async function saveSession(db: JfdiDatabase, s: SessionRecord): Promise<void> {
  await db.transaction("rw", [db.sessions, db.days, db.weighIns, db.profiles, db.programmes, db.settings], async () => {
    const before = await db.sessions.get([s.profile, s.id]);
    await db.sessions.put(s);
    const log = await logFor(db, s.profile);
    const programmes = new Map((await db.programmes.toArray()).map((p) => [p.id, p]));
    // Sessions keep their own prescription, so a programme changed or deleted since doesn't matter here
    const problems = validateLog(log, { profiles: null, programmes, library })
      .filter((e) => e.includes(`"${s.id}"`) && !/programme "[^"]+" (not found|has no)/.test(e));
    if (problems.length) {
      if (before) await db.sessions.put(before);
      else await db.sessions.delete([s.profile, s.id]);
      throw new Error(problems.join("; "));
    }
    await markChanged(db);
  });
}

/**
 * Deletes a finished workout. The day's check-in stays: a check-in can stand alone (a Red day), so if the
 * workout was the only place it was kept, it moves onto the day.
 */
export async function deleteSession(db: JfdiDatabase, profile: string, id: string): Promise<void> {
  await db.transaction("rw", db.sessions, db.days, db.settings, async () => {
    const s = await db.sessions.get([profile, id]);
    if (s?.readiness) {
      const day = (await db.days.get([profile, s.date])) ?? { profile, date: s.date };
      if (!day.readiness) await db.days.put({ ...day, readiness: s.readiness });
    }
    await db.sessions.delete([profile, id]);
    await markChanged(db);
  });
}

/** Nothing is logged for a day that hasn't happened yet. */
function notAhead(date: string, today: string) {
  if (date > today) throw new Error("That date hasn't happened yet. Choose today or an earlier day.");
}

/** Records a weigh-in. One per day: a second on the same date replaces the first. */
export async function putWeighIn(db: JfdiDatabase, profile: string, w: { date: string; kg: number; fasted?: boolean }, today = localDate(new Date())): Promise<void> {
  if (!(w.kg >= 20 && w.kg <= 300)) throw new Error("Bodyweight must be between 20 and 300kg");
  notAhead(w.date, today);
  await db.transaction("rw", db.weighIns, db.settings, async () => {
    await db.weighIns.put({ profile, date: w.date, kg: Math.round(w.kg * 100) / 100, ...(w.fasted ? { fasted: true } : {}) });
    await markChanged(db);
  });
}

export async function deleteWeighIn(db: JfdiDatabase, profile: string, date: string): Promise<void> {
  await db.transaction("rw", db.weighIns, db.settings, async () => {
    await db.weighIns.delete([profile, date]);
    await markChanged(db);
  });
}

/** Sets this person's goal for a lift, replacing any goal they had for it. */
export async function setGoal(db: JfdiDatabase, profileId: string, goal: Target): Promise<void> {
  await db.transaction("rw", db.profiles, db.settings, async () => {
    const p = await db.profiles.get(profileId);
    if (!p) throw new Error(`No profile "${profileId}"`);
    const targets = (p.targets ?? []).filter((t) => t.exercise !== goal.exercise);
    await db.profiles.put({ ...p, targets: [...targets, goal], updatedAt: new Date().toISOString() });
    await markChanged(db);
  });
}

export async function clearGoal(db: JfdiDatabase, profileId: string, exercise: string): Promise<void> {
  await db.transaction("rw", db.profiles, db.settings, async () => {
    const p = await db.profiles.get(profileId);
    if (!p) return;
    const targets = (p.targets ?? []).filter((t) => t.exercise !== exercise);
    const next = { ...p, updatedAt: new Date().toISOString() };
    if (targets.length) next.targets = targets;
    else delete next.targets;
    await db.profiles.put(next);
    await markChanged(db);
  });
}

export interface BodyweightGoalInput { kg: number; by: string; label?: string }

/**
 * Adds a bodyweight goal, replacing any goal on the same date. The first goal sets where the target pace starts:
 * the latest weigh-in, or today if there isn't one.
 */
export async function addBodyweightGoal(db: JfdiDatabase, profileId: string, goal: BodyweightGoalInput, today: string): Promise<void> {
  if (!(goal.kg >= 20 && goal.kg <= 300)) throw new Error("Goal weight must be between 20 and 300kg");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(goal.by)) throw new Error("Choose the date to reach it by");
  const label = goal.label?.trim().slice(0, 30);
  const clean = { kg: Math.round(goal.kg * 10) / 10, by: goal.by, ...(label ? { label } : {}) };
  await db.transaction("rw", [db.profiles, db.weighIns, db.settings], async () => {
    const p = await db.profiles.get(profileId);
    if (!p) throw new Error(`No profile "${profileId}"`);
    const latest = (await db.weighIns.where("profile").equals(profileId).sortBy("date")).at(-1);
    const plan = p.bodyweight ?? { start: latest?.date ?? today, goals: [] };
    const goals = [...plan.goals.filter((g) => g.by !== clean.by), clean].sort((a, b) => a.by.localeCompare(b.by));
    if (goals.length > 6) throw new Error("Up to 6 goals. Remove one first.");
    await db.profiles.put({ ...p, bodyweight: { start: plan.start, goals }, updatedAt: new Date().toISOString() });
    await markChanged(db);
  });
}

/** Removes the bodyweight goal on a date. Removing the last one clears the target pace too. */
export async function removeBodyweightGoal(db: JfdiDatabase, profileId: string, by: string): Promise<void> {
  await db.transaction("rw", db.profiles, db.settings, async () => {
    const p = await db.profiles.get(profileId);
    if (!p?.bodyweight) return;
    const goals = p.bodyweight.goals.filter((g) => g.by !== by);
    const next = { ...p, updatedAt: new Date().toISOString() };
    if (goals.length) next.bodyweight = { start: p.bodyweight.start, goals };
    else delete next.bodyweight;
    await db.profiles.put(next);
    await markChanged(db);
  });
}

export type CheckAnswer = "same" | "settling" | "worse";

/** Answers, changes or clears the 48-hour check on a finished workout. */
export async function answerCheck48h(db: JfdiDatabase, profile: string, id: string, status: CheckAnswer | null, now = new Date()): Promise<void> {
  const s = await db.sessions.get([profile, id]);
  if (!s) throw new Error("That workout isn't here any more");
  // Never before the workout finished, even with a clock that's out
  const at = s.finishedAt && s.finishedAt > now.toISOString() ? s.finishedAt : now.toISOString();
  await saveSession(db, { ...s, check48h: status ? { status, at } : null });
}

/** Logs a walk on a day. A day can have more than one. */
export async function addWalk(db: JfdiDatabase, profile: string, date: string, minutes: number, today = localDate(new Date())): Promise<void> {
  if (!(minutes > 0 && minutes <= 1440)) throw new Error("Minutes must be between 1 and 1440");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose the date of the walk");
  notAhead(date, today);
  await db.transaction("rw", db.days, db.settings, async () => {
    const day = (await db.days.get([profile, date])) ?? { profile, date };
    await db.days.put({ ...day, activities: [...(day.activities ?? []), { exercise: "walk", minutes: Math.round(minutes) }] });
    await markChanged(db);
  });
}

/** Removes one activity from a day; a day left with nothing on it goes. */
export async function removeActivity(db: JfdiDatabase, profile: string, date: string, index: number): Promise<void> {
  await db.transaction("rw", db.days, db.settings, async () => {
    const day = await db.days.get([profile, date]);
    if (!day?.activities?.[index]) return;
    const activities = day.activities.filter((_, i) => i !== index);
    const { activities: _a, ...rest } = day;
    const next = activities.length ? { ...rest, activities } : rest;
    if (Object.keys(next).length === 2) await db.days.delete([profile, date]);
    else await db.days.put(next);
    await markChanged(db);
  });
}

/** Records the day's check-in (Green, Amber or Red) as soon as it's picked, keeping anything else on the day. */
export async function setDayReadiness(db: JfdiDatabase, profile: string, date: string, readiness: "green" | "amber" | "red", today = localDate(new Date())): Promise<void> {
  notAhead(date, today);
  await db.transaction("rw", db.days, db.settings, async () => {
    const day = (await db.days.get([profile, date])) ?? { profile, date };
    if (day.readiness === readiness) return;
    await db.days.put({ ...day, readiness });
    await markChanged(db);
  });
}

/** A record as it was, to put back: `value` undefined means it wasn't there. */
export type Before =
  | { table: "sessions"; key: [string, string]; value: SessionRecord | undefined }
  | { table: "days"; key: [string, string]; value: DayRecord | undefined }
  | { table: "weighIns"; key: [string, string]; value: WeighInRecord | undefined }
  | { table: "profiles"; key: string; value: JFDIProfile | undefined };

/** Reads records as they are now, so a change to them can be undone. */
export async function before(db: JfdiDatabase, ...which: Array<Pick<Before, "table" | "key">>): Promise<Before[]> {
  return Promise.all(which.map(async (w) => ({ ...w, value: await db.table(w.table).get(w.key) }) as Before));
}

/**
 * Undo: puts records back as they were. Undoing a delete (`deleted`) leaves alone anything made in its place
 * since, such as a new weigh-in for the same day: the newer one is kept.
 */
export async function putBack(db: JfdiDatabase, records: Before[], deleted = false): Promise<void> {
  await db.transaction("rw", [db.sessions, db.days, db.weighIns, db.profiles, db.settings], async () => {
    for (const r of records) {
      const table = db.table(r.table);
      if (deleted && (await table.get(r.key)) !== undefined) continue;
      if (r.value === undefined) await table.delete(r.key);
      else await table.put(r.value);
    }
    await markChanged(db);
  });
}

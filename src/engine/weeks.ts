// The sums behind the dashboard's Body and wellbeing and Programme views: a row per week of workouts done and
// planned, check-ins, 48-hour answers and walking; a rolling average of weigh-ins; and a row per block of the
// programme with how each main lift moved in it.
import { blockBands, inRange, type DashSession, type Level, type Range } from "./dashboard.ts";
import { addDays, liftSeries } from "./progress.ts";
import { setDaysOn } from "./schedule.ts";
import type { Plan } from "../formats/programme.ts";

/** The Monday a date's week begins on */
export function mondayOf(date: string): string {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(date, -((day + 6) % 7));
}

/** The Mondays of every week a period touches */
export function weeksIn(from: string, to: string): string[] {
  const weeks: string[] = [];
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) weeks.push(w);
  return weeks;
}

export interface WeekRow {
  /** The Monday it begins */
  week: string;
  done: number;
  /** Workouts the programme had planned that week; null without a programme with set days */
  planned: number | null;
  endedEarly: number;
  swaps: number;
  /** A deload week, by the sessions done in it */
  deload: boolean;
  green: number;
  amber: number;
  red: number;
  same: number;
  settling: number;
  worse: number;
  walks: number;
  walkMinutes: number;
}

type Day = { date: string; readiness?: Level; notes?: string; activities?: Array<{ exercise?: string; minutes?: number; notes?: string }> };
type Session = DashSession & { deload?: boolean };

/**
 * A row for each week of a period (a period from the start begins at the first thing logged). Each day's
 * check-in counts once: the day's own, or else its session's. Planned workouts come from the programme's set
 * days, from the day it started.
 */
export function weekRows(sessions: Session[], days: Day[], r: Range, plan: { plan: Plan; startDate: string } | null): WeekRow[] {
  const done = sessions.filter((s) => s.status === "done" && inRange(s.date, r));
  const from = r.from ?? [...done.map((s) => s.date), ...days.filter((d) => inRange(d.date, r)).map((d) => d.date)].sort()[0] ?? r.to;
  const rows = new Map(weeksIn(from, r.to).map((week) => [week, {
    week, done: 0, planned: null, endedEarly: 0, swaps: 0, deload: false,
    green: 0, amber: 0, red: 0, same: 0, settling: 0, worse: 0, walks: 0, walkMinutes: 0,
  } as WeekRow]));
  for (const s of done) {
    const row = rows.get(mondayOf(s.date))!;
    row.done++;
    if (s.endedEarly) row.endedEarly++;
    if (s.exercises.some((e) => e.swappedFrom && !e.removed)) row.swaps++;
    if (s.deload) row.deload = true;
    if (s.check48h) row[s.check48h.status]++;
  }
  for (const d of days) {
    if (!inRange(d.date, r)) continue;
    if (d.activities?.length) {
      const row = rows.get(mondayOf(d.date))!;
      row.walks++;
      row.walkMinutes += d.activities.reduce((t, a) => t + (a.minutes ?? 0), 0);
    }
  }
  for (const [date, l] of dayLevels(sessions, days, r)) rows.get(mondayOf(date))![l]++;

  // Only a programme with set days plans a number a week; one done in order, whenever, doesn't
  if (plan?.plan.mode === "setDays") {
    const p = plan.plan;
    for (const row of rows.values()) {
      row.planned = 0;
      for (let i = 0; i < 7; i++) {
        const d = addDays(row.week, i);
        if (d >= plan.startDate && d <= r.to && setDaysOn(p, plan.startDate, d)?.type === "workout") row.planned++;
      }
    }
  }
  return [...rows.values()];
}

/** Each day's check-in over a period, once a day: the day's own, or else that of a session done that day */
export function dayLevels(sessions: DashSession[], days: Day[], r: Range): Map<string, Level> {
  const level = new Map<string, Level>();
  for (const s of sessions) if (s.status === "done" && s.readiness && inRange(s.date, r)) level.set(s.date, s.readiness);
  for (const d of days) if (d.readiness && inRange(d.date, r)) level.set(d.date, d.readiness);
  return new Map([...level].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Everything written about a day: its own note, each workout's notes and why it ended early, notes on
 * exercises and why any were taken out, and notes on walks and other activities
 */
export function notesOn(date: string, sessions: DashSession[], days: Day[], names: (id: string) => string = (id) => id): string[] {
  const notes: string[] = [];
  const day = days.find((d) => d.date === date);
  if (day?.notes) notes.push(day.notes);
  for (const s of sessions) {
    if (s.date !== date || s.status !== "done") continue;
    if (s.notes) notes.push(`${s.session.name}: ${s.notes}`);
    if (s.endedEarly) notes.push(`${s.session.name} ended early: ${s.endedEarly}`);
    for (const e of s.exercises as Array<DashSession["exercises"][number] & { notes?: string; removed?: { reason?: string | null } }>) {
      if (e.notes) notes.push(`${e.name}: ${e.notes}`);
      if (e.removed) notes.push(`${e.name} taken out${e.removed.reason ? `: ${e.removed.reason}` : ""}`);
    }
  }
  for (const a of day?.activities ?? []) if (a.notes) notes.push(`${names(a.exercise ?? "walk")}: ${a.notes}`);
  return notes;
}

/** Each weigh-in with the average of the weigh-ins in the 7 days to it, oldest first */
export function rollingAverage(weighIns: Array<{ date: string; kg: number }>, days = 7): Array<{ date: string; kg: number; average: number }> {
  const sorted = [...weighIns].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((w) => {
    const from = addDays(w.date, 1 - days);
    const recent = sorted.filter((x) => x.date >= from && x.date <= w.date);
    return { ...w, average: Math.round((recent.reduce((t, x) => t + x.kg, 0) / recent.length) * 10) / 10 };
  });
}

export interface BlockRow {
  programme: string;
  phase: string | null;
  block: string;
  from: string;
  to: string;
  sessions: number;
  deloadSessions: number;
  endedEarly: number;
  /** Each lift's estimated max at its first and last session in the block */
  lifts: Array<{ exercise: string; start: number | null; end: number | null }>;
}

/**
 * A row for each block trained in over the period (as blockBands has them), with how each lift moved in it:
 * its first and last sessions that weren't deloads, since a block usually ends with one
 */
export function blockRows(sessions: Session[], r: Range, exercises: string[]): BlockRow[] {
  return blockBands(sessions, r).map((b) => {
    const inBlock = sessions.filter((s) => s.status === "done" && s.date >= b.from && s.date <= b.to
      && s.programme?.id === b.programme && s.programme?.block === b.block);
    const working = inBlock.filter((s) => !s.deload);
    return {
      ...b,
      sessions: inBlock.length,
      deloadSessions: inBlock.length - working.length,
      endedEarly: inBlock.filter((s) => s.endedEarly).length,
      lifts: exercises.map((exercise) => {
        const pts = liftSeries((working.length ? working : inBlock) as Parameters<typeof liftSeries>[0], exercise).filter((p) => p.e1rm !== null);
        return { exercise, start: pts[0]?.e1rm ?? null, end: pts.at(-1)?.e1rm ?? null };
      }),
    };
  });
}

// The sums behind the PC dashboard: which dates a period covers, one row per session for the sessions table,
// the headline numbers, and the table's search, sort and spreadsheet copy. Pure, so it's quick to test.
import { addDays } from "./progress.ts";
import { setDaysOn } from "./schedule.ts";
import type { Programme } from "../formats/programme.ts";

export type Level = "green" | "amber" | "red";

/** What the dashboard needs of a logged session */
export interface DashSession {
  id: string;
  date: string;
  startedAt: string;
  finishedAt?: string | null;
  status: "active" | "done";
  programme?: null | { id: string; phase?: string; block?: string; week?: number };
  session: { name: string; subtitle?: string };
  readiness: Level | null;
  exercises: Array<{
    exercise: string;
    name: string;
    loadPer?: "total" | "each" | "plates";
    swappedFrom?: string;
    removed?: unknown;
    sets: Array<{ kg?: number; reps?: number; done: boolean }>;
  }>;
  notes?: string;
  endedEarly?: string | null;
  check48h?: null | { status: "same" | "settling" | "worse" };
}

// ----- Periods -----

export const PERIODS = ["programme", "phase", "block", "4w", "12w", "6m", "year", "all", "custom"] as const;
export type PeriodKey = (typeof PERIODS)[number];

export const PERIOD_NAMES: Record<PeriodKey, string> = {
  programme: "This programme", phase: "This phase", block: "This block",
  "4w": "Last 4 weeks", "12w": "Last 12 weeks", "6m": "Last 6 months", year: "Last year", all: "All time", custom: "Between two dates",
};

/** The dates a period covers, both ends included; `from` null = from the start */
export interface Range { from: string | null; to: string }

const BACK: Partial<Record<PeriodKey, number>> = { "4w": 28, "12w": 84, "6m": 182, year: 365 };

/**
 * The dates a period covers. The programme runs from when the person started it; a phase or block from the
 * first session done in the one they're in now (their latest session in the programme). Without a programme,
 * those three fall back to the last 12 weeks.
 */
export function periodRange(
  key: PeriodKey,
  today: string,
  sessions: DashSession[],
  active: { programme: string; startDate: string } | null,
  custom?: { from?: string; to?: string },
): Range {
  if (key === "all") return { from: null, to: today };
  if (key === "custom") {
    const from = custom?.from || null, to = custom?.to || today;
    return from && from > to ? { from: to, to: from } : { from, to };
  }
  const back = BACK[key];
  if (back) return { from: addDays(today, 1 - back), to: today };
  if (!active) return periodRange("12w", today, sessions, null);
  const inProgramme = sessions
    .filter((s) => s.status === "done" && s.programme?.id === active.programme && s.date >= active.startDate)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = inProgramme.at(-1);
  if (key === "programme" || !latest) return { from: active.startDate, to: today };
  const part = key === "phase" ? "phase" : "block";
  // The run of sessions in that part that ends with the latest one
  let i = inProgramme.length - 1;
  while (i > 0 && inProgramme[i - 1]!.programme?.[part] === latest.programme?.[part]) i--;
  return { from: inProgramme[i]!.date, to: today };
}

export const inRange = (date: string, r: Range) => (r.from === null || date >= r.from) && date <= r.to;

/** The period of the same length just before, to compare against; null for all time */
export function previousRange(r: Range): Range | null {
  if (r.from === null) return null;
  const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 864e5) + 1;
  return { from: addDays(r.from, -days), to: addDays(r.from, -1) };
}

// ----- One row per session -----

export interface SessionRow {
  id: string;
  date: string;
  workout: string;
  subtitle: string;
  /** "Week 3", when done on a programme */
  week: number | null;
  readiness: Level | null;
  setsDone: number;
  /** Weight lifted: kilos times reps over every set done, both hands counted for "each" loads */
  volumeKg: number;
  /** Start to finish, when it was finished within 6 hours */
  minutes: number | null;
  swaps: number;
  endedEarly: string | null;
  after: "same" | "settling" | "worse" | null;
  notes: string;
  /** The names of the exercises done, for searching */
  exercises: string[];
}

export function sessionRow(s: DashSession): SessionRow {
  const kept = s.exercises.filter((e) => !e.removed);
  let setsDone = 0, volume = 0;
  for (const e of kept) {
    for (const x of e.sets) {
      if (!x.done) continue;
      setsDone++;
      volume += (x.kg ?? 0) * (x.reps ?? 0) * (e.loadPer === "each" ? 2 : 1);
    }
  }
  const took = s.finishedAt ? (Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000 : NaN;
  return {
    id: s.id,
    date: s.date,
    workout: s.session.name,
    subtitle: s.session.subtitle ?? "",
    week: s.programme?.week ?? null,
    readiness: s.readiness,
    setsDone,
    volumeKg: Math.round(volume),
    minutes: took >= 0 && took <= 360 ? Math.round(took) : null,
    swaps: kept.filter((e) => e.swappedFrom).length,
    endedEarly: s.endedEarly ?? null,
    after: s.check48h?.status ?? null,
    notes: s.notes ?? "",
    exercises: kept.map((e) => e.name),
  };
}

/** Finished sessions in a period, as rows, newest first */
export function sessionRows(sessions: DashSession[], r: Range): SessionRow[] {
  return sessions
    .filter((s) => s.status === "done" && inRange(s.date, r))
    .map(sessionRow)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Whether a row has every word searched for, in its workout, notes or exercises */
export function matches(row: SessionRow, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [row.workout, row.subtitle, row.notes, row.endedEarly ?? "", ...row.exercises].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export type SortKey = "date" | "workout" | "week" | "readiness" | "setsDone" | "volumeKg" | "minutes" | "swaps" | "after";
const LEVEL_ORDER: Record<string, number> = { green: 0, amber: 1, red: 2, same: 0, settling: 1, worse: 2 };

/** Rows sorted by a column; rows without a value go last either way, and ties fall back to newest first */
export function sortRows(rows: SessionRow[], key: SortKey, dir: "asc" | "desc"): SessionRow[] {
  const value = (r: SessionRow): string | number | null => {
    const v = r[key];
    if (v === null) return null;
    return key === "readiness" || key === "after" ? LEVEL_ORDER[v as string]! : v;
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === y ? b.date.localeCompare(a.date) : x === null ? 1 : -1;
    const c = typeof x === "number" ? x - (y as number) : x.localeCompare(y as string);
    return c !== 0 ? c * sign : b.date.localeCompare(a.date);
  });
}

const CSV_HEAD = ["Date", "Workout", "Programme week", "Check-in", "Sets done", "Weight lifted (kg)", "Minutes", "Swaps", "Ended early", "48-hour check", "Notes"];
const LEVEL_NAME: Record<string, string> = { green: "Green", amber: "Amber", red: "Red", same: "Same as usual", settling: "Settling", worse: "Worse" };

/** The rows as a CSV file for Excel, one line each, with a header line */
export function toCsv(rows: SessionRow[]): string {
  const cell = (v: string | number | null) => {
    const t = v === null ? "" : String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lines = rows.map((r) => [
    r.date, r.subtitle ? `${r.workout} · ${r.subtitle}` : r.workout, r.week, r.readiness && LEVEL_NAME[r.readiness]!,
    r.setsDone, r.volumeKg, r.minutes, r.swaps, r.endedEarly, r.after && LEVEL_NAME[r.after]!, r.notes,
  ].map(cell).join(","));
  return [CSV_HEAD.join(","), ...lines].join("\r\n") + "\r\n";
}

// ----- Headline numbers -----

export interface Headline {
  done: number;
  /** Workouts the programme had on the calendar in the period, up to today; null when it has no set days */
  planned: number | null;
  /** Average workouts a week over the period (or since the first session, for all time) */
  perWeek: number;
  volumeKg: number;
  /** Change against the period before, as a percentage; null when there's nothing to compare */
  volumeChange: number | null;
  /** The period before had workouts, but too few (under a quarter of this period's) for a percentage to mean anything */
  fewBefore: boolean;
  levels: Record<Level, number>;
}

/**
 * The numbers across the top of the Overview. Check-ins count each day once: the day's own check, or else
 * the check of a session done that day.
 */
export function headline(
  sessions: DashSession[],
  days: Array<{ date: string; readiness?: Level }>,
  r: Range,
  plan: { plan: Programme["plan"]; startDate: string } | null,
): Headline {
  const rows = sessionRows(sessions, r);
  const prev = previousRange(r);
  const before = prev ? sessionRows(sessions, prev) : [];
  const volumeKg = rows.reduce((t, x) => t + x.volumeKg, 0);
  const was = before.reduce((t, x) => t + x.volumeKg, 0);

  const level = new Map<string, Level>();
  for (const s of sessions) if (s.status === "done" && s.readiness && inRange(s.date, r)) level.set(s.date, s.readiness);
  for (const d of days) if (d.readiness && inRange(d.date, r)) level.set(d.date, d.readiness);
  const levels: Record<Level, number> = { green: 0, amber: 0, red: 0 };
  for (const l of level.values()) levels[l]++;

  const start = r.from ?? rows.at(-1)?.date ?? r.to;
  const weeks = Math.max(1, (Math.round((Date.parse(r.to) - Date.parse(start)) / 864e5) + 1) / 7);

  let planned: number | null = null;
  if (plan && plan.plan.mode === "setDays") {
    planned = 0;
    const from = r.from && r.from > plan.startDate ? r.from : plan.startDate;
    for (let d = from; d <= r.to; d = addDays(d, 1)) if (setDaysOn(plan.plan, plan.startDate, d)?.type === "workout") planned++;
  }

  return {
    done: rows.length,
    planned,
    perWeek: Math.round((rows.length / weeks) * 10) / 10,
    volumeKg,
    ...(() => {
      const fewBefore = before.length > 0 && before.length * 4 < rows.length;
      return { fewBefore, volumeChange: was > 0 && !fewBefore ? Math.round(((volumeKg - was) / was) * 100) : null };
    })(),
    levels,
  };
}

// ----- Strength charts -----

/** A stretch of the period spent in one block of a programme: shaded behind the strength charts */
export interface Band { from: string; to: string; programme: string; phase: string | null; block: string }

/**
 * The blocks trained in over a period, from what each session recorded. A band runs from its first session
 * until the next band starts (or the period ends), however long that is; a block returned to later is a new
 * band. Sessions with no programme or no block leave a gap.
 */
export function blockBands(sessions: DashSession[], r: Range): Band[] {
  const done = sessions.filter((s) => s.status === "done" && inRange(s.date, r)).sort((a, b) => a.date.localeCompare(b.date));
  const bands: Band[] = [];
  let last: Band | null = null;
  for (const s of done) {
    const p = s.programme;
    const key = p?.block ? `${p.id}/${p.block}` : null;
    const open = last && `${last.programme}/${last.block}` === key;
    if (open) { last!.to = s.date; continue; }
    if (last) last.to = addDays(s.date, -1);
    last = key ? { from: s.date, to: s.date, programme: p!.id, phase: p!.phase ?? null, block: p!.block! } : null;
    if (last) bands.push(last);
  }
  if (last) last.to = r.to;
  return bands;
}

/**
 * The sessions a strength line is drawn through: deload weeks left out, as their lighter weights are planned
 * and would otherwise drop every line by a third for a week.
 */
export function withoutDeloads<T extends { deload?: boolean }>(sessions: T[]): T[] {
  return sessions.filter((s) => !s.deload);
}

/** The whole history when searching, unless asked to keep to the period: searches reach back to the start */
export function searchRange(r: Range, query: string, periodOnly: boolean, today: string): Range {
  return query.trim() && !periodOnly ? { from: null, to: today > r.to ? today : r.to } : r;
}

/** Each value as its change in per cent from the first */
export function percentChange<T extends { value: number }>(points: T[]): Array<T & { change: number }> {
  const first = points[0]?.value;
  return points.map((p) => ({ ...p, change: first ? Math.round(((p.value - first) / first) * 1000) / 10 : 0 }));
}

/**
 * Over a long period, one point a week (the week's best), so a year's chart stays readable; over 6 months or
 * less, every point. Weeks start on Monday.
 */
export function thinOut<T extends { date: string; value: number }>(points: T[], r: Range): T[] {
  const first = r.from ?? points[0]?.date;
  if (!first || (Date.parse(r.to) - Date.parse(first)) / 864e5 <= 190) return points;
  const weeks = new Map<number, T>();
  for (const p of points) {
    const t = Date.parse(`${p.date}T12:00:00Z`);
    const monday = Math.floor((t / 864e5 + 3) / 7); // weeks since the Monday before 1 January 1970
    const best = weeks.get(monday);
    if (!best || p.value > best.value) weeks.set(monday, p);
  }
  return [...weeks.values()].sort((a, b) => a.date.localeCompare(b.date));
}

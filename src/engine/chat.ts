// A finished workout as plain text, to paste into a chat with an AI coach or a friend: what was done, how the
// day started, and what changed since the last time each exercise was done.
import { lastTime, setsText, type LoggedSet, type SessionForProgress } from "./progress.ts";

export interface ChatSession extends SessionForProgress {
  session: { name: string };
  startedAt?: string;
  finishedAt?: string | null;
  readiness?: string | null;
  programme?: { week?: number } | null;
  endedEarly?: string | null;
  check48h?: { status: string } | null;
  notes?: string;
  exercises: Array<SessionForProgress["exercises"][number] & { loadPer?: string; removed?: { reason?: string | null } | null; sets: Array<LoggedSet & { rpe?: number }> }>;
}

export interface ChatContext {
  person: string;
  /** The programme's name and the block the session was in, if it was on one */
  programme?: string;
  block?: string;
}

const LEVELS: Record<string, string> = { green: "Green", amber: "Amber", red: "Red" };
const CHECKS: Record<string, string> = { same: "fine", settling: "a bit worn but settling", worse: "clearly worse" };

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Thu 10 Dec 2026" */
const longDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** "48 min", "1 h 5 min" */
export function duration(from: string, to: string): string {
  const min = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

const top = (sets: LoggedSet[]) => Math.max(...sets.map((x) => x.kg ?? 0));
const reps = (sets: LoggedSet[]) => sets.reduce((n, x) => n + (x.reps ?? 0), 0);

/** How this compares with last time: heavier, lighter, or the same weight with more or fewer reps. */
function change(now: LoggedSet[], before: LoggedSet[]): string {
  const a = top(now), b = top(before);
  if (a > b) return `up ${+(a - b).toFixed(2)}kg`;
  if (a < b) return `down ${+(b - a).toFixed(2)}kg`;
  const d = reps(now) - reps(before);
  return d > 0 ? `${d} more reps` : d < 0 ? `${-d} fewer reps` : "the same";
}

/** The workout as text, comparing each exercise with the last time it was done before this session. */
export function chatSummary(s: ChatSession, history: SessionForProgress[], ctx: ChatContext): string {
  const earlier = history.filter((h) => h.date < s.date || (h.date === s.date && h.id < s.id));
  const lines = [`Workout: ${s.session.name}, ${ctx.person}, ${longDate(s.date)}`];
  if (ctx.programme) lines.push(`Programme: ${ctx.programme}${ctx.block ? `, ${ctx.block}` : ""}${s.programme?.week ? `, week ${s.programme.week}` : ""}${s.deload ? " (deload week)" : ""}`);
  const level = s.readiness ? LEVELS[s.readiness] : undefined;
  if (level) lines.push(`Check-in: ${level}`);
  if (s.startedAt && s.finishedAt) lines.push(`Took: ${duration(s.startedAt, s.finishedAt)}`);
  if (s.endedEarly) lines.push(`Ended early: ${s.endedEarly}`);
  lines.push("", "Exercises (weights are per dumbbell where it says each):");
  for (const e of s.exercises) {
    const done = (e.sets as Array<LoggedSet & { rpe?: number }>).filter((x) => x.done);
    if (e.removed) { lines.push(`- ${e.name}: removed${e.removed.reason ? ` (${e.removed.reason})` : ""}`); continue; }
    if (!done.length) { lines.push(`- ${e.name}: no sets done`); continue; }
    const rpe = done.some((x) => x.rpe) ? `, RPE ${done.map((x) => x.rpe ?? "-").join(", ")}` : "";
    const before = lastTime(earlier, e.exercise);
    const was = before ? `; last time (${longDate(before.date)}) ${setsText(before.sets)}: ${change(done, before.sets)}` : "; first time";
    lines.push(`- ${e.name}${e.loadPer === "each" ? " (each)" : ""}: ${setsText(done)}${rpe}${was}`);
  }
  if (s.check48h) lines.push("", `48 hours later: ${CHECKS[s.check48h.status] ?? s.check48h.status}`);
  if (s.notes) lines.push("", `Notes: ${s.notes}`);
  return lines.join("\n");
}

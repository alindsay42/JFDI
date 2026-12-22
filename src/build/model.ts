// Editing a programme in Build mode (docs/programme-editor.md). Pure functions: each takes a programme
// and returns a changed copy, so screens stay simple and every edit can be tested on its own.
import { restartWeekOf } from "../engine/blocks.ts";
import type { JFDIHouseholdEquipment } from "../formats/generated/equipment.ts";
import type { Exercise as LibraryExercise, JFDIExerciseLibrary } from "../formats/generated/library.ts";
import {
  WEEKDAYS, type Day, type Exercise, type GroupItem, type Item, type Plan, type Programme, type Range, type SetDaysWeek, type Slot,
  type Tier, type Weekday, type Workout,
} from "../formats/programme.ts";
import type { Rule as EngineRule } from "../engine/readiness.ts";
import { typicalBarKg } from "../store/household.ts";

export const MAX_WEEKS = 4;
export const DAY_NAMES: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
export const MAX_DAYS = 7;
export const DEFAULT_PROGRESSIONS: Programme["progressions"] = [
  { id: "linear-2-5", type: "linear", incrementKg: 2.5, holdIfRpeAtLeast: 9, stall: { misses: 2, reducePercent: 10 } },
  { id: "double-2-5", type: "double", incrementKg: 2.5, holdIfRpeAtLeast: 9 },
  { id: "accessory", type: "double", incrementKg: 1 },
  { id: "none", type: "none" },
];

/** Where an exercise sits in a workout: item index, then position within the item. */
export interface SlotRef { item: number; slot: number }

const clone = <T>(x: T): T => structuredClone(x);

export function slug(text: string, taken: Iterable<string>, fallback = "item"): string {
  const base = text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || fallback;
  const used = new Set(taken);
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

function emptyWorkout(p: Programme, name: string): Workout {
  return { id: slug(name, p.workouts.map((w) => w.id), "workout"), name, items: [] };
}

/** A new programme: one week, one empty workout, ad hoc unless set days are asked for. */
export function newProgramme(name: string, takenIds: Iterable<string>, now = new Date()): Programme {
  const stamp = now.toISOString();
  const p: Programme = {
    format: "jfdi-programme",
    formatVersion: 2,
    id: slug(name, takenIds, "programme"),
    name: name.trim(),
    createdAt: stamp,
    updatedAt: stamp,
    equipment: [],
    exercises: [],
    progressions: clone(DEFAULT_PROGRESSIONS),
    workouts: [],
    plan: { mode: "adhoc", weeks: [{ workouts: [] }] },
    phases: [{ id: "main", name: "Main", blocks: [{ id: "block-1", name: "Block 1", weeks: null }] }],
    readiness: { preset: "off" },
  } as unknown as Programme;
  return addDay(p, 0);
}

/** A copy of a programme to change separately: a new id, "(copy)" on the name, and nobody running it. */
export function copyOf(p: Programme, takenIds: Iterable<string>, now = new Date()): Programme {
  const name = `${p.name} (copy)`.slice(0, 80);
  const stamp = now.toISOString();
  return { ...clone(p), id: slug(name, takenIds, "programme"), name, createdAt: stamp, updatedAt: stamp };
}

// ----- Plan -----

/** The workout ids in a week, in order: Day 1, Day 2... for ad hoc, Monday to Sunday for set days. */
export function weekWorkouts(plan: Plan, week: number): string[] {
  if (plan.mode === "adhoc") return [...plan.weeks[week]!.workouts];
  const days = plan.weeks[week]!.days;
  return WEEKDAYS.flatMap((d) => { const day = days[d]; return day.type === "workout" ? [day.workout] : []; });
}

const freeWeek = (): SetDaysWeek => ({ days: Object.fromEntries(WEEKDAYS.map((d) => [d, { type: "free" }])) as Record<Weekday, Day> });

/** Switches between ad hoc and set days, keeping every workout. Ad hoc to set days spreads them through the week. */
export function setMode(p: Programme, mode: Plan["mode"]): Programme {
  if (p.plan.mode === mode) return p;
  const q = clone(p);
  // Workouts still called by their default names follow the switch: "Day 2" becomes "Wed", and back.
  const rename = (id: string, to: string, from: RegExp) => {
    const w = q.workouts.find((x) => x.id === id);
    if (w && from.test(w.name)) w.name = to;
  };
  if (mode === "adhoc") {
    q.plan = { mode: "adhoc", weeks: q.plan.weeks.map((_, w) => ({ workouts: weekWorkouts(p.plan, w) })) };
    q.plan.weeks.forEach((w) => w.workouts.forEach((id, d) => rename(id, `Day ${d + 1}`, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)));
  } else {
    q.plan = {
      mode: "setDays",
      weeks: q.plan.weeks.map((_, w) => {
        const ids = weekWorkouts(p.plan, w);
        const week = freeWeek();
        const spread = spreadDays(ids.length);
        ids.forEach((id, i) => {
          week.days[spread[i]!] = { type: "workout", workout: id };
          rename(id, DAY_NAMES[spread[i]!], /^Day \d+$/);
        });
        return week;
      }),
    };
  }
  return q;
}

/** Weekdays for n workouts, as evenly spread as a week allows: 1 Mon; 2 Mon, Thu; 3 Mon, Wed, Fri... */
export function spreadDays(n: number): Weekday[] {
  return Array.from({ length: n }, (_, i) => WEEKDAYS[Math.floor((i * 7) / n)]!);
}

/** Changes how many weeks the cycle has. New weeks copy the last week (with their own copies of its workouts). */
export function setWeekCount(p: Programme, count: number): Programme {
  const n = Math.max(1, Math.min(MAX_WEEKS, Math.round(count)));
  let q = clone(p);
  while (q.plan.weeks.length < n) q = copyWeek(q, q.plan.weeks.length - 1, q.plan.weeks.length);
  if (q.plan.weeks.length > n) {
    q.plan.weeks = q.plan.weeks.slice(0, n) as typeof q.plan.weeks;
    q = pruneWorkouts(q);
  }
  return q;
}

/** Copies one week over another (or onto a new week at the end). Every workout is copied, so each can be changed on its own. */
export function copyWeek(p: Programme, from: number, to: number): Programme {
  let q = clone(p);
  const copies = new Map<string, string>();
  for (const id of weekWorkouts(q.plan, from)) {
    if (copies.has(id)) continue;
    const r = duplicateWorkout(q, id, `${to + 1}`);
    q = r.programme;
    copies.set(id, r.id);
  }
  const src = clone(q.plan.weeks[from]!);
  if (q.plan.mode === "adhoc") {
    const w = src as { workouts: string[] };
    w.workouts = w.workouts.map((id) => copies.get(id)!);
  } else {
    const w = src as SetDaysWeek;
    for (const d of WEEKDAYS) { const day = w.days[d]; if (day.type === "workout") day.workout = copies.get(day.workout)!; }
  }
  (q.plan.weeks as unknown[])[to] = src;
  return pruneWorkouts(q);
}

/** A copy of a workout under a new id, not yet placed in the plan. */
export function duplicateWorkout(p: Programme, id: string, suffix = "copy"): { programme: Programme; id: string } {
  const q = clone(p);
  const w = q.workouts.find((x) => x.id === id);
  if (!w) throw new Error(`No workout "${id}"`);
  const copy = clone(w);
  copy.id = slug(`${w.id}-${suffix}`, q.workouts.map((x) => x.id), "workout");
  q.workouts.push(copy);
  return { programme: q, id: copy.id };
}

/** Ad hoc: adds a new empty workout as the next day of the week. */
export function addDay(p: Programme, week: number): Programme {
  if (p.plan.mode !== "adhoc") throw new Error("Days are added by weekday in set days");
  const w = p.plan.weeks[week]!;
  if (w.workouts.length >= MAX_DAYS) return p;
  const q = clone(p);
  const workout = emptyWorkout(q, `Day ${w.workouts.length + 1}`);
  if (q.plan.weeks.length > 1) workout.id = slug(`week-${week + 1}-day-${w.workouts.length + 1}`, q.workouts.map((x) => x.id));
  q.workouts.push(workout);
  (q.plan.weeks[week] as { workouts: string[] }).workouts.push(workout.id);
  return q;
}

/** Ad hoc: removes a day and its workout. */
export function removeDay(p: Programme, week: number, day: number): Programme {
  if (p.plan.mode !== "adhoc") throw new Error("Use setDay in set days");
  const q = clone(p);
  (q.plan.weeks[week] as { workouts: string[] }).workouts.splice(day, 1);
  return pruneWorkouts(q);
}

/** Ad hoc: moves a day earlier or later in the week. */
export function moveDay(p: Programme, week: number, from: number, to: number): Programme {
  if (p.plan.mode !== "adhoc") return p;
  const q = clone(p);
  const list = (q.plan.weeks[week] as { workouts: string[] }).workouts;
  const [id] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, to)), 0, id!);
  return q;
}

/** Set days: what a weekday is. "workout" makes a new empty workout there unless one is given. */
export function setDay(
  p: Programme, week: number, weekday: Weekday,
  day: { type: "workout"; workout?: string } | { type: "rest" | "free" } | { type: "conditioning"; activity: string },
): Programme {
  if (p.plan.mode !== "setDays") throw new Error("Weekdays only exist in set days");
  let q = clone(p);
  const w = q.plan.weeks[week] as SetDaysWeek;
  if (day.type === "workout") {
    let id = day.workout;
    if (!id) {
      const name = DAY_NAMES[weekday];
      const workout = emptyWorkout(q, q.plan.weeks.length > 1 ? `Week ${week + 1} ${name}` : name);
      workout.name = name;
      q.workouts.push(workout);
      id = workout.id;
    }
    w.days[weekday] = { type: "workout", workout: id };
  } else {
    w.days[weekday] = day.type === "conditioning" ? { type: "conditioning", activity: day.activity } : { type: day.type };
  }
  q = pruneWorkouts(q);
  return q;
}

export function setMinRestDays(p: Programme, days: number | null): Programme {
  if (p.plan.mode !== "adhoc") return p;
  const q = clone(p);
  const plan = q.plan as { minRestDays?: number };
  if (days === null) delete plan.minRestDays;
  else plan.minRestDays = Math.max(0, Math.min(6, Math.round(days)));
  return q;
}

/**
 * Workouts with exercises in them that a change would throw away, so the builder can ask first. One just
 * like a workout that stays (an untouched copy of week 1's, say) isn't counted: nothing is lost with it.
 */
export function lostWorkouts(before: Programme, after: Programme): Workout[] {
  const kept = new Set(after.workouts.map((w) => w.id));
  const same = new Set(after.workouts.map((w) => JSON.stringify(w.items)));
  return before.workouts.filter((w) => !kept.has(w.id) && w.items.length > 0 && !same.has(JSON.stringify(w.items)));
}

/** Drops workouts no longer in the plan or used by a readiness rule, then exercises no workout uses. */
export function pruneWorkouts(p: Programme): Programme {
  const used = new Set<string>();
  p.plan.weeks.forEach((_, w) => weekWorkouts(p.plan, w).forEach((id) => used.add(id)));
  for (const level of Object.values(p.readiness.levels ?? {})) {
    for (const r of level.rules) if (r.rule === "replaceWorkout") used.add((r as { workout: string }).workout);
  }
  const q = { ...p, workouts: p.workouts.filter((w) => used.has(w.id)) };
  return pruneExercises(q);
}

/** Drops exercises and bars nothing uses any more. Targets for dropped exercises go too. */
export function pruneExercises(p: Programme): Programme {
  const used = new Set(p.workouts.flatMap((w) => w.items.flatMap((i) => i.slots.flatMap((s) => [s.exercise, ...(s.alternatives ?? [])]))));
  for (const ph of p.phases) for (const g of [...(ph.gates?.entry ?? []), ...(ph.gates?.exit ?? [])]) if (g.type === "lift") used.add(g.exercise!);
  const exercises = p.exercises.filter((e) => used.has(e.id));
  const bars = new Set(exercises.map((e) => e.bar).filter(Boolean));
  return {
    ...p,
    exercises,
    equipment: p.equipment.filter((b) => bars.has(b.id)),
    ...(p.targets ? { targets: p.targets.filter((t) => used.has(t.exercise)) } : {}),
  };
}

// ----- Workouts -----

function editWorkout(p: Programme, id: string, change: (w: Workout, q: Programme) => void): Programme {
  const q = clone(p);
  const w = q.workouts.find((x) => x.id === id);
  if (!w) throw new Error(`No workout "${id}"`);
  change(w, q);
  return q;
}

export const renameWorkout = (p: Programme, id: string, name: string) => editWorkout(p, id, (w) => { w.name = name; });

/** Every exercise in a workout, in order, with where it sits. */
export function workoutSlots(w: Workout): Array<SlotRef & { slot_: Slot }> {
  return w.items.flatMap((item, i) => item.slots.map((s, j) => ({ item: i, slot: j, slot_: s })));
}

const BAR_NAMES: Record<string, string> = {
  standard: "Standard barbell", junior: "Junior barbell", ez: "EZ bar", ssb: "Safety squat bar", trap: "Trap bar", log: "Log", swiss: "Swiss bar",
};

/** The programme's copy of a library exercise, adding the bar it needs to the programme if it isn't there. */
function ensureExercise(q: Programme, lib: LibraryExercise, equipment: JFDIHouseholdEquipment): Exercise {
  const have = q.exercises.find((e) => e.id === lib.id);
  if (have) return have;
  const ex: Exercise = { id: lib.id, name: lib.name, family: lib.family, measure: lib.measure, implement: lib.implement, pattern: lib.pattern } as Exercise;
  for (const f of ["loadPer", "weights", "perSide", "muscles", "flags", "restSec", "notes"] as const) {
    const v = (lib as unknown as Record<string, unknown>)[f];
    if (v !== undefined) (ex as unknown as Record<string, unknown>)[f] = clone(v);
  }
  const barType = lib.barTypes?.[0];
  if (barType) {
    let bar = q.equipment.find((b) => b.barType === barType);
    if (!bar) {
      const household = equipment.items.find((i) => i.kind === "bar" && i.barType === barType);
      bar = { id: slug(`bar-${barType}`, q.equipment.map((b) => b.id)), name: BAR_NAMES[barType] ?? `${barType} bar`, barType, kg: household?.kg ?? typicalBarKg(barType) } as Programme["equipment"][number];
      q.equipment.push(bar);
    }
    ex.bar = bar.id;
  }
  q.exercises.push(ex);
  return ex;
}

const MEASURE_FIELD = { load: "reps", reps: "reps", time: "seconds", distance: "metres", calories: "calories" } as const;
const DEFAULT_TARGET: Record<string, Range> = { reps: { min: 8, max: 8 }, seconds: { min: 30, max: 30 }, metres: { min: 20, max: 20 }, calories: { min: 10, max: 10 } };

export const targetField = (ex: Pick<Exercise, "measure">) => MEASURE_FIELD[ex.measure];

/**
 * A new slot for an exercise: 3 sets of 8 (or 30 seconds, 20 metres...), starting at the empty bar for barbell
 * lifts. Weighted kit, such as kettlebells, goes up in big steps, so it builds reps before moving up a weight.
 */
export function newSlot(ex: Exercise, p: Programme): Slot {
  const field = targetField(ex);
  const loaded = ex.weights ? (p.progressions.find((x) => x.type === "double" && x.id !== "accessory") ?? p.progressions.find((x) => x.type === "linear")) : p.progressions.find((x) => x.type === "linear");
  // Stretches and mobility stay the same to start with; other bodyweight and timed targets rise
  const still = p.progressions.find((x) => x.type === "none");
  const progression = ex.measure === "load" ? (loaded ?? p.progressions[0]!)
    : (ex.pattern === "mobility" ? still : p.progressions.find((x) => x.id === "accessory")) ?? still ?? p.progressions[0]!;
  const slot = { exercise: ex.id, sets: 3, progression: progression.id, [field]: { ...DEFAULT_TARGET[field]! } } as Slot;
  if (ex.weights && ex.measure === "load") slot.reps = { min: 8, max: 12 };
  if (ex.bar) slot.start = { kg: "bar" };
  return slot;
}

/** Adds library exercises to the end of a workout, each standing alone. Exercises already in it are skipped. */
export function addExercises(
  p: Programme, workoutId: string, ids: string[], library: JFDIExerciseLibrary, equipment: JFDIHouseholdEquipment,
): Programme {
  return editWorkout(p, workoutId, (w, q) => {
    const present = new Set(w.items.flatMap((i) => i.slots.map((s) => s.exercise)));
    for (const id of ids) {
      if (present.has(id)) continue;
      const lib = library.exercises.find((e) => e.id === id);
      if (!lib) throw new Error(`"${id}" isn't in the library`);
      if (!q.progressions.length) q.progressions = clone(DEFAULT_PROGRESSIONS);
      const ex = ensureExercise(q, lib, equipment);
      w.items.push({ type: "single", tier: "secondary", slots: [newSlot(ex, q)] });
      present.add(id);
    }
  });
}

/** What a group becomes when it changes size: 1 exercise stands alone, 2 is a superset, 3 or more a giant set. */
function reshape(item: Item, slots: Slot[]): Item | null {
  if (slots.length === 0) return null;
  const rounds = item.type === "single" ? (item.slots[0].sets ?? 3) : item.rounds;
  const restSec = item.restSec;
  const rest = restSec !== undefined ? { restSec } : {};
  if (slots.length === 1) {
    const [only] = slots;
    return { type: "single", tier: item.tier, ...rest, slots: [{ ...only!, sets: only!.sets ?? rounds }] };
  }
  const grouped = slots.map(({ sets: _s, ...s }) => s as Slot);
  if (item.type === "finisher") return { ...item, slots: grouped };
  if (slots.length === 2) return { type: "superset", tier: item.tier, rounds, ...rest, slots: grouped as [Slot, Slot] };
  return { type: "giant", tier: item.tier, rounds, ...rest, ...(item.type === "giant" && item.transitionSec !== undefined ? { transitionSec: item.transitionSec } : {}), slots: grouped };
}

/** Removes exercises from a workout. A group left with one exercise goes back to standing alone. */
export function removeExercises(p: Programme, workoutId: string, exerciseIds: string[]): Programme {
  const drop = new Set(exerciseIds);
  const q = editWorkout(p, workoutId, (w) => {
    w.items = w.items.flatMap((item) => {
      const left = item.slots.filter((s) => !drop.has(s.exercise));
      if (left.length === item.slots.length) return [item];
      const r = reshape(item, left);
      return r ? [r] : [];
    });
  });
  return pruneExercises(q);
}

/** Moves an item (a single exercise or a whole group) to a new position in the workout. */
export function moveItem(p: Programme, workoutId: string, from: number, to: number): Programme {
  return editWorkout(p, workoutId, (w) => {
    const [it] = w.items.splice(from, 1);
    w.items.splice(Math.max(0, Math.min(w.items.length, to)), 0, it!);
  });
}

/** Moves an exercise within its group. */
export function moveSlot(p: Programme, workoutId: string, item: number, from: number, to: number): Programme {
  return editWorkout(p, workoutId, (w) => {
    const slots = w.items[item]!.slots;
    const [s] = slots.splice(from, 1);
    slots.splice(Math.max(0, Math.min(slots.length, to)), 0, s!);
  });
}

/**
 * Pair exercises: makes the chosen exercises one group, in workout order, where the first of them was.
 * Chosen exercises leave any group they were in; groups left with one exercise stand alone again.
 * Choosing one exercise (or none) just takes them out of their groups.
 */
export function group(p: Programme, workoutId: string, exerciseIds: string[]): Programme {
  const chosen = new Set(exerciseIds);
  return editWorkout(p, workoutId, (w) => {
    const picked: Array<{ slot: Slot; from: Item }> = [];
    let at = -1;
    const items: Item[] = [];
    for (const item of w.items) {
      const inside = item.slots.filter((s) => chosen.has(s.exercise));
      if (inside.length && at < 0) at = items.length;
      for (const s of inside) picked.push({ slot: s, from: item });
      const left = item.slots.filter((s) => !chosen.has(s.exercise));
      if (left.length === item.slots.length) { items.push(item); continue; }
      const r = reshape(item, left);
      if (r) items.push(r);
    }
    if (!picked.length) return;
    // An existing group keeps its settings when exercises join or leave it.
    const base: Item = picked.find((x) => x.from.type !== "single")?.from ?? picked[0]!.from;
    const tiers: Tier[] = ["primary", "secondary", "tertiary"];
    const tier = tiers.find((t) => picked.some((x) => x.from.tier === t))!;
    const made = reshape({ ...base, tier } as Item, picked.map((x) => x.slot))!;
    if (picked.length === 1) {
      // Taken out of its group: stands alone just after where the group is.
      items.splice(Math.min(items.length, at + 1), 0, made);
    } else {
      items.splice(at, 0, made);
    }
    w.items = items;
  });
}

/** The exercises in the same group as this one, or just this one. Used to start Pair exercises with a group chosen. */
export function groupOf(w: Workout, exerciseId: string): string[] {
  const item = w.items.find((i) => i.slots.some((s) => s.exercise === exerciseId));
  return item ? item.slots.map((s) => s.exercise) : [];
}

export function updateSlot(p: Programme, workoutId: string, ref: SlotRef, change: Partial<Slot>): Programme {
  return editWorkout(p, workoutId, (w) => {
    const slot = w.items[ref.item]!.slots[ref.slot]!;
    Object.assign(slot, change);
    for (const [k, v] of Object.entries(change)) if (v === undefined) delete (slot as unknown as Record<string, unknown>)[k];
  });
}

export function updateItem(p: Programme, workoutId: string, index: number, change: { rounds?: number; restSec?: number | null; tier?: Tier }): Programme {
  return editWorkout(p, workoutId, (w) => {
    const item = w.items[index]!;
    if (change.tier) item.tier = change.tier;
    if (change.rounds !== undefined && item.type !== "single") (item as GroupItem).rounds = change.rounds;
    if (change.restSec === null) delete item.restSec;
    else if (change.restSec !== undefined) (item as { restSec?: number }).restSec = change.restSec;
  });
}

// ----- Reading -----

/** "8", "8-12" or "8 to 12" as a range; null if it isn't one. */
export function parseRange(text: string): Range | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*$/.exec(text);
  if (!m) return null;
  const min = Number(m[1]);
  const max = m[2] !== undefined ? Number(m[2]) : min;
  // Nothing to do (0 reps, 0 seconds) isn't a target
  return min >= 1 && min <= max ? { min, max } : null;
}

export const formatRange = (r?: Range) => (!r ? "" : r.min === r.max ? `${r.min}` : `${r.min}-${r.max}`);

/** The starting weight shown for a slot: its own, or the bar for "bar". */
export function startKg(p: Programme, slot: Slot): number | undefined {
  const kg = slot.start?.kg;
  if (kg === "bar") {
    const ex = p.exercises.find((e) => e.id === slot.exercise);
    return p.equipment.find((b) => b.id === ex?.bar)?.kg;
  }
  return kg;
}

/** Where a workout sits in the plan, in words: "Mon", "Week 2 Wed", "Day 1", "Week 2 Day 1". */
export function placesOf(p: Programme, id: string): string[] {
  const many = p.plan.weeks.length > 1;
  const places: string[] = [];
  p.plan.weeks.forEach((_, w) => {
    const prefix = many ? `Week ${w + 1} ` : "";
    if (p.plan.mode === "adhoc") {
      p.plan.weeks[w]!.workouts.forEach((x, d) => { if (x === id) places.push(`${prefix}Day ${d + 1}`); });
    } else {
      const days = (p.plan.weeks[w] as SetDaysWeek).days;
      for (const d of WEEKDAYS) { const day = days[d]; if (day.type === "workout" && day.workout === id) places.push(`${prefix}${DAY_NAMES[d]}`); }
    }
  });
  return places;
}

// ----- The daily check (readiness) -----

type Readiness = Programme["readiness"];
type Level = NonNullable<Readiness["levels"]>["green"];
// The engine's rule type, which narrows on `rule`
type Rule = EngineRule;
export type CheckStyle = Readiness["preset"];

export const TIER_NAMES: Record<Tier, string> = { primary: "Main", secondary: "Supporting", tertiary: "Extra" };

const RED: Level = {
  label: "Red", description: "Not today. No lifting, and the workout moves to next time.", rules: [{ rule: "noLifting" }], progressionOnThisDay: "skip",
};

/** What the daily check starts as when it's switched on. Everything can be changed afterwards. */
export const CHECK_TEMPLATE: Required<Pick<Readiness, "check48h" | "levels">> = {
  check48h: false,
  levels: {
    green: { label: "Green", description: "Feeling 90 to 100%. Hit it full on.", rules: [], progressionOnThisDay: "normal" },
    amber: {
      label: "Amber", description: "Feeling 60 to 89%. Poor sleep, a cold, a long day: still want to train, but easier.",
      rules: [{ rule: "setsTo", tier: "primary", sets: 3 }, { rule: "dropTier", tier: "tertiary" }, { rule: "addRir", reps: 2 }],
      progressionOnThisDay: "normal",
    },
    red: { ...RED, description: "Under 60%. No lifting today. The workout moves to next time." },
  },
};

/** Turns the daily check off, or on from its starting point. */
export function setCheckStyle(p: Programme, style: CheckStyle): Programme {
  if (style === "off") return { ...p, readiness: { preset: "off" } };
  return { ...p, readiness: { preset: "freshness", ...structuredClone(CHECK_TEMPLATE) } };
}

/** What Amber does, as the choices on screen. */
export interface AmberChoices {
  /** Main exercises down to this many sets */
  mainSets: number | null;
  halveAll: boolean;
  dropExtras: boolean;
  /** More reps left in the tank on every set */
  rir: number | null;
  /** The next workout repeats Amber's weights */
  hold: boolean;
}

export function amberChoices(p: Programme): AmberChoices {
  const amber = p.readiness.levels?.amber;
  const rules = (amber?.rules ?? []) as Rule[];
  const find = <K extends Rule["rule"]>(k: K, when: (r: Extract<Rule, { rule: K }>) => boolean = () => true) =>
    rules.find((r): r is Extract<Rule, { rule: K }> => r.rule === k && when(r as Extract<Rule, { rule: K }>));
  return {
    mainSets: find("setsTo", (r) => r.tier === "primary")?.sets ?? null,
    halveAll: !!find("setsPercent", (r) => !r.tier && r.percent === 50),
    dropExtras: !!find("dropTier", (r) => r.tier === "tertiary"),
    rir: find("addRir")?.reps ?? null,
    hold: amber?.progressionOnThisDay === "hold",
  };
}

const isChoice = (r: Rule) =>
  (r.rule === "setsTo" && r.tier === "primary") || (r.rule === "setsPercent" && !r.tier && r.percent === 50) ||
  (r.rule === "dropTier" && r.tier === "tertiary") || r.rule === "addRir";

/** Writes Amber's rules from the choices, in a fixed order. Any other rules (from a programme file) are kept after them. */
export function setAmber(p: Programme, c: AmberChoices): Programme {
  const levels = p.readiness.levels;
  if (!levels) return p;
  const rules: Rule[] = [];
  if (c.halveAll) rules.push({ rule: "setsPercent", percent: 50 });
  if (c.mainSets) rules.push({ rule: "setsTo", tier: "primary", sets: c.mainSets });
  if (c.dropExtras) rules.push({ rule: "dropTier", tier: "tertiary" });
  if (c.rir) rules.push({ rule: "addRir", reps: c.rir });
  rules.push(...(levels.amber.rules as Rule[]).filter((r) => !isChoice(r)));
  const amber = { ...levels.amber, rules: rules as Level["rules"], progressionOnThisDay: c.hold ? "hold" as const : "normal" as const };
  return { ...p, readiness: { ...p.readiness, levels: { ...levels, amber } } };
}

export function setLevelDescription(p: Programme, level: "green" | "amber" | "red", description: string): Programme {
  const levels = p.readiness.levels;
  if (!levels) return p;
  return { ...p, readiness: { ...p.readiness, levels: { ...levels, [level]: { ...levels[level], description } } } };
}

export const setCheck48h = (p: Programme, on: boolean): Programme => ({ ...p, readiness: { ...p.readiness, check48h: on } });

// ----- Weights and deloads -----

export type WeightsMode = "progress" | "repeat";
export const setWeightsMode = (p: Programme, mode: WeightsMode): Programme => {
  const { weights: _w, ...rest } = p;
  return (mode === "repeat" ? { ...rest, weights: "repeat" } : rest) as Programme;
};

export interface DeloadChoices {
  onDemand: boolean;
  /** Blocks of this many trained weeks, the last a deload */
  everyWeeks: number | null;
  loadPercent: number; setsPercent: number;
  /** After a deload, start from this week of the last block; null carries on from before it */
  restartWeek: number | null;
}
export const DEFAULT_DELOAD = { loadPercent: 60, setsPercent: 50, restartWeek: 2 };

/** The deload settings, read from the programme's first block. */
export function deloadOf(p: Programme): DeloadChoices | null {
  const d = p.phases[0]?.blocks[0]?.deload;
  if (!d) return null;
  return { onDemand: !!d.onDemand, everyWeeks: d.everyWeeks ?? null, loadPercent: d.loadPercent, setsPercent: d.setsPercent, restartWeek: restartWeekOf(d) ?? null };
}

/** Writes the deload settings; with neither on-demand nor a schedule, there's no deload. */
export function setDeload(p: Programme, d: DeloadChoices | null): Programme {
  const [first, ...phases] = p.phases;
  if (!first) return p;
  const [blk, ...blocks] = first.blocks;
  const { deload: _old, ...rest } = blk!;
  // Only a training week of the block can be restarted from: the last week is the deload
  const restartWeek = restartWeekOf({ restartWeek: d?.restartWeek ?? undefined, everyWeeks: d?.everyWeeks ?? undefined });
  const next = d && (d.onDemand || d.everyWeeks)
    ? { ...rest, deload: {
        ...(d.onDemand ? { onDemand: true } : {}), ...(d.everyWeeks ? { everyWeeks: d.everyWeeks } : {}),
        setsPercent: d.setsPercent, loadPercent: d.loadPercent, ...(restartWeek ? { restartWeek } : {}),
      } }
    : rest;
  return { ...p, phases: [{ ...first, blocks: [next, ...blocks] }, ...phases] } as Programme;
}

// ----- How each exercise progresses -----

type Rule0 = Programme["progressions"][number];
export type ProgressionStyle = "linear" | "double" | "topSetBackoff" | "none";
export interface Stall { misses: number; reducePercent: number }
export interface ProgressionChoice { style: ProgressionStyle; jumpKg: number; stall: Stall | null }

export const JUMPS = [0.5, 1, 1.25, 2, 2.5, 5, 10];
export const STYLE_NAMES: Record<ProgressionStyle, string> = {
  linear: "Add weight each time",
  double: "Reps first, then weight",
  topSetBackoff: "Heavy top set, then lighter sets",
  none: "Keep it the same",
};
const DEFAULT_IDS = new Set(DEFAULT_PROGRESSIONS.map((r) => r.id!));

function slotAt(p: Programme, workoutId: string, at: SlotRef): Slot | undefined {
  return p.workouts.find((w) => w.id === workoutId)?.items[at.item]?.slots[at.slot];
}

/** How an exercise progresses, as the choices on screen. */
export function slotProgression(p: Programme, workoutId: string, at: SlotRef): ProgressionChoice {
  const slot = slotAt(p, workoutId, at);
  const rule = p.progressions.find((r) => r.id === slot?.progression) as { type?: ProgressionStyle; incrementKg?: number; stall?: Stall } | undefined;
  if (!slot || !rule || rule.type === "none" || !rule.type) return { style: "none", jumpKg: 2.5, stall: null };
  return { style: rule.type, jumpKg: slot.incrementKg ?? rule.incrementKg!, stall: rule.stall ?? null };
}

const COUNTS: Record<string, string> = { reps: "reps", seconds: "time", metres: "distance", calories: "calories" };

/** One line saying what happens next time, in terms of what the exercise counts (reps, time...). */
export function progressionSummary(c: ProgressionChoice, field = "reps"): string {
  const stall = c.stall ? `. After ${c.stall.misses} miss${c.stall.misses === 1 ? "" : "es"}, drop ${c.stall.reducePercent}%` : "";
  const count = COUNTS[field] ?? "reps";
  if (c.style === "none") return "Stays the same";
  if (c.style === "linear") return `+${c.jumpKg}kg when you hit your ${count}${stall}`;
  if (c.style === "double") return `${count[0]!.toUpperCase()}${count.slice(1)} to the top of the range, then +${c.jumpKg}kg${stall}`;
  return `Top set +${c.jumpKg}kg, then lighter sets${stall}`;
}

const sameRule = (a: Rule0, b: Rule0) => {
  const { id: _a, ...x } = a;
  const { id: _b, ...y } = b;
  return JSON.stringify(x, Object.keys(x).sort()) === JSON.stringify(y, Object.keys(y).sort());
};

/**
 * Sets how one exercise progresses. Rules are shared: an existing rule that matches is reused, otherwise
 * a new one is added. Rules nothing uses any more are tidied away, apart from the starting set.
 */
export function setSlotProgression(p: Programme, workoutId: string, at: SlotRef, c: ProgressionChoice): Programme {
  const slot = slotAt(p, workoutId, at);
  if (!slot) return p;
  const old = p.progressions.find((r) => r.id === slot.progression);
  const stall = c.stall ? { stall: { misses: c.stall.misses, reducePercent: c.stall.reducePercent } } : {};
  const holdRpe = old && "holdIfRpeAtLeast" in old && old.holdIfRpeAtLeast ? old.holdIfRpeAtLeast : 9;
  const want = (c.style === "none" ? { id: "", type: "none" }
    : c.style === "topSetBackoff" ? {
      id: "", type: "topSetBackoff", incrementKg: c.jumpKg,
      topRpe: old?.type === "topSetBackoff" ? old.topRpe : 8, backoffPercent: old?.type === "topSetBackoff" ? old.backoffPercent : 85, ...stall,
    }
    : { id: "", type: c.style, incrementKg: c.jumpKg, holdIfRpeAtLeast: holdRpe, ...stall }) as Rule0;
  let progressions = p.progressions;
  let rule = progressions.find((r) => sameRule(r, want));
  if (!rule) {
    const name = c.style === "none" ? "none" : `${c.style}-${c.jumpKg}${c.stall ? `-stall-${c.stall.misses}-${c.stall.reducePercent}` : ""}`;
    rule = { ...want, id: slug(name, progressions.map((r) => r.id!), "rule") };
    progressions = [...progressions, rule];
  }
  const { incrementKg: _i, ...rest } = slot;
  const next: Programme = {
    ...p,
    progressions,
    workouts: p.workouts.map((w) => w.id !== workoutId ? w : {
      ...w,
      items: w.items.map((it, i) => i !== at.item ? it : { ...it, slots: it.slots.map((s, j) => (j === at.slot ? { ...rest, progression: rule!.id } : s)) } as Item),
    }),
  };
  const used = new Set(next.workouts.flatMap((w) => w.items.flatMap((it) => it.slots.map((s) => s.progression))));
  return { ...next, progressions: next.progressions.filter((r) => used.has(r.id!) || DEFAULT_IDS.has(r.id!)) };
}

// ----- Each person's starting weights -----

export interface StartingWeight { exercise: string; name: string; kg: number }

/**
 * The weighted exercises in a programme, in the order they first appear, with the programme's own starting
 * weight ("just the bar" is the bar's weight). These are what each person can set for themselves.
 */
export function startingWeights(p: Programme): StartingWeight[] {
  const seen = new Map<string, StartingWeight>();
  for (const w of p.workouts) for (const item of w.items) for (const slot of item.slots) {
    if (seen.has(slot.exercise) || slot.start?.kg === undefined) continue;
    const ex = p.exercises.find((e) => e.id === slot.exercise);
    const kg = slot.start.kg === "bar" ? p.equipment.find((b) => b.id === ex?.bar)?.kg : slot.start.kg;
    if (kg === undefined || kg === null) continue;
    seen.set(slot.exercise, { exercise: slot.exercise, name: ex?.name ?? slot.exercise, kg });
  }
  return [...seen.values()];
}

/** Only the weights that differ from the programme's own, rounded to 0.5kg. */
export function ownWeights(p: Programme, wanted: Record<string, number>): Record<string, { kg: number }> {
  const out: Record<string, { kg: number }> = {};
  for (const s of startingWeights(p)) {
    const kg = wanted[s.exercise];
    if (kg === undefined || !(kg >= 0)) continue;
    const r = Math.round(kg * 2) / 2;
    if (r !== s.kg) out[s.exercise] = { kg: r };
  }
  return out;
}

// ----- The wide builder on the PC (drag and drop, copy and paste) -----

/** Where an exercise is dragged from, or what's selected: a workout and one of its exercises. */
export interface ExerciseAt { workout: string; exercise: string }

/** Whether a workout already has this exercise. A workout holds each exercise once. */
export function hasExercise(p: Programme, workoutId: string, exerciseId: string): boolean {
  const w = p.workouts.find((x) => x.id === workoutId);
  return !!w && w.items.some((i) => i.slots.some((s) => s.exercise === exerciseId));
}

/** Where an exercise sits in a workout, or null. */
export function findSlot(w: Workout, exerciseId: string): SlotRef | null {
  for (let i = 0; i < w.items.length; i++) {
    const j = w.items[i]!.slots.findIndex((s) => s.exercise === exerciseId);
    if (j >= 0) return { item: i, slot: j };
  }
  return null;
}

/**
 * Moves one exercise to a place in a workout, the same one or another, standing on its own there.
 * `index` counts the target workout's items as they are before the move. Taken out of a group, the
 * group closes up (a pair left with one stands alone). A workout that already has the exercise is left as it is.
 */
export function moveExercise(p: Programme, from: ExerciseAt, to: { workout: string; index: number }): Programme {
  const src = p.workouts.find((x) => x.id === from.workout);
  const at = src && findSlot(src, from.exercise);
  if (!src || !at || !p.workouts.some((x) => x.id === to.workout)) return p;
  if (to.workout !== from.workout && hasExercise(p, to.workout, from.exercise)) return p;
  const item = src.items[at.item]!;
  if (item.type === "single") return moveGroup(p, { workout: from.workout, index: at.item }, to);
  const q = clone(p);
  const s = q.workouts.find((x) => x.id === from.workout)!;
  const it = s.items[at.item]!;
  const slot = it.slots[at.slot]!;
  const rounds = (it as GroupItem).rounds;
  s.items[at.item] = reshape(it, it.slots.filter((_, j) => j !== at.slot))!;
  const t = q.workouts.find((x) => x.id === to.workout)!;
  const single: Item = { type: "single", tier: it.tier, slots: [{ ...slot, sets: slot.sets ?? rounds }] };
  t.items.splice(Math.max(0, Math.min(t.items.length, to.index)), 0, single);
  return q;
}

/**
 * Moves an item (one exercise or a whole group) to a place in a workout, the same one or another.
 * `index` counts the target's items as they are before the move. Refused (left as it is) if the target
 * already has any of its exercises.
 */
export function moveGroup(p: Programme, from: { workout: string; index: number }, to: { workout: string; index: number }): Programme {
  const src = p.workouts.find((x) => x.id === from.workout);
  const item = src?.items[from.index];
  const target = p.workouts.find((x) => x.id === to.workout);
  if (!item || !target) return p;
  if (from.workout === to.workout) {
    const dest = to.index > from.index ? to.index - 1 : to.index;
    return dest === from.index ? p : moveItem(p, from.workout, from.index, dest);
  }
  if (item.slots.some((s) => hasExercise(p, to.workout, s.exercise))) return p;
  const q = clone(p);
  const [it] = q.workouts.find((x) => x.id === from.workout)!.items.splice(from.index, 1);
  const t = q.workouts.find((x) => x.id === to.workout)!;
  t.items.splice(Math.max(0, Math.min(t.items.length, to.index)), 0, it!);
  return q;
}

/**
 * Moves an exercise into a group, or onto one standing alone to pair them: `slot` is where it goes among
 * that item's exercises. A single becomes a superset, a superset a giant set; the group it came from closes
 * up, and one left with a single exercise stands alone. Within one group, it reorders. Refused (left as it
 * is) if the target workout already has the exercise, or the target is the exercise itself.
 */
export function moveIntoGroup(p: Programme, from: ExerciseAt, to: { workout: string; item: number; slot: number }): Programme {
  const src = p.workouts.find((x) => x.id === from.workout);
  const at = src && findSlot(src, from.exercise);
  const target = p.workouts.find((x) => x.id === to.workout)?.items[to.item];
  if (!src || !at || !target) return p;
  if (to.workout !== from.workout && hasExercise(p, to.workout, from.exercise)) return p;
  const q = clone(p);
  const s = q.workouts.find((x) => x.id === from.workout)!;
  const t = q.workouts.find((x) => x.id === to.workout)!;
  const it = s.items[at.item]!;
  const slot = it.slots[at.slot]!;
  if (from.workout === to.workout && at.item === to.item) {
    // Reordering inside its own group
    if (it.slots.length === 1) return p;
    const dest = to.slot > at.slot ? to.slot - 1 : to.slot;
    if (dest === at.slot) return p;
    const slots = it.slots.filter((_, j) => j !== at.slot);
    slots.splice(Math.max(0, Math.min(slots.length, dest)), 0, slot);
    s.items[at.item] = reshape(it, slots)!;
    return q;
  }
  const goal = t.items[to.item]!;
  const left = reshape(it, it.slots.filter((_, j) => j !== at.slot));
  if (left) s.items[at.item] = left; else s.items.splice(at.item, 1);
  const slots = [...goal.slots];
  slots.splice(Math.max(0, Math.min(slots.length, to.slot)), 0, slot);
  t.items[t.items.indexOf(goal)] = reshape(goal, slots)!;
  return q;
}

/** Adds a library exercise straight into a group, or pairs it with one standing alone (see moveIntoGroup). */
export function insertIntoGroup(
  p: Programme, workoutId: string, exerciseId: string, to: { item: number; slot: number }, library: JFDIExerciseLibrary, equipment: JFDIHouseholdEquipment,
): Programme {
  const w = p.workouts.find((x) => x.id === workoutId);
  if (!w || !w.items[to.item] || hasExercise(p, workoutId, exerciseId)) return p;
  const q = addExercises(p, workoutId, [exerciseId], library, equipment);
  return moveIntoGroup(q, { workout: workoutId, exercise: exerciseId }, { workout: workoutId, ...to });
}

/** Adds a library exercise to a workout at a place, standing alone. Already there: left as it is. */
export function insertExercise(
  p: Programme, workoutId: string, exerciseId: string, index: number, library: JFDIExerciseLibrary, equipment: JFDIHouseholdEquipment,
): Programme {
  if (hasExercise(p, workoutId, exerciseId)) return p;
  const q = addExercises(p, workoutId, [exerciseId], library, equipment);
  const n = q.workouts.find((x) => x.id === workoutId)!.items.length;
  return moveItem(q, workoutId, n - 1, index);
}

/** A day in the plan: a weekday in set days, or Day 1, Day 2... (0, 1...) in ad hoc. */
export type DayKey = Weekday | number;

/** The workout on a day, if it has one. */
export function workoutOn(p: Programme, week: number, day: DayKey): string | undefined {
  if (p.plan.mode === "adhoc") return typeof day === "number" ? p.plan.weeks[week]?.workouts[day] : undefined;
  if (typeof day === "number") return undefined;
  const d = p.plan.weeks[week]?.days[day];
  return d?.type === "workout" ? d.workout : undefined;
}

/** What a day is called on screen: "Mon", "Day 2", with the week when there's more than one. */
export function dayName(p: Programme, week: number, day: DayKey): string {
  const name = typeof day === "number" ? `Day ${day + 1}` : DAY_NAMES[day];
  return p.plan.weeks.length > 1 ? `Week ${week + 1} ${name}` : name;
}

/**
 * Makes sure a day has a workout, for an exercise dropped on it: a free, rest or walk day in set days becomes
 * a workout day; in ad hoc, the day after the last becomes a new one. Gives the workout's id, or null if the
 * week is full.
 */
export function ensureWorkout(p: Programme, week: number, day: DayKey): { programme: Programme; workout: string } | null {
  const have = workoutOn(p, week, day);
  if (have) return { programme: p, workout: have };
  if (p.plan.mode === "adhoc") {
    const n = p.plan.weeks[week]!.workouts.length;
    if (typeof day !== "number" || day !== n || n >= MAX_DAYS) return null;
    const q = addDay(p, week);
    return { programme: q, workout: (q.plan.weeks[week] as { workouts: string[] }).workouts[n]! };
  }
  if (typeof day === "number") return null;
  const q = setDay(p, week, day, { type: "workout" });
  return { programme: q, workout: workoutOn(q, week, day)! };
}

const DEFAULT_NAME = /^(?:Week \d+ )?(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Day \d+)$/;

/**
 * Pastes a copy of a workout onto a day, replacing what was there; in ad hoc, a day just after the last adds one.
 * A copy still called by its day ("Mon", "Day 1") takes the new day's name. Left as it is if the week is full.
 */
export function pasteWorkout(p: Programme, workoutId: string, week: number, day: DayKey): Programme {
  const w = p.workouts.find((x) => x.id === workoutId);
  if (!w) return p;
  const r = duplicateWorkout(p, workoutId, dayName(p, week, day));
  let q = r.programme;
  const copy = q.workouts.find((x) => x.id === r.id)!;
  if (DEFAULT_NAME.test(w.name)) copy.name = typeof day === "number" ? `Day ${day + 1}` : DAY_NAMES[day];
  if (q.plan.mode === "adhoc") {
    if (typeof day !== "number") return p;
    const list = (q.plan.weeks[week] as { workouts: string[] }).workouts;
    if (day < list.length) list[day] = r.id;
    else if (day === list.length && list.length < MAX_DAYS) list.push(r.id);
    else return p;
    return pruneWorkouts(q);
  }
  if (typeof day === "number") return p;
  q = setDay(q, week, day, { type: "workout", workout: r.id });
  return q;
}

/**
 * Duplicates a workout onto the next day that has nothing on it: in set days the next free or rest day after it
 * that week; in ad hoc a new day just after it. Gives the new day, or null if there's no room.
 */
export function duplicateToNextDay(p: Programme, week: number, day: DayKey): { programme: Programme; day: DayKey } | null {
  const id = workoutOn(p, week, day);
  if (!id) return null;
  if (p.plan.mode === "adhoc") {
    const n = p.plan.weeks[week]!.workouts.length;
    if (n >= MAX_DAYS || typeof day !== "number") return null;
    let q = pasteWorkout(p, id, week, n);
    q = moveDay(q, week, n, day + 1);
    // Days still called Day 1, Day 2... are renumbered to where they now sit
    const list = (q.plan.weeks[week] as { workouts: string[] }).workouts;
    list.forEach((wid, i) => {
      const w = q.workouts.find((x) => x.id === wid)!;
      if (/^Day \d+$/.test(w.name)) w.name = `Day ${i + 1}`;
    });
    return { programme: q, day: day + 1 };
  }
  if (typeof day === "number") return null;
  const days = p.plan.weeks[week]!.days;
  const next = WEEKDAYS.slice(WEEKDAYS.indexOf(day) + 1).find((d) => days[d].type === "free" || days[d].type === "rest");
  if (!next) return null;
  return { programme: pasteWorkout(p, id, week, next), day: next };
}

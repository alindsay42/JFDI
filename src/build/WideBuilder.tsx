// The programme builder on the PC: exercises on the left, every week of the plan as a grid in the middle,
// and whatever's selected on the right. Drag exercises onto any day, or between days; the keyboard does the
// rest (spec: Building on the PC). Every change goes into the draft straight away, as on the tablet.
import { useLiveQuery } from "dexie-react-hooks";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { WEEKDAYS, type Exercise, type Item, type Programme, type Slot, type Tier, type Weekday } from "../formats/programme.ts";
import { plural } from "../shared/format.ts";
import { ExerciseForm } from "../shared/OwnExercises.tsx";
import { db } from "../store/db.ts";
import { getGyms } from "../store/gyms.ts";
import { equipment, library } from "../store/household.ts";
import { CopyProgramme, DailyCheck, Deloads, DeleteProgramme, KitWarnings, PlanSettings, UseProgramme, useGuard, Weights } from "./BuildProgramme.tsx";
import {
  copyWeek, dayName, duplicateToNextDay, ensureWorkout, findSlot, group, hasExercise, insertExercise, MAX_DAYS, moveDay, moveExercise,
  moveGroup, insertIntoGroup, moveIntoGroup, pasteWorkout, removeDay, removeExercises, renameWorkout, setDay, setSlotProgression, slotProgression, startKg, targetField,
  updateItem, updateSlot, workoutOn, DAY_NAMES, formatRange, TIER_NAMES, type DayKey, type ExerciseAt,
} from "./model.ts";
import { LibraryFilters, useLibraryFilter } from "./PickLists.tsx";
import { useHistory, type History } from "./useHistory.ts";
import type { DraftState } from "./useDraft.ts";
import { GROUP_NAMES, NO_KG, NumberField, Progression, RangeField, RISES, Rises, TierSelect, UNITS } from "./WorkoutEditor.tsx";
import "./wide.css";

/** What's selected: nothing, a week, a day, or one or more exercises (the day last clicked is where new ones go). */
type Selection =
  | { kind: "none" }
  | { kind: "week"; week: number }
  | { kind: "day"; week: number; day: DayKey }
  | { kind: "ex"; week: number; day: DayKey; picks: ExerciseAt[] };

/** What Ctrl+C copied. */
type Clip = { kind: "workout"; workout: string; name: string } | { kind: "week"; week: number };

/** Where a drag lands in a day: between its items, or into one of them (a group, or one standing alone to pair with). */
type Place = { kind: "at"; index: number } | { kind: "into"; item: number; slot: number };

/** What's being dragged. */
type Drag = { kind: "lib"; exercise: string } | { kind: "ex"; from: ExerciseAt } | { kind: "item"; workout: string; index: number };

/** The programme's parts, one tab each, done in order. */
const TABS = [
  { id: "plan", label: "Plan" },
  { id: "workouts", label: "Workouts" },
  { id: "weights", label: "Weights and blocks" },
  { id: "check", label: "Daily check" },
  { id: "people", label: "Who's on it, copy, delete" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const DAY_TYPES = { workout: "Workout", conditioning: "Walk", rest: "Rest", free: "Free" } as const;
type DayType = keyof typeof DAY_TYPES;

const sameDay = (a: DayKey, b: DayKey) => a === b;
const pickKey = (x: ExerciseAt) => `${x.workout}/${x.exercise}`;

/** The days of a week, in order: Monday to Sunday, or Day 1, Day 2... */
function daysOf(p: Programme, week: number): DayKey[] {
  return p.plan.mode === "adhoc" ? p.plan.weeks[week]!.workouts.map((_, i) => i) : [...WEEKDAYS];
}

function typeOf(p: Programme, week: number, day: DayKey): DayType {
  if (p.plan.mode === "adhoc" || typeof day === "number") return "workout";
  return p.plan.weeks[week]!.days[day].type as DayType;
}

/** A line under an exercise's name: "3 × 8 · 60kg", or "8 reps · 60kg" inside a group. */
function slotLine(p: Programme, ex: Exercise | undefined, slot: Slot, single: boolean): string {
  const field = ex ? targetField(ex) : "reps";
  const target = formatRange(slot[field]);
  const unit = field === "reps" ? "" : ` ${UNITS[field]}`;
  const kg = ex && !NO_KG.has(ex.implement) ? startKg(p, slot) : undefined;
  const what = single ? `${slot.sets ?? 1} × ${target}${unit}` : `${target} ${UNITS[field]}`;
  return kg !== undefined ? `${what} · ${kg}kg${ex?.loadPer === "each" ? " each" : ""}` : what;
}

export function WideBuilder({ draft, profile, runners, openWorkout }: {
  draft: DraftState; profile: JFDIProfile | undefined; runners: JFDIProfile[]; openWorkout?: string;
}) {
  const history = useHistory(draft);
  // Everything below changes the programme through Undo's history
  const ed: DraftState = { ...draft, update: (change) => history.update(change) };
  const { guard, asking } = useGuard(ed);
  const p = draft.programme!;
  const gyms = useLiveQuery(() => getGyms(db), []);
  const kit = gyms?.[0]?.kit ?? equipment;

  const [sel, setSel] = useState<Selection>(() => {
    if (openWorkout) {
      for (let w = 0; w < p.plan.weeks.length; w++) {
        const day = daysOf(p, w).find((d) => workoutOn(p, w, d) === openWorkout);
        if (day !== undefined) return { kind: "day", week: w, day };
      }
    }
    return { kind: "none" };
  });
  const [tab, setTab] = useState<Tab>("workouts");
  const [clip, setClip] = useState<Clip | null>(null);
  const [note, setNote] = useState("");
  const [lit, setLit] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  // Exercises that no longer exist (after Undo, say) drop out of the selection
  const picks = sel.kind === "ex" ? sel.picks.filter((x) => hasExercise(p, x.workout, x.exercise)) : [];
  const selection: Selection = sel.kind === "ex" && picks.length === 0 ? { kind: "day", week: sel.week, day: sel.day } : sel.kind === "ex" ? { ...sel, picks } : sel;

  // Where a new exercise goes: the day selected, the day of the exercise selected, or the first workout
  const target = useMemo((): { week: number; day: DayKey } | null => {
    if (selection.kind === "day" || selection.kind === "ex") {
      if (selection.week < p.plan.weeks.length) return { week: selection.week, day: selection.day };
    }
    for (let w = 0; w < p.plan.weeks.length; w++) {
      const d = daysOf(p, w).find((x) => workoutOn(p, w, x));
      if (d !== undefined) return { week: w, day: d };
    }
    return null;
  }, [selection, p]);

  const say = (text: string) => setNote(text);
  const exName = (id: string) => p.exercises.find((e) => e.id === id)?.name ?? library.exercises.find((e) => e.id === id)?.name ?? id;

  /** Adds a library exercise to a day, at the end unless a place is given. */
  const addTo = (exercise: string, week: number, day: DayKey, index?: number) => {
    const made = ensureWorkout(p, week, day);
    if (!made) { say("This week already has 7 days."); return; }
    if (hasExercise(made.programme, made.workout, exercise)) { say(`${dayName(p, week, day)} already has ${exName(exercise)}.`); return; }
    const w = made.programme.workouts.find((x) => x.id === made.workout)!;
    history.update(() => insertExercise(made.programme, made.workout, exercise, index ?? w.items.length, library, kit));
    setSel({ kind: "ex", week, day, picks: [{ workout: made.workout, exercise }] });
    say(`Added ${exName(exercise)} to ${dayName(p, week, day)}.`);
  };

  /** What a group is called once it has n exercises. */
  const groupWord = (n: number) => (n >= 3 ? "giant set" : "superset");
  const listNames = (ids: string[]) => ids.map(exName).join(", ").replace(/, ([^,]*)$/, " and $1");

  const drop = (drag: Drag, week: number, day: DayKey, place: Place) => {
    if (place.kind === "into" && drag.kind !== "item") {
      const id = workoutOn(p, week, day);
      if (!id) return;
      const exercise = drag.kind === "lib" ? drag.exercise : drag.from.exercise;
      const moving = drag.kind === "ex" && drag.from.workout === id;
      if (!moving && hasExercise(p, id, exercise)) { say(`${dayName(p, week, day)} already has ${exName(exercise)}.`); return; }
      const next = drag.kind === "lib"
        ? insertIntoGroup(p, id, exercise, place, library, kit)
        : moveIntoGroup(p, drag.from, { workout: id, ...place });
      if (next === p) return;
      history.update(() => next);
      const made = next.workouts.find((x) => x.id === id)!.items.find((i) => i.slots.some((s) => s.exercise === exercise))!;
      setSel({ kind: "ex", week, day, picks: [{ workout: id, exercise }] });
      say(`Now a ${groupWord(made.slots.length)}: ${listNames(made.slots.map((s) => s.exercise))}.`);
      return;
    }
    const index = place.kind === "at" ? place.index : place.item;
    if (drag.kind === "lib") { addTo(drag.exercise, week, day, index); return; }
    const made = ensureWorkout(p, week, day);
    if (!made) { say("This week already has 7 days."); return; }
    const to = { workout: made.workout, index };
    if (drag.kind === "ex") {
      if (drag.from.workout !== made.workout && hasExercise(made.programme, made.workout, drag.from.exercise)) {
        say(`${dayName(p, week, day)} already has ${exName(drag.from.exercise)}.`);
        return;
      }
      const next = moveExercise(made.programme, drag.from, to);
      if (next !== p) history.update(() => next);
      setSel({ kind: "ex", week, day, picks: [{ workout: made.workout, exercise: drag.from.exercise }] });
      return;
    }
    const item = p.workouts.find((x) => x.id === drag.workout)?.items[drag.index];
    if (!item) return;
    const clash = drag.workout !== made.workout ? item.slots.find((s) => hasExercise(made.programme, made.workout, s.exercise)) : undefined;
    if (clash) { say(`${dayName(p, week, day)} already has ${exName(clash.exercise)}.`); return; }
    const next = moveGroup(made.programme, { workout: drag.workout, index: drag.index }, to);
    if (next !== p) history.update(() => next);
    setSel({ kind: "ex", week, day, picks: item.slots.map((s) => ({ workout: made.workout, exercise: s.exercise })) });
  };

  // ----- Copy, paste, duplicate, remove -----

  const copy = () => {
    if (selection.kind === "week") {
      setClip({ kind: "week", week: selection.week });
      say(`Copied ${p.plan.weeks.length > 1 ? `week ${selection.week + 1}` : "the week"}. Select another week and press Ctrl+V to paste over it.`);
      return;
    }
    if (selection.kind === "day" || selection.kind === "ex") {
      const id = workoutOn(p, selection.week, selection.day);
      if (!id) { say("There's no workout on this day to copy."); return; }
      const name = p.workouts.find((w) => w.id === id)!.name;
      setClip({ kind: "workout", workout: id, name });
      say(`Copied ${name}. Select a day and press Ctrl+V to paste it there.`);
      return;
    }
    say("Select a day or a week to copy.");
  };

  const paste = () => {
    if (!clip) { say("Nothing copied yet. Select a day or a week and press Ctrl+C."); return; }
    if (clip.kind === "week") {
      const to = selection.kind === "none" ? null : selection.week;
      if (to === null || to === clip.week || clip.week >= p.plan.weeks.length) { say("Select another week to paste the copied week over."); return; }
      say(guard((q) => copyWeek(q, clip.week, to), `Copy week ${clip.week + 1} over week ${to + 1}`) ? `Week ${clip.week + 1} pasted over week ${to + 1}.` : "");
      return;
    }
    if (selection.kind !== "day" && selection.kind !== "ex") { say("Select a day to paste the workout onto."); return; }
    if (!p.workouts.some((w) => w.id === clip.workout)) { say(`${clip.name} isn't in the programme any more.`); return; }
    const { week, day } = selection;
    const next = pasteWorkout(p, clip.workout, week, day);
    if (next === p) { say("This week already has 7 days."); return; }
    setSel({ kind: "day", week, day });
    say(guard(() => next, `Paste ${clip.name} over ${dayName(p, week, day)}`) ? `Pasted ${clip.name} onto ${dayName(p, week, day)}.` : "");
  };

  const duplicate = () => {
    if (selection.kind !== "day" && selection.kind !== "ex") { say("Select a day to duplicate its workout."); return; }
    const r = duplicateToNextDay(p, selection.week, selection.day);
    if (!r) {
      say(workoutOn(p, selection.week, selection.day)
        ? (p.plan.mode === "adhoc" ? "This week already has 7 days." : "There's no free or rest day after it this week.")
        : "There's no workout on this day to duplicate.");
      return;
    }
    history.update(() => r.programme);
    setSel({ kind: "day", week: selection.week, day: r.day });
    say(`Duplicated onto ${dayName(p, selection.week, r.day)}.`);
  };

  const removePicks = (list: ExerciseAt[]) => {
    const byWorkout = new Map<string, string[]>();
    for (const x of list) byWorkout.set(x.workout, [...(byWorkout.get(x.workout) ?? []), x.exercise]);
    history.update((q) => [...byWorkout].reduce((acc, [w, ids]) => removeExercises(acc, w, ids), q));
    say(list.length === 1 ? `Removed ${exName(list[0]!.exercise)}.` : `Removed ${list.length} exercises.`);
    if (selection.kind === "ex") setSel({ kind: "day", week: selection.week, day: selection.day });
  };

  const clearDay = (week: number, day: DayKey) => {
    if (p.plan.mode === "adhoc") {
      if (typeof day !== "number" || p.plan.weeks[week]!.workouts.length === 1) { say("A week needs at least one day."); return; }
      guard((q) => removeDay(q, week, day), `Remove ${dayName(p, week, day)}`, workoutOn(p, week, day));
      setSel({ kind: "none" });
    } else if (typeof day !== "number") {
      guard((q) => setDay(q, week, day, { type: "free" }), `Make ${dayName(p, week, day)} Free`, workoutOn(p, week, day));
    }
  };

  // ----- Moving the selection with the arrow keys -----

  const flat = (workout: string) => p.workouts.find((w) => w.id === workout)?.items.flatMap((i) => i.slots.map((s) => s.exercise)) ?? [];

  const arrow = (key: string, alt: boolean) => {
    if (selection.kind === "none" || selection.kind === "week") {
      const t = target;
      if (t) setSel({ kind: "day", week: t.week, day: t.day });
      return;
    }
    const { week, day } = selection;
    const id = workoutOn(p, week, day);
    const across = key === "ArrowLeft" || key === "ArrowRight";
    if (across) {
      const list = daysOf(p, week);
      const step = key === "ArrowLeft" ? -1 : 1;
      let i = list.findIndex((d) => sameDay(d, day)) + step;
      // Moving an exercise skips days without a workout; moving the selection stops on every day
      while (i >= 0 && i < list.length && (selection.kind === "ex") && !workoutOn(p, week, list[i]!)) i += step;
      const next = list[i];
      if (next === undefined) return;
      if (selection.kind === "ex" && picks.length === 1) {
        const pos = Math.min(flat(id!).indexOf(picks[0]!.exercise), flat(workoutOn(p, week, next)!).length);
        const nextId = workoutOn(p, week, next)!;
        if (alt) {
          const ex = picks[0]!.exercise;
          if (hasExercise(p, nextId, ex)) { say(`${dayName(p, week, next)} already has ${exName(ex)}.`); return; }
          const w = p.workouts.find((x) => x.id === nextId)!;
          history.update((q) => moveExercise(q, picks[0]!, { workout: nextId, index: Math.min(pos, w.items.length) }));
          setSel({ kind: "ex", week, day: next, picks: [{ workout: nextId, exercise: ex }] });
          return;
        }
        const there = flat(nextId);
        setSel(there.length ? { kind: "ex", week, day: next, picks: [{ workout: nextId, exercise: there[Math.max(0, Math.min(pos, there.length - 1))]! }] } : { kind: "day", week, day: next });
        return;
      }
      setSel({ kind: "day", week, day: next });
      return;
    }
    if (!id) return;
    const list = flat(id);
    if (selection.kind === "day") {
      if (key === "ArrowDown" && list.length) setSel({ kind: "ex", week, day, picks: [{ workout: id, exercise: list[0]! }] });
      return;
    }
    if (picks.length !== 1) return;
    const at = list.indexOf(picks[0]!.exercise);
    const step = key === "ArrowUp" ? -1 : 1;
    if (alt) {
      // Alt+arrow moves the exercise itself up or down, out of any group it's in
      const w = p.workouts.find((x) => x.id === id)!;
      const ref = findSlot(w, picks[0]!.exercise)!;
      const item = w.items[ref.item]!;
      if (item.type !== "single") {
        history.update((q) => moveExercise(q, picks[0]!, { workout: id, index: step < 0 ? ref.item : ref.item + 1 }));
      } else {
        const dest = ref.item + step;
        if (dest < 0 || dest >= w.items.length) return;
        history.update((q) => moveGroup(q, { workout: id, index: ref.item }, { workout: id, index: step < 0 ? dest : dest + 1 }));
      }
      return;
    }
    const next = list[at + step];
    if (next) setSel({ kind: "ex", week, day, picks: [{ workout: id, exercise: next }] });
    else if (step < 0) setSel({ kind: "day", week, day });
  };

  // ----- The keyboard -----

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (document.querySelector("dialog[open]")) return;
    const el = e.target as HTMLElement | null;
    const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === "s") { e.preventDefault(); void draft.save(); return; }
    if (typing) return;
    // The rest of the keys work on the workouts, so only while they're showing
    if (tab !== "workouts") return;
    if (ctrl && k === "z" && !e.shiftKey) { e.preventDefault(); history.undo(); return; }
    if (ctrl && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); history.redo(); return; }
    // Text picked out on the page copies as text, as usual
    if (ctrl && k === "c" && !getSelection()?.toString()) { e.preventDefault(); copy(); return; }
    if (ctrl && k === "v") { e.preventDefault(); paste(); return; }
    if (ctrl && k === "d") { e.preventDefault(); duplicate(); return; }
    if (ctrl) return;
    if (e.key === "/") { e.preventDefault(); search.current?.focus(); search.current?.select(); return; }
    if (e.key === "Escape") { setSel({ kind: "none" }); return; }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (selection.kind === "ex") { e.preventDefault(); removePicks(picks); }
      else if (selection.kind === "day" && workoutOn(p, selection.week, selection.day)) { e.preventDefault(); clearDay(selection.week, selection.day); }
      return;
    }
    if (e.key === "Enter" && lit && target) { e.preventDefault(); addTo(lit, target.week, target.day); return; }
    if (e.key.startsWith("Arrow")) {
      // Arrow keys on a button or link move the selection, not the page
      e.preventDefault();
      arrow(e.key, e.altKey);
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  const ctx: GridCtx = { p, selection, setSel, history, drop, target, say };

  // The workouts fill the screen from where they start down to its bottom edge
  const cols = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = cols.current;
      if (el) el.style.setProperty("--wb-above", `${Math.round(el.getBoundingClientRect().top + scrollY) + 16}px`);
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  });

  const next = TABS[TABS.findIndex((t) => t.id === tab) + 1];
  return (
    <div className="wide-build">
      <div className="wb-tabs">
        <div role="tablist" aria-label="Parts of the programme">
          {TABS.map((t, i) => (
            <button key={t.id} type="button" role="tab" id={`wb-tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`wb-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                e.stopPropagation();
                const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
                setTab(next.id);
                document.getElementById(`wb-tab-${next.id}`)?.focus();
              }}>
              <span className="wb-step" aria-hidden="true">{i + 1}</span>{t.label}
            </button>
          ))}
        </div>
        <KitWarnings p={p} folded />
      </div>
      <div role="tabpanel" id={`wb-panel-${tab}`} aria-labelledby={`wb-tab-${tab}`} className={`wb-panel wb-panel-${tab}`}>
        {tab === "plan" && <PlanSettings draft={ed} guard={guard} />}
        {tab === "workouts" && (
          <div className="wide-cols" ref={cols}>
            <ExerciseColumn p={p} gyms={gyms ?? []} lit={lit} setLit={setLit} search={search} target={target}
              addTo={addTo} />
            <section className="wb-plan" aria-label="The plan">
              <div className="wb-toolbar">
                <button type="button" className="btn btn-quiet btn-small" disabled={!history.canUndo} onClick={history.undo} title="Ctrl+Z">Undo</button>
                <button type="button" className="btn btn-quiet btn-small" disabled={!history.canRedo} onClick={history.redo} title="Ctrl+Y">Redo</button>
                <p className="wb-note" role="status">{note}</p>
              </div>
              {p.plan.weeks.map((_, w) => <WeekGrid key={w} ctx={ctx} week={w} clip={clip} copyWeek={() => { setSel({ kind: "week", week: w }); setClip({ kind: "week", week: w }); say(`Copied week ${w + 1}. Select another week and press Ctrl+V to paste over it.`); }}
                pasteWeek={() => { if (clip?.kind === "week") say(guard((q) => copyWeek(q, clip.week, w), `Copy week ${clip.week + 1} over week ${w + 1}`) ? `Week ${clip.week + 1} pasted over week ${w + 1}.` : ""); }} />)}
            </section>
            <Details key={JSON.stringify(selection)} p={p} selection={selection} history={history} guard={guard} clip={clip}
              copy={copy} paste={paste} duplicate={duplicate} removePicks={removePicks} clearDay={clearDay} setSel={setSel} />
          </div>
        )}
        {tab === "weights" && <div className="wb-pair"><Weights draft={ed} /><Deloads draft={ed} /></div>}
        {tab === "check" && <DailyCheck draft={ed} />}
        {tab === "people" && (
          <div className="wb-pair">
            {profile && <UseProgramme draft={draft} profile={profile} />}
            {!draft.isNew && <CopyProgramme p={p} />}
            <DeleteProgramme draft={draft} runners={runners} />
          </div>
        )}
        {next && tab !== "workouts" && (
          <p className="wb-next">
            <button type="button" className="btn btn-quiet" onClick={() => { setTab(next.id); scrollTo(0, 0); }}>Next: {next.label}</button>
          </p>
        )}
      </div>
      {asking}
    </div>
  );
}

interface GridCtx {
  p: Programme;
  selection: Selection;
  setSel: (s: Selection) => void;
  history: History;
  drop: (drag: Drag, week: number, day: DayKey, place: Place) => void;
  target: { week: number; day: DayKey } | null;
  say: (text: string) => void;
}

// The thing being dragged, kept here rather than in the browser's drag data, which can't be read until the drop
let dragging: Drag | null = null;

function startDrag(e: React.DragEvent, d: Drag) {
  dragging = d;
  e.dataTransfer.effectAllowed = d.kind === "lib" ? "copy" : "move";
  e.dataTransfer.setData("text/plain", d.kind === "lib" ? d.exercise : d.kind === "ex" ? d.from.exercise : `${d.workout}#${d.index}`);
  e.stopPropagation();
}

// ----- Exercises, on the left -----

function ExerciseColumn({ p, gyms, lit, setLit, search, target, addTo }: {
  p: Programme; gyms: Parameters<typeof useLibraryFilter>[0]; lit: string | null; setLit: (id: string | null) => void;
  search: React.RefObject<HTMLInputElement | null>; target: { week: number; day: DayKey } | null;
  addTo: (exercise: string, week: number, day: DayKey) => void;
}) {
  const f = useLibraryFilter(gyms);
  const [creating, setCreating] = useState(false);
  const shown = f.shown;
  const there = target ? workoutOn(p, target.week, target.day) : undefined;
  const list = useRef<HTMLUListElement>(null);
  const where = target ? dayName(p, target.week, target.day) : null;
  const thereName = there ? p.workouts.find((w) => w.id === there)?.name : undefined;

  // The highlight follows the search: the first match, unless the highlighted one is still shown
  useEffect(() => {
    if (!shown.some((e) => e.id === lit)) setLit(f.search ? shown[0]?.id ?? null : null);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (lit) list.current?.querySelector(`[data-id="${CSS.escape(lit)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [lit]);

  const moveLit = (step: number) => {
    if (!shown.length) return;
    const i = shown.findIndex((e) => e.id === lit);
    setLit(shown[Math.max(0, Math.min(shown.length - 1, i < 0 ? 0 : i + step))]!.id);
  };

  return (
    <section className="wb-lib" aria-labelledby="wb-lib-heading">
      <div className="wb-lib-head">
        <h2 id="wb-lib-heading">Exercises <span className="muted">({shown.length})</span></h2>
        {!creating && <button type="button" className="btn btn-quiet btn-small" onClick={() => setCreating(true)}>+ New exercise</button>}
      </div>
      <div className="wb-lib-filters">
        <input ref={search} type="search" placeholder="Search  /" aria-label="Search exercises" value={f.search}
          onChange={(e) => f.setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); moveLit(1); }
            else if (e.key === "ArrowUp") { e.preventDefault(); moveLit(-1); }
            else if (e.key === "Enter" && target) {
              // Straight after typing, the first match counts as highlighted
              const id = shown.some((x) => x.id === lit) ? lit : shown[0]?.id;
              e.preventDefault();
              if (id) { setLit(id); addTo(id, target.week, target.day); }
            }
            else if (e.key === "Escape") { e.currentTarget.blur(); }
          }} />
        <LibraryFilters f={f} />
      </div>
      <p className="wb-adding" aria-live="polite">
        {where ? <>Adding to <strong>{where}{thereName && thereName !== where ? ` · ${thereName}` : ""}</strong></> : "Add a day to the plan first."}
      </p>
      <p className="hint wb-lib-hint">Double-click or Enter adds here. Click a day to change where, or drag onto any day.</p>
      <ul ref={list} className="wb-lib-list" role="listbox" aria-label="All exercises">
        {shown.map((e) => {
          const inThere = !!there && hasExercise(p, there, e.id);
          return (
            <li key={e.id} data-id={e.id} role="option" aria-selected={lit === e.id} draggable
              className={inThere ? "is-in" : undefined}
              onDragStart={(d) => startDrag(d, { kind: "lib", exercise: e.id })}
              onDragEnd={() => { dragging = null; }}
              onClick={() => setLit(e.id)}
              onDoubleClick={() => target && addTo(e.id, target.week, target.day)}>
              <span>{e.name}</span>
              {inThere && <span className="muted wb-in">in {where}</span>}
            </li>
          );
        })}
        {shown.length === 0 && <li className="pick-empty">Nothing matches</li>}
      </ul>
      {creating && (
        <div className="own-new">
          <h3>New exercise</h3>
          <ExerciseForm gyms={gyms} done={() => setCreating(false)}
            added={(ex) => { if (target) addTo(ex.id, target.week, target.day); }} />
        </div>
      )}
    </section>
  );
}

// ----- The plan, in the middle -----

function WeekGrid({ ctx, week, clip, copyWeek: copyThis, pasteWeek }: {
  ctx: GridCtx; week: number; clip: Clip | null; copyWeek: () => void; pasteWeek: () => void;
}) {
  const { p, selection, setSel } = ctx;
  const several = p.plan.weeks.length > 1;
  const days = daysOf(p, week);
  const canAdd = p.plan.mode === "adhoc" && days.length < MAX_DAYS;
  const picked = selection.kind === "week" && selection.week === week;
  const title = several ? `Week ${week + 1}` : "Every week";
  // Days with a workout get the room; free, rest and walk days stay narrow
  const cols = [...days.map((d) => (typeOf(p, week, d) === "workout" ? "minmax(150px, 1fr)" : "minmax(72px, 110px)")), ...(canAdd ? ["minmax(72px, 90px)"] : [])].join(" ");
  return (
    <section className={`wb-week${picked ? " is-picked" : ""}`} aria-label={title}>
      <div className="wb-week-head">
        <button type="button" className="wb-week-title" aria-pressed={picked} onClick={() => setSel({ kind: "week", week })}>{title}</button>
        {several && (
          <span className="wb-week-tools">
            <button type="button" className="btn btn-quiet btn-small" onClick={copyThis}>Copy week</button>
            {clip?.kind === "week" && clip.week !== week && (
              <button type="button" className="btn btn-quiet btn-small" onClick={pasteWeek}>Paste week {clip.week + 1} here</button>
            )}
          </span>
        )}
      </div>
      <div className="wb-days" style={{ gridTemplateColumns: cols }}>
        {days.map((d) => <DayColumn key={String(d)} ctx={ctx} week={week} day={d} />)}
        {canAdd && <DayColumn ctx={ctx} week={week} day={days.length} adding />}
      </div>
    </section>
  );
}

function DayColumn({ ctx, week, day, adding }: { ctx: GridCtx; week: number; day: DayKey; adding?: boolean }) {
  const { p, selection, setSel, drop } = ctx;
  const id = adding ? undefined : workoutOn(p, week, day);
  const w = id ? p.workouts.find((x) => x.id === id) : undefined;
  const type = adding ? "free" : typeOf(p, week, day);
  const label = typeof day === "number" ? `Day ${day + 1}` : DAY_NAMES[day];
  const body = useRef<HTMLOListElement>(null);
  const [over, setOver] = useState<Place | null>(null);
  const picked = selection.kind === "day" && selection.week === week && sameDay(selection.day, day);
  const current = (selection.kind === "day" || selection.kind === "ex") && selection.week === week && sameDay(selection.day, day);
  // Another day already showing this workout (the same workout on Mon and Thu)
  const shared = id ? daysOf(p, week).find((d) => !sameDay(d, day) && workoutOn(p, week, d) === id && daysOf(p, week).indexOf(d) < daysOf(p, week).indexOf(day)) : undefined;

  /**
   * Where a drag at this height lands. Over a group's exercises, it joins the group there. Over the middle of
   * one standing alone, it pairs with it as a superset. Otherwise it goes between, as an item of its own.
   */
  const placeAt = (y: number): Place => {
    const rows = Array.from(body.current?.children ?? []).filter((c) => (c as HTMLElement).dataset.index !== undefined) as HTMLElement[];
    const joins = dragging?.kind === "lib" || dragging?.kind === "ex";
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!.getBoundingClientRect();
      const slots = Array.from(rows[i]!.querySelectorAll(":scope > .wb-group-slots > li:not(.wb-drop-line)"));
      if (slots.length && joins) {
        if (y < slots[0]!.getBoundingClientRect().top) return { kind: "at", index: i };
        if (y > r.bottom) continue;
        for (let j = 0; j < slots.length; j++) {
          const sr = slots[j]!.getBoundingClientRect();
          if (y < sr.top + sr.height / 2) return { kind: "into", item: i, slot: j };
        }
        return { kind: "into", item: i, slot: slots.length };
      }
      const only = w?.items[i]?.slots[0]?.exercise;
      const self = dragging?.kind === "ex" && dragging.from.workout === id && dragging.from.exercise === only;
      if (!slots.length && joins && !self) {
        if (y < r.top + r.height * 0.3) return { kind: "at", index: i };
        if (y < r.top + r.height * 0.7) return { kind: "into", item: i, slot: 1 };
        continue;
      }
      if (y < r.top + r.height / 2) return { kind: "at", index: i };
    }
    return { kind: "at", index: rows.length };
  };


  const dayLabel = adding ? "New day" : dayName(p, week, day);
  // The day new exercises go to, marked so it's plain where a double-click or Enter adds
  const isTarget = !adding && !!ctx.target && ctx.target.week === week && sameDay(ctx.target.day, day);
  return (
    <div className={`wb-day wb-day-${type}${current ? " is-current" : ""}${picked ? " is-picked" : ""}${over !== null ? " is-over" : ""}${isTarget ? " is-target" : ""}`}
      role="group" aria-label={dayLabel}
      onDragOver={(e) => { if (!dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = dragging.kind === "lib" ? "copy" : "move"; setOver(placeAt(e.clientY)); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
      onDrop={(e) => { e.preventDefault(); const d = dragging; const at = placeAt(e.clientY); dragging = null; setOver(null); if (d) drop(d, week, day, at); }}>
      {adding ? (
        <button type="button" className="wb-day-head wb-add-day" onClick={() => ctx.history.update((q) => ensureWorkout(q, week, day)?.programme ?? q)}>
          <span className="day-label">+ Add day</span>
        </button>
      ) : (
        <button type="button" className="wb-day-head" aria-pressed={picked} aria-label={`${dayLabel}${w ? `: ${w.name}` : `: ${DAY_TYPES[type]}`}`}
          onClick={() => setSel({ kind: "day", week, day })}>
          <span className="day-label">{label}{isTarget && <span className="wb-here">Adding here</span>}</span>
          <span className="day-name">{w ? w.name : type === "conditioning" ? "Walk" : DAY_TYPES[type]}</span>
          {shared !== undefined && <span className="muted wb-shared">Same as {typeof shared === "number" ? `Day ${shared + 1}` : DAY_NAMES[shared]}</span>}
        </button>
      )}
      <ol ref={body} className="wb-items">
        {w?.items.map((item, i) => (
          <ItemCard key={`${i}-${item.slots.map((s) => s.exercise).join("+")}`} ctx={ctx} week={week} day={day} workout={w.id} item={item} index={i}
            lineBefore={over?.kind === "at" && over.index === i} joining={over?.kind === "into" && over.item === i ? over.slot : null} />
        ))}
        {over?.kind === "at" && over.index >= (w?.items.length ?? 0) && <li className="wb-drop-line" aria-hidden="true" />}
        {w && w.items.length === 0 && over === null && <li className="wb-empty muted">Drop exercises here</li>}
      </ol>
    </div>
  );
}

function ItemCard({ ctx, week, day, workout, item, index, lineBefore, joining }: {
  ctx: GridCtx; week: number; day: DayKey; workout: string; item: Item; index: number; lineBefore: boolean;
  /** A drag is over this item, to join it at this place among its exercises */
  joining: number | null;
}) {
  const { p } = ctx;
  // What it will become if the drag is let go: moving inside its own group changes nothing but the order
  const inside = dragging?.kind === "ex" && dragging.from.workout === workout && item.slots.some((s) => dragging?.kind === "ex" && s.exercise === dragging.from.exercise);
  const becomes = joining === null || inside ? null : item.slots.length + 1 >= 3 ? (item.type === "giant" ? "Joins the giant set" : "Makes a giant set") : "Makes a superset";
  if (item.type === "single") {
    return (
      <>
        {lineBefore && <li className="wb-drop-line" aria-hidden="true" />}
        <li data-index={index} className={joining !== null ? "is-pairing" : undefined}>
          <ExerciseCard ctx={ctx} week={week} day={day} workout={workout} slot={item.slots[0]} single />
          {becomes && <span className="wb-becomes">{becomes}</span>}
        </li>
      </>
    );
  }
  const name = GROUP_NAMES[item.type];
  return (
    <>
      {lineBefore && <li className="wb-drop-line" aria-hidden="true" />}
      <li data-index={index} className={`wb-group wb-group-${item.type}${joining !== null ? " is-joining" : ""}`}>
        <div className="wb-group-head" draggable title="Drag to move the whole group"
          onDragStart={(e) => startDrag(e, { kind: "item", workout, index })} onDragEnd={() => { dragging = null; }}
          onClick={() => ctx.setSel({ kind: "ex", week, day, picks: item.slots.map((s) => ({ workout, exercise: s.exercise })) })}>
          <span>{name}</span> <span className="muted">× {item.rounds}</span>
        </div>
        <ol className="wb-group-slots">
          {item.slots.map((s, j) => (
            <Fragment key={s.exercise}>
              {joining === j && <li className="wb-drop-line" aria-hidden="true" />}
              <li><ExerciseCard ctx={ctx} week={week} day={day} workout={workout} slot={s} single={false} /></li>
            </Fragment>
          ))}
          {joining === item.slots.length && <li className="wb-drop-line" aria-hidden="true" />}
        </ol>
        {becomes && <span className="wb-becomes">{becomes}</span>}
        {p.readiness.preset !== "off" && <span className="visually-hidden">{TIER_NAMES[item.tier]}</span>}
      </li>
    </>
  );
}

function ExerciseCard({ ctx, week, day, workout, slot, single }: {
  ctx: GridCtx; week: number; day: DayKey; workout: string; slot: Slot; single: boolean;
}) {
  const { p, selection, setSel } = ctx;
  const ex = p.exercises.find((e) => e.id === slot.exercise);
  const name = ex?.name ?? slot.exercise;
  const me = { workout, exercise: slot.exercise };
  // Selected wherever it shows: a workout on two days is the same workout
  const on = selection.kind === "ex" && selection.picks.some((x) => pickKey(x) === pickKey(me));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (on && selection.kind === "ex" && selection.picks.length === 1) ref.current?.focus({ preventScroll: false }); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (more: boolean) => {
    // Ctrl-click (or Shift-click) adds to the selection, to change several at once
    if (more && selection.kind === "ex") {
      const rest = selection.picks.filter((x) => pickKey(x) !== pickKey(me));
      setSel({ kind: "ex", week, day, picks: on ? rest : [...selection.picks, me] });
    } else {
      setSel({ kind: "ex", week, day, picks: [me] });
    }
  };
  // A div rather than a button: the browser won't start dragging a button
  return (
    <div ref={ref} role="button" tabIndex={0} className={`wb-ex${on ? " is-on" : ""}`} aria-pressed={on} draggable
      onDragStart={(e) => startDrag(e, { kind: "ex", from: me })} onDragEnd={() => { dragging = null; }}
      onClick={(e) => pick(e.ctrlKey || e.metaKey || e.shiftKey)}
      onKeyDown={(e) => { if (e.key === " " || (e.key === "Enter" && !e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); pick(e.shiftKey); } }}>
      <span className="wb-ex-name">{name}</span>
      <span className="wb-ex-line muted">{slotLine(p, ex, slot, single)}</span>
    </div>
  );
}

/** For one exercise standing alone: pair it with the one above or below, or join the group there. */
function PairButtons({ p, one, history }: { p: Programme; one: ExerciseAt & { ref: { item: number } }; history: History }) {
  const w = p.workouts.find((x) => x.id === one.workout);
  if (!w) return null;
  const name = (id: string) => p.exercises.find((e) => e.id === id)?.name ?? id;
  const near = ([-1, 1] as const).flatMap((d) => {
    const item = w.items[one.ref.item + d];
    if (!item) return [];
    const where = d < 0 ? "above" : "below";
    const label = item.type === "single" ? `Superset with ${name(item.slots[0].exercise)}` : `Join the ${GROUP_NAMES[item.type].toLowerCase()} ${where}`;
    return [{ d, label, to: { workout: one.workout, item: one.ref.item + d, slot: d < 0 ? item.slots.length : 0 } }];
  });
  return (
    <>
      {near.map((n) => (
        <button key={n.d} type="button" className="btn btn-quiet btn-small" onClick={() => history.update((q) => moveIntoGroup(q, one, n.to))}>{n.label}</button>
      ))}
    </>
  );
}

// ----- Details, on the right -----

function Details({ p, selection, history, guard, clip, copy, paste, duplicate, removePicks, clearDay, setSel }: {
  p: Programme; selection: Selection; history: History; guard: ReturnType<typeof useGuard>["guard"]; clip: Clip | null;
  copy: () => void; paste: () => void; duplicate: () => void; removePicks: (l: ExerciseAt[]) => void;
  clearDay: (week: number, day: DayKey) => void; setSel: (s: Selection) => void;
}) {
  return (
    <aside className="wb-details" aria-label="Details">
      {selection.kind === "none" && <Nothing />}
      {selection.kind === "week" && (
        <>
          <h2>{p.plan.weeks.length > 1 ? `Week ${selection.week + 1}` : "Every week"}</h2>
          <p className="hint">Copy a week with Ctrl+C, then select another week and press Ctrl+V to paste it over that one.</p>
          {p.plan.weeks.length > 1 && (
            <div className="wb-actions">
              <button type="button" className="btn btn-quiet btn-small" onClick={copy}>Copy week</button>
              {clip?.kind === "week" && clip.week !== selection.week && (
                <button type="button" className="btn btn-quiet btn-small" onClick={paste}>Paste week {clip.week + 1} here</button>
              )}
            </div>
          )}
        </>
      )}
      {selection.kind === "day" && (
        <DayDetails p={p} week={selection.week} day={selection.day} history={history} guard={guard} clip={clip}
          copy={copy} paste={paste} duplicate={duplicate} clearDay={clearDay} setSel={setSel} />
      )}
      {selection.kind === "ex" && <ExerciseDetails p={p} picks={selection.picks} history={history} removePicks={removePicks} setSel={setSel} at={selection} />}
    </aside>
  );
}

function Nothing() {
  return (
    <>
      <h2>Details</h2>
      <p className="hint">Click an exercise or a day to change it here. Drag exercises from the left onto any day, or between days.</p>
      <p className="hint">Supersets and giant sets: drop an exercise onto another to pair them, or among a group's exercises to add it. Drag one out of a group to take it out. Two make a superset, three or more a giant set.</p>
      <h3>Keyboard</h3>
      <dl className="wb-keys">
        <dt><kbd>/</kbd></dt><dd>Search exercises; <kbd>Enter</kbd> adds the highlighted one to the selected day</dd>
        <dt><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd></dt><dd>Move between exercises and days</dd>
        <dt><kbd>Alt</kbd> + arrows</dt><dd>Move the selected exercise</dd>
        <dt><kbd>Delete</kbd></dt><dd>Remove the selected exercises</dd>
        <dt><kbd>Ctrl</kbd>+click</dt><dd>Select several, to change them together</dd>
        <dt><kbd>Ctrl+C</kbd> <kbd>Ctrl+V</kbd></dt><dd>Copy and paste a workout or a whole week</dd>
        <dt><kbd>Ctrl+D</kbd></dt><dd>Duplicate a workout onto the next free day</dd>
        <dt><kbd>Ctrl+Z</kbd> <kbd>Ctrl+Y</kbd></dt><dd>Undo and redo</dd>
        <dt><kbd>Ctrl+S</kbd></dt><dd>Save</dd>
      </dl>
    </>
  );
}

function DayDetails({ p, week, day, history, guard, clip, copy, paste, duplicate, clearDay, setSel }: {
  p: Programme; week: number; day: DayKey; history: History; guard: ReturnType<typeof useGuard>["guard"]; clip: Clip | null;
  copy: () => void; paste: () => void; duplicate: () => void; clearDay: (week: number, day: DayKey) => void; setSel: (s: Selection) => void;
}) {
  const id = workoutOn(p, week, day);
  const w = id ? p.workouts.find((x) => x.id === id) : undefined;
  const type = typeOf(p, week, day);
  const name = dayName(p, week, day);
  const n = w ? w.items.reduce((sum, i) => sum + i.slots.length, 0) : 0;
  const adhoc = p.plan.mode === "adhoc";
  const count = daysOf(p, week).length;
  return (
    <>
      <h2>{name}</h2>
      {!adhoc && typeof day !== "number" && (
        <label className="field field-inline">
          <span>{DAY_NAMES[day]} is</span>
          <select aria-label={`${DAY_NAMES[day]} is`} value={type}
            onChange={(e) => {
              const c = e.target.value as DayType;
              guard((q) => setDay(q, week, day as Weekday, c === "conditioning" ? { type: "conditioning", activity: "Walk" } : { type: c }), `Make ${name} ${DAY_TYPES[c]}`, id);
            }}>
            {(Object.keys(DAY_TYPES) as DayType[]).map((t) => <option key={t} value={t}>{DAY_TYPES[t]}</option>)}
          </select>
        </label>
      )}
      {w && (
        <>
          <label className="field">
            <span>Workout name</span>
            <input value={w.name} maxLength={80} onChange={(e) => history.update((q) => renameWorkout(q, w.id, e.target.value), `name:${w.id}`)} />
          </label>
          <p className="hint">{n ? plural(n, "exercise") : "No exercises yet. Drag some in from the left, or double-click one."}</p>
          <div className="wb-actions">
            <button type="button" className="btn btn-quiet btn-small" onClick={copy} title="Ctrl+C">Copy workout</button>
            <button type="button" className="btn btn-quiet btn-small" onClick={duplicate} title="Ctrl+D">Duplicate to next free day</button>
          </div>
        </>
      )}
      {clip?.kind === "workout" && clip.workout !== id && (
        <div className="wb-actions">
          <button type="button" className="btn btn-small" onClick={paste} title="Ctrl+V">Paste {clip.name} here</button>
        </div>
      )}
      {adhoc && typeof day === "number" && (
        <div className="wb-actions">
          <button type="button" className="btn btn-quiet btn-small" disabled={day === 0}
            onClick={() => { history.update((q) => moveDay(q, week, day, day - 1)); setSel({ kind: "day", week, day: day - 1 }); }}>Move earlier</button>
          <button type="button" className="btn btn-quiet btn-small" disabled={day >= count - 1}
            onClick={() => { history.update((q) => moveDay(q, week, day, day + 1)); setSel({ kind: "day", week, day: day + 1 }); }}>Move later</button>
          <button type="button" className="btn btn-quiet btn-small" disabled={count === 1} onClick={() => clearDay(week, day)}>Remove day</button>
        </div>
      )}
    </>
  );
}

/** One exercise, or several changed together. A box several disagree on starts blank, and what's typed goes to them all. */
function ExerciseDetails({ p, picks, history, removePicks, setSel, at }: {
  p: Programme; picks: ExerciseAt[]; history: History; removePicks: (l: ExerciseAt[]) => void; setSel: (s: Selection) => void;
  at: { week: number; day: DayKey };
}) {
  const rows = picks.flatMap((x) => {
    const w = p.workouts.find((y) => y.id === x.workout);
    const ref = w && findSlot(w, x.exercise);
    if (!w || !ref) return [];
    const item = w.items[ref.item]!;
    return [{ ...x, ref, item, slot: item.slots[ref.slot]!, ex: p.exercises.find((e) => e.id === x.exercise) }];
  });
  if (!rows.length) return null;
  const one = rows.length === 1 ? rows[0]! : null;
  const key = picks.map(pickKey).join(",");
  const each = (change: (q: Programme, r: (typeof rows)[number]) => Programme, field: string) =>
    history.update((q) => rows.reduce((acc, r) => {
      // Find it again in the changing programme: an earlier change can't move it, but stay safe
      const w = acc.workouts.find((y) => y.id === r.workout)!;
      const ref = findSlot(w, r.exercise);
      return ref ? change(acc, { ...r, ref, item: w.items[ref.item]!, slot: w.items[ref.item]!.slots[ref.slot]! }) : acc;
    }, q), `${field}:${key}`);
  const same = <T,>(get: (r: (typeof rows)[number]) => T): { value: T | undefined; mixed: boolean } => {
    const vals = rows.map(get);
    const first = JSON.stringify(vals[0]);
    return vals.every((v) => JSON.stringify(v) === first) ? { value: vals[0], mixed: false } : { value: undefined, mixed: true };
  };

  const allSingle = rows.every((r) => r.item.type === "single");
  const fields = new Set(rows.map((r) => (r.ex ? targetField(r.ex) : "reps")));
  const field = fields.size === 1 ? [...fields][0]! : null;
  const weighted = rows.every((r) => r.ex && !NO_KG.has(r.ex.implement));
  const unweighted = rows.every((r) => r.ex && NO_KG.has(r.ex.implement));
  const each_ = rows.every((r) => r.ex?.loadPer === "each");
  const checkOn = p.readiness.preset !== "off";
  const repeat = p.weights === "repeat";
  // The whole of one group selected (its heading clicked): its rounds and rest
  const groupItem = rows[0]!.item.type !== "single" && rows.every((r) => r.workout === rows[0]!.workout && r.ref.item === rows[0]!.ref.item) ? rows[0]!.item : null;
  const sameWorkout = rows.every((r) => r.workout === rows[0]!.workout);
  const label = one ? (one.ex?.name ?? one.exercise) : `${rows.length} exercises`;

  const sets = same((r) => r.slot.sets);
  const target = field ? same((r) => r.slot[field]) : null;
  const kg = same((r) => startKg(p, r.slot));
  // A rest set on the exercise itself (from a programme file) counts first, as in the workout
  const rest = same((r) => r.slot.restSec ?? r.item.restSec);
  // Left blank, each exercise rests for its own usual time: 90 seconds unless the library says otherwise
  const usual = same((r) => r.ex?.restSec ?? 90);
  const tier = same((r) => r.item.tier);
  const prog = same((r) => slotProgression(p, r.workout, r.ref));
  const first = rows[0]!;

  return (
    <div role="region" aria-label={label}>
      <h2>{label}</h2>
      {one ? (
        <p className="hint">{dayName(p, at.week, at.day)}{one.item.type !== "single" ? ` · ${GROUP_NAMES[one.item.type]}` : ""}</p>
      ) : (
        <ul className="wb-picked">{rows.map((r) => <li key={pickKey(r)}>{r.ex?.name ?? r.exercise}</li>)}</ul>
      )}

      {groupItem && (
        <fieldset className="wb-fields">
          <legend>{GROUP_NAMES[groupItem.type]}</legend>
          <NumberField label="Rounds" value={(groupItem as { rounds: number }).rounds} min={1} max={groupItem.type === "finisher" ? 50 : 20} whole suffix="rounds"
            onCommit={(v) => history.update((q) => updateItem(q, first.workout, first.ref.item, { rounds: v ?? 1 }), `rounds:${key}`)} />
          <NumberField label="Rest after each round" value={groupItem.restSec} min={0} max={3600} whole optional suffix="s rest"
            onCommit={(v) => history.update((q) => updateItem(q, first.workout, first.ref.item, { restSec: v ?? null }), `grest:${key}`)} />
          {checkOn && <TierSelect label={`${GROUP_NAMES[groupItem.type]} priority`} tier={groupItem.tier}
            onChange={(t) => history.update((q) => updateItem(q, first.workout, first.ref.item, { tier: t }))} />}
        </fieldset>
      )}

      <div className="wb-fields">
        {weighted && (
          <label className="wb-field"><span>Weight</span>
            <NumberField label={`${label} weight`} value={kg.value} mixed={kg.mixed} min={0} max={1000} optional suffix={each_ ? "kg each" : "kg"}
              onCommit={(v) => each((q, r) => updateSlot(q, r.workout, r.ref, { start: v === undefined ? undefined : { kg: v } }), "kg")} />
          </label>
        )}
        {allSingle && (
          <label className="wb-field"><span>Sets</span>
            <NumberField label={`${label} sets`} value={sets.value} mixed={sets.mixed} min={1} max={20} whole suffix="sets"
              onCommit={(v) => each((q, r) => updateSlot(q, r.workout, r.ref, { sets: v ?? 1 }), "sets")} />
          </label>
        )}
        {field && target && (
          <label className="wb-field"><span>{field === "reps" ? "Reps" : field === "seconds" ? "Time" : field === "metres" ? "Distance" : "Calories"}</span>
            <RangeField label={`${label} ${UNITS[field]}`} value={target.value} mixed={target.mixed} suffix={UNITS[field]!}
              onCommit={(r) => each((q, x) => updateSlot(q, x.workout, x.ref, { [field]: r } as Partial<Slot>), "target")} />
          </label>
        )}
        {allSingle && (
          <label className="wb-field"><span>Rest</span>
            <NumberField label={`${label} rest`} value={rest.value} mixed={rest.mixed} min={0} max={3600} whole optional suffix="s"
              onCommit={(v) => each((q, r) => updateSlot(updateItem(q, r.workout, r.ref.item, { restSec: v ?? null }), r.workout, r.ref, { restSec: undefined }), "rest")} />
          </label>
        )}
        {checkOn && allSingle && (
          <label className="wb-field"><span>Priority</span>
            <select className="tier-select" aria-label={`${label} priority`} value={tier.value ?? ""}
              onChange={(e) => each((q, r) => updateItem(q, r.workout, r.ref.item, { tier: e.target.value as Tier }), "tier")}>
              {tier.mixed && <option value="">Mixed</option>}
              {(Object.keys(TIER_NAMES) as Tier[]).map((t) => <option key={t} value={t}>{TIER_NAMES[t]}</option>)}
            </select>
          </label>
        )}
      </div>
      {allSingle && rest.value === undefined && !rest.mixed && (
        <p className="hint">{usual.mixed ? "Left blank, each rests for its usual time." : `Left blank, rest is ${usual.value} seconds, ${one ? "this exercise's" : "their"} usual.`}</p>
      )}

      {weighted && !repeat && field && (
        <>
          {prog.mixed && <p className="hint">These go up in different ways. A change here goes to them all.</p>}
          <Progression name={label} field={field} choice={prog.value ?? slotProgression(p, first.workout, first.ref)} steps={rows.every((r) => !!r.ex?.weights)}
            onChange={(c) => each((q, r) => setSlotProgression(q, r.workout, r.ref, c), "prog")} />
        </>
      )}
      {unweighted && !repeat && (field === "reps" || field === "seconds") && (
        <Rises name={label} field={field} rises={!prog.mixed ? (prog.value ?? slotProgression(p, first.workout, first.ref)).style !== "none" : true}
          onChange={(on) => each((q, r) => setSlotProgression(q, r.workout, r.ref, RISES[on ? "on" : "off"]), "rises")} />
      )}
      {!weighted && !unweighted && <p className="hint">Weight and how it goes up are set for one kind of exercise at a time.</p>}

      <div className="wb-actions">
        {sameWorkout && rows.length >= 2 && !groupItem && (
          <button type="button" className="btn btn-small" onClick={() => history.update((q) => group(q, first.workout, rows.map((r) => r.exercise)))}>
            {rows.length === 2 ? "Make a superset" : "Make a giant set"}
          </button>
        )}
        {groupItem && rows.length === groupItem.slots.length && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => {
            // Splitting a group: each exercise stands on its own again, in the same order
            history.update((q) => rows.reduce((acc, r) => group(acc, r.workout, [r.exercise]), q));
          }}>Split up</button>
        )}
        {one && one.item.type === "single" && <PairButtons p={p} one={one} history={history} />}
        {one && one.item.type !== "single" && (
          <button type="button" className="btn btn-quiet btn-small" onClick={() => history.update((q) => group(q, one.workout, [one.exercise]))}>
            Take out of {GROUP_NAMES[one.item.type].toLowerCase()}
          </button>
        )}
        <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => removePicks(picks)} title="Delete">
          Remove{rows.length > 1 ? ` ${rows.length}` : ""}
        </button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => setSel({ kind: "day", week: at.week, day: at.day })}>Done</button>
      </div>
    </div>
  );
}

import { describe, expect, it } from "vitest";
import {
  addExercises, dayName, duplicateToNextDay, ensureWorkout, findSlot, hasExercise, insertExercise, moveExercise, moveGroup, newProgramme,
  pasteWorkout, setDay, setMode, setWeekCount, workoutOn,
} from "../../src/build/model.ts";
import { asFile, asProgramme, type Programme } from "../../src/formats/programme.ts";
import { checkAgainstLibrary, validateProgramme } from "../../src/formats/validate.js";
import { equipment, library } from "../../src/store/household.ts";
import { BLOCK1 } from "../helpers/block1.ts";

// Block 1: Session A is squat, bench+row superset, RDL, then a giant set; Session B is deadlift, OHP+pull-up, goblet squat, a giant set
const block1 = () => structuredClone(asProgramme(BLOCK1));
const problems = (p: Programme) => [...validateProgramme(asFile(p)), ...checkAgainstLibrary(asFile(p), library, equipment)];
const now = new Date("2026-12-21T12:00:00Z");
const shape = (p: Programme, w: string) =>
  p.workouts.find((x) => x.id === w)!.items.map((i) => `${i.type}:${i.slots.map((s) => s.exercise).join("+")}`);

describe("dragging exercises in the wide builder", () => {
  it("moves an exercise to another day, standing alone where it was dropped", () => {
    const p = moveExercise(block1(), { workout: "session-a", exercise: "romanian-deadlift" }, { workout: "session-b", index: 1 });
    expect(shape(p, "session-a")).toEqual(["single:back-squat", "superset:bench-press+barbell-row", "giant:db-lateral-raise+plank+battle-ropes"]);
    expect(shape(p, "session-b").slice(0, 2)).toEqual(["single:deadlift", "single:romanian-deadlift"]);
    expect(problems(p)).toEqual([]);
  });

  it("takes an exercise out of its group; a pair left with one stands alone and keeps the rounds as sets", () => {
    const p = moveExercise(block1(), { workout: "session-a", exercise: "barbell-row" }, { workout: "session-b", index: 99 });
    expect(shape(p, "session-a")[1]).toBe("single:bench-press");
    expect(p.workouts.find((w) => w.id === "session-a")!.items[1]!.slots[0].sets).toBe(5);
    const row = p.workouts.find((w) => w.id === "session-b")!.items.at(-1)!;
    expect(row).toMatchObject({ type: "single", slots: [{ exercise: "barbell-row", sets: 5 }] });
    expect(problems(p)).toEqual([]);
  });

  it("a giant set losing one stays a group, and a moved exercise can be reordered within its own day", () => {
    let p = moveExercise(block1(), { workout: "session-a", exercise: "plank" }, { workout: "session-a", index: 0 });
    expect(shape(p, "session-a")).toEqual(["single:plank", "single:back-squat", "superset:bench-press+barbell-row", "single:romanian-deadlift", "superset:db-lateral-raise+battle-ropes"]);
    // A single exercise moved down its own day: the index counts the items before the move
    p = moveExercise(p, { workout: "session-a", exercise: "plank" }, { workout: "session-a", index: 3 });
    expect(shape(p, "session-a").slice(0, 3)).toEqual(["single:back-squat", "superset:bench-press+barbell-row", "single:plank"]);
  });

  it("leaves things as they are for a day that already has it, or anything missing", () => {
    const p = block1();
    const q = addExercises(p, "session-b", ["back-squat"], library, equipment);
    expect(moveExercise(q, { workout: "session-a", exercise: "back-squat" }, { workout: "session-b", index: 0 })).toBe(q);
    expect(moveExercise(p, { workout: "session-a", exercise: "nope" }, { workout: "session-b", index: 0 })).toBe(p);
    expect(moveExercise(p, { workout: "nope", exercise: "back-squat" }, { workout: "session-b", index: 0 })).toBe(p);
    expect(moveExercise(p, { workout: "session-a", exercise: "back-squat" }, { workout: "nope", index: 0 })).toBe(p);
  });

  it("moves a whole group to another day, or within its own; refuses a clash", () => {
    let p = moveGroup(block1(), { workout: "session-a", index: 1 }, { workout: "session-b", index: 0 });
    expect(shape(p, "session-b")[0]).toBe("superset:bench-press+barbell-row");
    expect(shape(p, "session-a")).toHaveLength(3);
    p = moveGroup(p, { workout: "session-b", index: 0 }, { workout: "session-b", index: 2 });
    expect(shape(p, "session-b").slice(0, 2)).toEqual(["single:deadlift", "superset:bench-press+barbell-row"]);
    // Dropped where it already is: nothing changes
    expect(moveGroup(p, { workout: "session-b", index: 1 }, { workout: "session-b", index: 2 })).toBe(p);
    expect(moveGroup(p, { workout: "session-b", index: 1 }, { workout: "session-b", index: 1 })).toBe(p);
    const clash = addExercises(block1(), "session-b", ["bench-press"], library, equipment);
    expect(moveGroup(clash, { workout: "session-a", index: 1 }, { workout: "session-b", index: 0 })).toBe(clash);
    expect(moveGroup(clash, { workout: "session-a", index: 9 }, { workout: "session-b", index: 0 })).toBe(clash);
    expect(moveGroup(clash, { workout: "session-a", index: 1 }, { workout: "nope", index: 0 })).toBe(clash);
    expect(problems(p)).toEqual([]);
  });

  it("adds a library exercise at the place it's dropped, once", () => {
    const p = insertExercise(block1(), "session-a", "front-squat", 1, library, equipment);
    expect(shape(p, "session-a")[1]).toBe("single:front-squat");
    expect(insertExercise(p, "session-a", "front-squat", 0, library, equipment)).toBe(p);
    expect(problems(p)).toEqual([]);
  });

  it("finds an exercise in a workout", () => {
    const w = block1().workouts[0]!;
    expect(findSlot(w, "barbell-row")).toEqual({ item: 1, slot: 1 });
    expect(findSlot(w, "deadlift")).toBeNull();
    expect(hasExercise(block1(), "nope", "deadlift")).toBe(false);
  });
});

describe("days in the wide builder", () => {
  const setDays = () => setMode(addExercises(newProgramme("P", [], now), "day-1", ["back-squat"], library, equipment), "setDays");

  it("names days, with the week when there's more than one", () => {
    const p = block1();
    expect(dayName(p, 0, 1)).toBe("Day 2");
    expect(dayName(setWeekCount(setDays(), 2), 1, "wed")).toBe("Week 2 Wed");
    expect(workoutOn(p, 0, "mon")).toBeUndefined();
    expect(workoutOn(setDays(), 0, 0)).toBeUndefined();
    expect(workoutOn(setDays(), 0, "mon")).toBe("day-1");
    expect(workoutOn(setDays(), 0, "tue")).toBeUndefined();
  });

  it("an exercise dropped on a free day makes it a workout day; in ad hoc, on the next day adds one", () => {
    const s = ensureWorkout(setDays(), 0, "wed")!;
    expect(s.programme.plan.mode === "setDays" && s.programme.plan.weeks[0]!.days.wed).toEqual({ type: "workout", workout: s.workout });
    expect(ensureWorkout(setDays(), 0, "mon")!.workout).toBe("day-1");
    expect(ensureWorkout(setDays(), 0, 3)).toBeNull();
    const a = ensureWorkout(block1(), 0, 2)!;
    expect(a.programme.plan.mode === "adhoc" && a.programme.plan.weeks[0]!.workouts).toHaveLength(3);
    expect(ensureWorkout(block1(), 0, 5)).toBeNull();
    expect(ensureWorkout(block1(), 0, "mon")).toBeNull();
    let full = block1();
    for (let i = 0; i < 5; i++) full = ensureWorkout(full, 0, i + 2)!.programme;
    expect(ensureWorkout(full, 0, 7)).toBeNull();
  });

  it("pastes a copy of a workout onto a day, renaming a copy still called by its day", () => {
    let p = pasteWorkout(setDays(), "day-1", 0, "thu");
    const thu = workoutOn(p, 0, "thu")!;
    expect(thu).not.toBe("day-1");
    expect(p.workouts.find((w) => w.id === thu)).toMatchObject({ name: "Thu", items: p.workouts[0]!.items });
    // Over a day that had a workout: that one goes
    p = addExercises(p, thu, ["deadlift"], library, equipment);
    p = pasteWorkout(p, "day-1", 0, "thu");
    expect(p.workouts).toHaveLength(2);
    expect(problems(p)).toEqual([]);
    expect(pasteWorkout(p, "nope", 0, "thu")).toBe(p);
    expect(pasteWorkout(p, "day-1", 0, 1)).toBe(p);
  });

  it("pastes in ad hoc over a day, onto a new day after the last, but not further", () => {
    let p = pasteWorkout(block1(), "session-a", 0, 1);
    expect(p.plan.mode === "adhoc" && p.plan.weeks[0]!.workouts).toHaveLength(2);
    expect(p.workouts.map((w) => w.name)).toEqual(["Session A", "Session A"]);
    p = pasteWorkout(block1(), "session-b", 0, 2);
    expect(p.plan.mode === "adhoc" && p.plan.weeks[0]!.workouts).toHaveLength(3);
    expect(pasteWorkout(block1(), "session-b", 0, 4)).toEqual(block1());
    expect(pasteWorkout(block1(), "session-b", 0, "mon")).toEqual(block1());
    expect(problems(p)).toEqual([]);
  });

  it("duplicates onto the next free or rest day in set days", () => {
    let p = setDay(setDays(), 0, "tue", { type: "conditioning", activity: "Walk" });
    const r = duplicateToNextDay(p, 0, "mon")!;
    expect(r.day).toBe("wed");
    p = r.programme;
    for (const d of ["thu", "fri", "sat", "sun"] as const) p = setDay(p, 0, d, { type: "conditioning", activity: "Walk" });
    expect(duplicateToNextDay(p, 0, "wed")).toBeNull();
    expect(duplicateToNextDay(p, 0, "tue")).toBeNull();
    expect(duplicateToNextDay(p, 0, 0)).toBeNull();
  });

  it("duplicates to just after it in ad hoc, renumbering days still called Day N", () => {
    let p = newProgramme("P", [], now);
    p = addExercises(p, "day-1", ["back-squat"], library, equipment);
    p = ensureWorkout(p, 0, 1)!.programme;
    const r = duplicateToNextDay(p, 0, 0)!;
    expect(r.day).toBe(1);
    const ids = r.programme.plan.mode === "adhoc" ? r.programme.plan.weeks[0]!.workouts : [];
    expect(ids.map((id) => r.programme.workouts.find((w) => w.id === id)!.name)).toEqual(["Day 1", "Day 2", "Day 3"]);
    expect(r.programme.workouts.find((w) => w.id === ids[1])!.items).toHaveLength(1);
    expect(duplicateToNextDay(block1(), 0, "mon")).toBeNull();
    let full = block1();
    for (let i = 0; i < 5; i++) full = ensureWorkout(full, 0, i + 2)!.programme;
    expect(duplicateToNextDay(full, 0, 0)).toBeNull();
  });
});

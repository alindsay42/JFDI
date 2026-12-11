// Data that comes with the app: the household equipment list and the exercise library. The library also
// holds the household's own exercises, kept up to date by store/exercises.ts.
// No programmes come with the app: everyone builds their own (Andrew, 7 November 2026).
import equipmentJson from "../../data/equipment.json" with { type: "json" };
import libraryJson from "../../data/library.json" with { type: "json" };
import type { JFDIHouseholdEquipment } from "../formats/generated/equipment.ts";
import type { Exercise, JFDIExerciseLibrary } from "../formats/generated/library.ts";
import type { JFDIProgrammeFile } from "../formats/generated/programme.ts";

export const equipment = equipmentJson as unknown as JFDIHouseholdEquipment;
/** The library as it comes with the app */
export const bundledLibrary = libraryJson as unknown as JFDIExerciseLibrary;
/** Every exercise there is to choose from: the app's, then the household's own. */
export const library: JFDIExerciseLibrary = { ...bundledLibrary, exercises: [...bundledLibrary.exercises] as JFDIExerciseLibrary["exercises"] };

/** Puts the household's own exercises into the library, replacing any there before. */
export function setOwnExercises(own: Exercise[]): void {
  library.exercises = [...bundledLibrary.exercises, ...own] as JFDIExerciseLibrary["exercises"];
}
/** What a bar of a type usually weighs, from the household equipment list that comes with the app */
export const typicalBarKg = (barType: string): number =>
  equipment.items.find((i) => i.kind === "bar" && i.barType === barType)?.kg ?? 20;

export const BUNDLED_PROGRAMMES: JFDIProgrammeFile[] = [];

/**
 * Programmes that used to come with the app, by id and the versions that shipped. Each is removed from
 * a device when nobody is running it and it was never changed there.
 */
export const RETIRED_PROGRAMMES: Record<string, string[]> = {
  "strength-block-1": ["2026-11-06T23:30:00Z", "2026-11-07T16:00:00Z"],
};

/**
 * A programme with each exercise's "plates only" weight from the library, for programmes that copied an
 * exercise before the library said so (landmines before 0.34.0). Programmes keep their own copy of each
 * exercise, so this fills in what the copy lacks and changes nothing else.
 */
export function withLibraryLoads<P extends { exercises: Array<{ id: string; loadPer?: string }> }>(p: P): P {
  const plates = new Set(library.exercises.filter((e) => e.loadPer === "plates").map((e) => e.id));
  if (!p.exercises.some((e) => !e.loadPer && plates.has(e.id))) return p;
  return { ...p, exercises: p.exercises.map((e) => (!e.loadPer && plates.has(e.id) ? { ...e, loadPer: "plates" } : e)) };
}

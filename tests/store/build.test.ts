import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addExercises, newProgramme, removeExercises } from "../../src/build/model.ts";
import { asProgramme } from "../../src/formats/programme.ts";
import { deleteProgramme, discardDraft, getDraft, listDrafts, putDraft, saveProgramme, SaveError } from "../../src/store/build.ts";
import { JfdiDatabase } from "../../src/store/db.ts";
import { readFileSync } from "node:fs";
import { equipment, library } from "../../src/store/household.ts";
import type { JFDIProgrammeFile } from "../../src/formats/generated/programme.ts";
import { addProfile } from "../../src/store/profiles.ts";
import { assignProgramme, defaultStartingLoads, stopProgramme, syncBundledProgrammes } from "../../src/store/programmes.ts";

let db: JfdiDatabase;
beforeEach(async () => {
  db = new JfdiDatabase(`build-${Math.random()}`);
  await db.programmes.put(structuredClone(BLOCK1));
});
afterEach(async () => { await db.delete(); });

const BLOCK1 = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8")) as JFDIProgrammeFile;
const block1 = () => structuredClone(asProgramme(BLOCK1));

describe("saving a programme", () => {
  it("moves the people running it onto the new version, dropping starting loads for removed exercises", async () => {
    await addProfile(db, "Diane", "#7c3aed");
    await assignProgramme(db, "diane", { programme: "strength-block-1", startDate: "2027-01-01", startingLoads: defaultStartingLoads(BLOCK1), unavailableEquipment: [] });
    const edited = removeExercises(block1(), "session-b", ["goblet-squat"]);
    await putDraft(db, { programme: edited, basedOn: edited.updatedAt });
    const saved = await saveProgramme(db, edited, new Date("2026-11-08T10:00:00Z"));
    expect(saved.updatedAt).toBe("2026-11-08T10:00:00.000Z");
    const diane = await db.profiles.get("diane");
    expect(diane?.programmes.active?.programmeUpdatedAt).toBe(saved.updatedAt);
    expect(diane?.programmes.active?.startingLoads).not.toHaveProperty("goblet-squat");
    expect(await getDraft(db, "strength-block-1")).toBeUndefined();
    // Changed here, so it's never retired
    await syncBundledProgrammes(db);
    expect((await db.programmes.get("strength-block-1"))?.updatedAt).toBe(saved.updatedAt);
  });

  it("refuses a programme with problems, saving nothing", async () => {
    const empty = newProgramme("Empty", []);
    await expect(saveProgramme(db, empty)).rejects.toBeInstanceOf(SaveError);
    expect(await db.programmes.get(empty.id)).toBeUndefined();
  });

  it("saves a new programme", async () => {
    const p = addExercises(newProgramme("Andrew", ["strength-block-1"]), "day-1", ["deadlift"], library, equipment);
    await saveProgramme(db, p);
    expect((await db.programmes.get("andrew"))?.workouts).toHaveLength(1);
  });
});

describe("drafts", () => {
  it("are kept per programme until saved or discarded", async () => {
    const a = newProgramme("A", []);
    const b = newProgramme("B", []);
    await putDraft(db, { programme: a, basedOn: null });
    await putDraft(db, { programme: b, basedOn: null });
    expect((await listDrafts(db)).map((d) => d.programme.id).sort()).toEqual(["a", "b"]);
    await discardDraft(db, "a");
    expect((await listDrafts(db)).map((d) => d.programme.id)).toEqual(["b"]);
  });
});

describe("deleting a programme", () => {
  it("is refused while someone runs it", async () => {
    await addProfile(db, "Diane", "#7c3aed");
    await assignProgramme(db, "diane", { programme: "strength-block-1", startDate: "2027-01-01", startingLoads: {}, unavailableEquipment: [] });
    await expect(deleteProgramme(db, "strength-block-1")).rejects.toThrow("Diane is running it");
  });

  it("removes it and its draft otherwise", async () => {
    await putDraft(db, { programme: block1(), basedOn: block1().updatedAt });
    await deleteProgramme(db, "strength-block-1");
    expect(await db.programmes.count()).toBe(0);
    expect(await listDrafts(db)).toEqual([]);
  });
});

describe("programmes that no longer come with the app", () => {
  it("are removed, with their drafts, when nobody runs them and they were never changed", async () => {
    await putDraft(db, { programme: block1(), basedOn: BLOCK1.updatedAt });
    await syncBundledProgrammes(db);
    expect(await db.programmes.count()).toBe(0);
    expect(await listDrafts(db)).toEqual([]);
  });

  it("stay while someone runs them", async () => {
    await addProfile(db, "Diane", "#7c3aed");
    await assignProgramme(db, "diane", { programme: "strength-block-1", startDate: "2027-01-01", startingLoads: {}, unavailableEquipment: [] });
    await syncBundledProgrammes(db);
    expect(await db.programmes.count()).toBe(1);
  });
});

describe("stopping a programme", () => {
  it("files one that had started under history, and forgets one that hadn't", async () => {
    await addProfile(db, "Andrew", "#2563eb");
    const a = { programme: "strength-block-1", startDate: "2026-11-01", startingLoads: {}, unavailableEquipment: [] };
    await assignProgramme(db, "andrew", a, new Date("2026-11-01T10:00:00"));
    let p = await stopProgramme(db, "andrew", new Date("2026-11-07T10:00:00"));
    expect(p.programmes).toEqual({ history: [{ programme: "strength-block-1", programmeUpdatedAt: BLOCK1.updatedAt, startDate: "2026-11-01", endDate: "2026-11-07", ended: "early" }] });
    await assignProgramme(db, "andrew", { ...a, startDate: "2027-01-01" }, new Date("2026-11-07T10:00:00"));
    p = await stopProgramme(db, "andrew", new Date("2026-11-08T10:00:00"));
    expect(p.programmes.history).toHaveLength(1);
    expect(p.programmes.active).toBeUndefined();
    expect(await stopProgramme(db, "andrew")).toEqual(p);
    await expect(stopProgramme(db, "nobody")).rejects.toThrow('No profile "nobody"');
  });
});

describe("programme names", () => {
  it("won't save a second programme with a name already taken", async () => {
    let p = newProgramme("strength BLOCK 1 ", [BLOCK1.id]);
    p = { ...p, name: BLOCK1.name.toUpperCase() };
    p = addExercises(p, p.workouts[0]!.id, ["deadlift"], library, equipment);
    await expect(saveProgramme(db, p)).rejects.toThrow(`There's already a programme called ${BLOCK1.name}.`);
    expect(await db.programmes.count()).toBe(1);
    // Saving Block 1 itself, under its own name, is fine
    await expect(saveProgramme(db, block1())).resolves.toBeTruthy();
  });
});

describe("problems, in words", () => {
  it("names the days that have no exercises yet", async () => {
    const { programmeProblems } = await import("../../src/store/build.ts");
    const { setMode, addDay } = await import("../../src/build/model.ts");
    let p = setMode(addDay(addDay(newProgramme("P", []), 0), 0), "setDays");
    expect(programmeProblems(p)).toEqual(["Mon, Wed, Fri have no exercises yet. Open each one and choose some."]);
    p = addExercises(p, p.workouts[0]!.id, ["deadlift"], library, equipment);
    p = addExercises(p, p.workouts[1]!.id, ["deadlift"], library, equipment);
    expect(programmeProblems(p)).toEqual(["Fri has no exercises yet. Open it and choose some."]);
  });

  it("says everyday slips plainly, and never only in technical words", async () => {
    const { programmeProblems } = await import("../../src/store/build.ts");
    const { setMode, renameWorkout } = await import("../../src/build/model.ts");
    let p = newProgramme("P", []);
    p = addExercises(p, p.workouts[0]!.id, ["deadlift"], library, equipment);
    expect(programmeProblems(p)).toEqual([]);
    expect(programmeProblems({ ...p, name: " " })).toEqual(["The programme needs a name. Type one in at the top."]);
    expect(programmeProblems(renameWorkout(p, p.workouts[0]!.id, ""))).toEqual(["A workout has no name. Open it and type a name in."]);
    const two = { ...p, workouts: [{ ...p.workouts[0]!, name: "" }, { ...p.workouts[0]!, id: "x", name: "" }] };
    expect(programmeProblems(two)[0]).toBe("2 workouts have no name. Open each one and type a name in.");
    const s = setMode(p, "setDays");
    const days = Object.fromEntries(Object.keys((s.plan as { weeks: Array<{ days: object }> }).weeks[0]!.days).map((k) => [k, { type: "rest" }]));
    expect(programmeProblems({ ...s, plan: { mode: "setDays", weeks: [{ days }, { days }] } } as typeof s))
      .toEqual(["Week 1 has no workouts. Set at least one day to a workout.", "Week 2 has no workouts. Set at least one day to a workout."]);
    expect(programmeProblems({ ...p, plan: { mode: "adhoc", weeks: [{ workouts: [] }] } })).toEqual(["The week has no workouts. Add a workout to it."]);
    const long = programmeProblems({ ...p, name: "x".repeat(300) });
    expect(long[0]).toBe("Something in this programme can't be saved yet. The details, for fixing it:");
  });
});

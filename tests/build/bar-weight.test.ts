import { expect, it } from "vitest";
import { addExercises, newProgramme } from "../../src/build/model.ts";
import { programmeProblems } from "../../src/store/build.ts";
import { equipment, library } from "../../src/store/household.ts";

it("a programme can use a bar weighed at any weight, such as 19.2kg", () => {
  const kit = structuredClone(equipment);
  const bar = kit.items.find((i) => i.kind === "bar" && i.barType === "standard")!;
  bar.kg = 19.2;
  const p = addExercises(newProgramme("P", [], new Date("2026-12-07T10:00:00")), "day-1", ["back-squat"], library, kit);
  expect(p.equipment.find((e) => e.barType === "standard")?.kg).toBe(19.2);
  expect(programmeProblems(p)).toEqual([]);
});

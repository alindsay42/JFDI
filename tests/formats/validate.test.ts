import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validateProgramme } from "../../src/formats/validate.js";

const block1 = () => JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));

it("a landmine, which counts only the plates, can start below the bar; any other barbell lift can't", () => {
  const p = block1();
  p.exercises.push({ id: "landmine-press", name: "Landmine press", family: "vertical-press", measure: "load", implement: "barbell", pattern: "push", bar: "bar-standard", loadPer: "plates" });
  p.workouts[0].items.push({ type: "single", tier: "secondary", slots: [{ exercise: "landmine-press", sets: 3, reps: { min: 8, max: 8 }, progression: "linear-2-5", start: { kg: 0 } }] });
  expect(validateProgramme(p)).toEqual([]);
  delete p.exercises.at(-1).loadPer;
  expect(validateProgramme(p).join()).toContain("start 0kg is lighter than the Standard barbell (20kg)");
});

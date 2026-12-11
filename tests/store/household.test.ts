import { expect, it } from "vitest";
import { withLibraryLoads } from "../../src/store/household.ts";

it("fills in 'only the plates count' for landmines copied into a programme before the library said so", () => {
  const p = { exercises: [{ id: "landmine-press" }, { id: "back-squat" }, { id: "landmine-row", loadPer: "total" }] };
  expect(withLibraryLoads(p).exercises).toEqual([{ id: "landmine-press", loadPer: "plates" }, { id: "back-squat" }, { id: "landmine-row", loadPer: "total" }]);
  // Nothing to fill in: the same programme back
  const q = { exercises: [{ id: "back-squat" }] };
  expect(withLibraryLoads(q)).toBe(q);
});

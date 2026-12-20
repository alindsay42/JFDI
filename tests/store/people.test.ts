import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JfdiDatabase } from "../../src/store/db.ts";
import { addProfile, getPeople, inOrder, setPeopleOrder } from "../../src/store/profiles.ts";

let db: JfdiDatabase;
beforeEach(async () => { db = new JfdiDatabase(`people-${Math.random()}`); await db.open(); });
afterEach(async () => { await db.delete(); });

it("puts people in the order they were arranged, with anyone since at the end", async () => {
  const p = (id: string) => ({ id });
  expect(inOrder([p("a"), p("b"), p("c")], ["c", "a"]).map((x) => x.id)).toEqual(["c", "a", "b"]);
  expect(inOrder([p("a"), p("b")], []).map((x) => x.id)).toEqual(["a", "b"]);

  for (const name of ["Diane", "Andrew", "Brodie"]) await addProfile(db, name, "#2563eb");
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Andrew", "Brodie", "Diane"]);
  await setPeopleOrder(db, ["diane", "andrew"]);
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Diane", "Andrew", "Brodie"]);
  expect((await db.settings.get("lastChangeAt"))?.value).toBeTruthy();
  // Something odd saved as the order is ignored
  await db.settings.put({ key: "peopleOrder", value: "nonsense" });
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Andrew", "Brodie", "Diane"]);
});

it("keeps the order in a backup, and a restore puts it back", async () => {
  const { buildBackup, restoreBackup } = await import("../../src/store/backup.ts");
  for (const name of ["Diane", "Andrew", "Brodie"]) await addProfile(db, name, "#2563eb");
  await setPeopleOrder(db, ["brodie", "diane", "andrew"]);
  const backup = await buildBackup(db, { version: "test" });
  expect(backup.profiles.map((x) => x.id)).toEqual(["brodie", "diane", "andrew"]);
  await setPeopleOrder(db, []);
  await restoreBackup(db, backup);
  expect((await getPeople(db)).map((x) => x.id)).toEqual(["brodie", "diane", "andrew"]);
});

describe("telling two people with the same name apart", () => {
  it("adds their colour only when someone else has the same name, and the id if the colour's the same too", async () => {
    const { personLabel, sameName, colourName } = await import("../../src/store/profiles.ts");
    const a = { id: "alex", name: "Alex", colour: "#7c3aed" };
    const b = { id: "alex-2", name: "alex ", colour: "#2563eb" };
    const c = { id: "sam", name: "Sam", colour: "#7c3aed" };
    expect(sameName("Alex", " alex")).toBe(true);
    expect(personLabel(c, [a, b, c])).toBe("Sam");
    expect(personLabel(a, [a, b, c])).toBe("Alex (Purple)");
    expect(personLabel(b, [a, b, c])).toBe("alex  (Blue)");
    const d = { id: "alex-3", name: "Alex", colour: "#7C3AED" };
    expect(personLabel(d, [a, d])).toBe("Alex (Purple, alex-3)");
    expect(colourName("#123456")).toBe("own colour");
  });
});

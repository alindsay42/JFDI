import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it } from "vitest";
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

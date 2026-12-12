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

  for (const name of ["Robin", "Alex", "Jamie"]) await addProfile(db, name, "#2563eb");
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Alex", "Jamie", "Robin"]);
  await setPeopleOrder(db, ["robin", "alex"]);
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Robin", "Alex", "Jamie"]);
  expect((await db.settings.get("lastChangeAt"))?.value).toBeTruthy();
  // Something odd saved as the order is ignored
  await db.settings.put({ key: "peopleOrder", value: "nonsense" });
  expect((await getPeople(db)).map((x) => x.name)).toEqual(["Alex", "Jamie", "Robin"]);
});

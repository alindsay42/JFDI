import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { afterEach, describe, expect, it } from "vitest";
import { JfdiDatabase } from "../../src/store/db.ts";
import {
  addProfile, getCurrentProfileId, newProfile, PROFILE_COLOURS, profileId, setCurrentProfileId,
} from "../../src/store/profiles.ts";

const schema = (n: string) => JSON.parse(readFileSync(`schema/${n}.schema.json`, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
addFormats(ajv);
ajv.addSchema(schema("programme"));
const validProfile = ajv.compile(schema("profile"));

describe("profile ids", () => {
  it.each([
    ["Robin", [], "robin"],
    ["  Zoë Lindsay ", [], "zoe-lindsay"],
    ["Robin", ["robin"], "robin-2"],
    ["Robin", ["robin", "robin-2"], "robin-3"],
    ["!!!", [], "person"],
  ])("%j with %j taken gives %j", (name, taken, id) => {
    expect(profileId(name, taken)).toBe(id);
  });
});

describe("new profiles", () => {
  it("pass the profile schema", () => {
    const p = newProfile("Robin", "#7C3AED", [], new Date("2026-11-07T10:00:00Z"));
    expect(validProfile(p), JSON.stringify(validProfile.errors)).toBe(true);
    expect(p).toMatchObject({ id: "robin", colour: "#7c3aed", createdAt: "2026-11-07T10:00:00.000Z" });
  });

  it("every offered colour is a valid profile colour", () => {
    for (const c of PROFILE_COLOURS) expect(validProfile(newProfile("X", c.hex, []))).toBe(true);
  });

  it("need a name and a real colour", () => {
    expect(() => newProfile("   ", "#7c3aed", [])).toThrow("A name is needed");
    expect(() => newProfile("Robin", "purple", [])).toThrow("Not a colour");
  });
});

describe("profiles on the device", () => {
  let db: JfdiDatabase;
  afterEach(async () => { await db.delete(); });

  it("are added with unique ids and remembered as the current person", async () => {
    db = new JfdiDatabase(`test-${Math.random()}`);
    const a = await addProfile(db, "Robin", "#7c3aed");
    const b = await addProfile(db, "Robin", "#2563eb");
    expect([a.id, b.id]).toEqual(["robin", "robin-2"]);
    expect(await getCurrentProfileId(db)).toBeNull();
    await setCurrentProfileId(db, "robin-2");
    expect(await getCurrentProfileId(db)).toBe("robin-2");
  });
});

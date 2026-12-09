// Writes four small backup files for trying Restore by hand, in test-copy/restore-tests/. Each record says
// which file it came from, and the files overlap on purpose, so it's easy to see what a restore keeps, adds
// or removes. The steps and what to expect are in that folder's README; tests/e2e/data.spec.ts checks them.
//
//   node scripts/make-restore-tests.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBackup } from "../src/formats/validate.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "test-copy", "restore-tests");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const equipment = json("data/equipment.json");
const library = json("data/library.json");
const gyms = json("test-copy/demo.json").gyms;

const person = (id, name, colour) => ({
  format: "jfdi-profile", formatVersion: 1, id, name, colour,
  createdAt: "2026-11-30T09:00:00.000Z", updatedAt: "2026-11-30T09:00:00.000Z",
  programmes: { history: [] },
});

/** One bench press exercise, so each session's weight is easy to spot */
const session = (id, date, kg, notes) => ({
  id, date, startedAt: `${date}T18:00:00.000Z`, finishedAt: `${date}T18:40:00.000Z`, status: "done",
  session: { id: "test", name: "Test session" },
  readiness: "green",
  exercises: [{ exercise: "bench-press", name: "Bench press", sets: [1, 2, 3].map(() => ({ done: true, kg, reps: 5 })) }],
  notes,
});
const day = (date, readiness, notes) => ({ date, readiness, notes });
const weighIn = (date, kg) => ({ date, kg });
const log = (profile, sessions, days, bodyweight) => ({ format: "jfdi-log", formatVersion: 2, profile, sessions, days, bodyweight });

const backup = (exportedAt, profiles, logs) => ({
  format: "jfdi-backup", formatVersion: 2, exportedAt, app: { version: "restore-test" }, profiles, programmes: [], gyms, logs,
});

const andrew = person("andrew", "Andrew", "#2563eb");
const diane = person("diane", "Diane", "#7c3aed");

const files = {
  "1-andrew-start.json": backup("2026-12-04T09:00:00.000Z", [andrew], [log("andrew",
    [session("s1", "2026-12-01", 40, "S1, from file 1"), session("s2", "2026-12-03", 40, "S2, from file 1")],
    [day("2026-12-01", "green", "Green, from file 1")],
    [weighIn("2026-12-01", 90)],
  )]),
  "2-andrew-more.json": backup("2026-12-06T09:00:00.000Z", [{ ...andrew, colour: "#dc2626" }], [log("andrew",
    [session("s2", "2026-12-03", 45, "S2, file 2's different version"), session("s3", "2026-12-05", 42.5, "S3, from file 2")],
    [day("2026-12-01", "red", "Red, file 2's different version"), day("2026-12-05", "amber", "Amber, from file 2")],
    [weighIn("2026-12-01", 85), weighIn("2026-12-05", 89)],
  )]),
  "3-diane.json": backup("2026-12-06T10:00:00.000Z", [diane], [log("diane",
    [session("d1", "2026-12-02", 20, "D1, Diane's, from file 3")],
    [day("2026-12-02", "green", "Green, Diane's, from file 3")],
    [weighIn("2026-12-02", 60)],
  )]),
  "4-andrew-old.json": backup("2026-12-02T09:00:00.000Z", [andrew], [log("andrew",
    [session("s1", "2026-12-01", 40, "S1, from file 4")],
    [],
    [weighIn("2026-12-01", 90)],
  )]),
};

mkdirSync(out, { recursive: true });
let bad = 0;
for (const [name, b] of Object.entries(files)) {
  const problems = validateBackup(b, { equipment, library });
  if (problems.length) { bad++; console.log(`✗ ${name}`, problems); continue; }
  writeFileSync(join(out, name), JSON.stringify(b, null, 1) + "\n");
  console.log(`✓ ${name}`);
}
process.exit(bad ? 1 : 0);

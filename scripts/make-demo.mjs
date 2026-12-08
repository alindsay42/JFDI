// Makes the test copy's demo: a year of training for "Sam (demo)", so every dashboard chart and period has
// something to show. Run: node scripts/make-demo.mjs [last date, default 2026-12-07]
// It starts from scripts/demo-base.json (the programme, Sam's profile and one of each workout) and writes
// test-copy/demo.json. The same last date always makes the same file.
import { readFileSync, writeFileSync } from "node:fs";

const FILE = new URL("../test-copy/demo.json", import.meta.url);
const base = JSON.parse(readFileSync(new URL("./demo-base.json", import.meta.url), "utf8"));
const LAST = process.argv[2] ?? "2026-12-07";

// A steady pseudo-random sequence, so the demo comes out the same each time
let seed = 20261207;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

const day = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 Sunday
const START = (() => { let d = day(LAST, -364); while (weekday(d) !== 1) d = day(d, 1); return d; })(); // a Monday a year back
const weekOf = (iso) => Math.floor((Date.parse(iso) - Date.parse(START)) / (7 * 864e5)) + 1;

// ----- The programme: three phases, five blocks of ten weeks or so, a deload ending each -----
const programme = structuredClone(base.programmes[0]);
const templateBlock = programme.phases[0].blocks[0];
const gates = programme.phases[0].gates;
const block = (id, name) => ({ ...structuredClone(templateBlock), id, name });
programme.phases = [
  { id: "foundation", name: "Foundation", focus: "Back to previous bests with fives", gates, blocks: [block("block-1", "Block 1"), block("block-2", "Block 2")] },
  { id: "build", name: "Build", focus: "More volume: sets of eight", blocks: [block("block-3", "Block 3"), block("block-4", "Block 4")] },
  { id: "strength", name: "Strength", focus: "Heavier triples", blocks: [block("block-5", "Block 5")] },
];
programme.updatedAt = `${START}T09:00:00Z`;
programme.createdAt = `${day(START, -2)}T09:00:00Z`;
// Weeks of the year, by block: [phase, block, first week, last week]; the last week of each is a deload
const BLOCKS = [["foundation", "block-1", 1, 10], ["foundation", "block-2", 11, 20], ["build", "block-3", 21, 30], ["build", "block-4", 31, 40], ["strength", "block-5", 41, 53]];
const blockOf = (week) => BLOCKS.find(([, , a, b]) => week >= a && week <= b) ?? BLOCKS.at(-1);
const BREAK = [weekOf(day(START, 7 * 33)), weekOf(day(START, 7 * 34))]; // two weeks away in late summer

// ----- How each exercise moves over the year -----
// start kg, kg gained over the year, rounding; main lifts change reps with the phase
const LOADS = {
  "back-squat": [40, 32.5, 2.5], "bench-press": [30, 17.5, 2.5], "barbell-row": [25, 20, 2.5], "romanian-deadlift": [40, 30, 2.5],
  "db-lateral-raise": [5, 2, 1], "deadlift": [65, 45, 2.5], "overhead-press-ez": [18, 9, 1], "goblet-squat": [14, 8, 2],
  "db-curl": [8, 4, 1], "cable-pushdown": [15, 10, 2.5], "farmers-carry": [14, 10, 2],
};
const MAIN = new Set(["back-squat", "bench-press", "deadlift", "overhead-press-ez"]);
const REPS = { foundation: [5, 1], build: [8, 0.92], strength: [3, 1.08] }; // reps, and how much heavier or lighter
const round = (kg, step) => Math.round(kg / step) * step;

const sessionTemplates = {};
for (const s of base.logs[0].sessions) sessionTemplates[s.session.id] ??= s;

const NOTES = [
  "Felt strong today.", "Grip went on the last set.", "Short on sleep, kept it honest.", "Bar speed good on the top set.",
  "Busy gym, had to wait for the rack.", "Lower back a bit tight, stopped short.", "New belt, felt solid.", "Quick one before work.",
];
const ENDED = ["Out of time", "Back felt tight", "Felt off, called it", "Gym closing"];

const sessions = [];
const days = new Map(); // date -> day record
const dayRec = (date) => days.get(date) ?? (days.set(date, { date }), days.get(date));
let next = "session-a";

for (let d = START; d <= LAST; d = day(d, 1)) {
  const week = weekOf(d);
  const wd = weekday(d);
  const away = week >= BREAK[0] && week <= BREAK[1];
  // Walks, most weeks: Tuesday, Thursday and some Saturdays
  if (!away && (wd === 2 || wd === 4 || (wd === 6 && rand() < 0.5)) && rand() < 0.8) {
    dayRec(d).activities = [{ exercise: "walk", minutes: pick([30, 40, 45, 50, 60]) }];
  }
  // Training Monday, Wednesday, Friday
  if (away || ![1, 3, 5].includes(wd)) continue;
  if (rand() < 0.07) continue; // missed
  const r = rand();
  const readiness = r < 0.06 ? "red" : r < 0.27 ? "amber" : "green";
  if (readiness === "red") { dayRec(d).readiness = "red"; continue; }

  const [phase, blockId, , lastWeek] = blockOf(week);
  const deload = week === lastWeek;
  const progress = Math.min(1, (week - 1) / 52) + (week > BREAK[1] ? -0.03 : 0);
  const [mainReps, mainLoad] = REPS[phase];
  const t = sessionTemplates[next];
  const endedEarly = rand() < 0.05 ? pick(ENDED) : null;
  const swap = next === "session-a" && rand() < 0.08;

  const exercises = t.exercises.map((e, ei) => {
    const L = LOADS[e.exercise];
    const main = MAIN.has(e.exercise);
    let kg = L ? round((L[0] + L[1] * progress) * (main ? mainLoad : 1) * (deload ? 0.6 : 1) * (readiness === "amber" ? 0.95 : 1), L[2]) : undefined;
    const count = deload ? Math.max(2, Math.round(e.sets.length * 0.6)) : e.sets.length;
    const sets = Array.from({ length: count }, (_, i) => {
      const x = { done: true };
      if (kg !== undefined) x.kg = kg;
      if (e.sets[0].reps !== undefined) x.reps = main ? mainReps : e.sets[0].reps + (rand() < 0.3 ? 1 : 0);
      if (e.sets[0].seconds !== undefined) x.seconds = e.sets[0].seconds + 5 * Math.floor(progress * 4);
      if (e.sets[0].metres !== undefined) x.metres = e.sets[0].metres;
      if (i === count - 1 && main && !deload) x.rpe = readiness === "amber" ? 9 : pick([7, 8, 8, 9]);
      return x;
    });
    // Ended early: the second half of the workout not done
    if (endedEarly && ei >= Math.ceil(t.exercises.length / 2)) for (const s of sets) s.done = false;
    const out = { ...structuredClone(e), sets };
    if (swap && e.exercise === "barbell-row") Object.assign(out, { exercise: "pendlay-row", name: "Pendlay row", swappedFrom: "barbell-row" });
    return out;
  });

  const minutes = Math.round((t.prescribed.estimatedMinutes ?? 60) * (deload ? 0.7 : 1) * (endedEarly ? 0.6 : 1) + (rand() * 14 - 7));
  const start = `${d}T${pick(["06:30", "12:15", "17:30", "18:00", "18:45"])}:00.000Z`;
  const after48 = readiness === "amber" ? pick(["same", "settling", "settling", "worse"]) : pick(["same", "same", "same", "same", "settling"]);
  sessions.push({
    ...structuredClone(t),
    id: `${d}-${next}`,
    date: d,
    startedAt: start,
    finishedAt: new Date(Date.parse(start) + minutes * 60000).toISOString(),
    status: "done",
    programme: { id: programme.id, updatedAt: programme.updatedAt, phase, block: blockId, week },
    readiness,
    deload,
    exercises,
    endedEarly,
    check48h: rand() < 0.85 ? { status: after48, at: `${day(d, 2)}T08:00:00.000Z` } : null,
    ...(rand() < 0.12 ? { notes: pick(NOTES) } : {}),
  });
  next = next === "session-a" ? "session-b" : "session-a";
}

// Days with a check but no session (some days were checked in on the tablet without training)
for (const s of sessions) if (rand() < 0.1) dayRec(day(s.date, 1)).readiness ??= pick(["green", "green", "amber"]);

// What Sam wrote on the off days: every Red day, and every other Amber day (picked in turn, so the rest of the
// demo comes out the same)
const RED_NOTES = ["Back flared up lifting the shopping. Rest day.", "Woke with a stiff neck, skipped it.", "Full of cold.", "Knee sore after the long walk yesterday.", "Two hours' sleep with the baby. No chance.", "Lower back locked up at work."];
const AMBER_NOTES = ["Slept badly.", "Long day at work, legs heavy.", "Bit of a headache, took it easy.", "Hips tight from sitting all day.", "Stressful week."];
let red = 0, amber = 0;
for (const d of [...days.values()].sort((a, b) => a.date.localeCompare(b.date))) if (d.readiness === "red") d.notes = RED_NOTES[red++ % RED_NOTES.length];
for (const s of sessions) if (s.readiness === "amber" && amber++ % 2 === 0) dayRec(s.date).notes = AMBER_NOTES[(amber >> 1) % AMBER_NOTES.length];

// Weigh-ins, Saturday mornings: from 76.5 kg towards 81 over the year, with the odd wobble
const bodyweight = [];
for (let d = day(START, 5), i = 0; d <= LAST; d = day(d, 7), i++) {
  if (rand() < 0.12) continue;
  bodyweight.push({ date: d, kg: Math.round((76.5 + 4.5 * (i / 52) + (rand() * 1.2 - 0.6)) * 10) / 10, fasted: true });
}

const profile = structuredClone(base.profiles[0]);
profile.programmes.active = { ...profile.programmes.active, programmeUpdatedAt: programme.updatedAt, startDate: START };
profile.bodyweight = { start: bodyweight[0].date, goals: [{ kg: 81.5, by: day(LAST, 40), label: "End of block" }, { kg: 83, by: day(LAST, 140), label: "Spring" }] };
profile.createdAt = `${day(START, -2)}T09:00:00.000Z`;
profile.updatedAt = `${LAST}T09:00:00.000Z`;

const out = {
  ...base,
  exportedAt: `${LAST}T20:00:00.000Z`,
  profiles: [profile],
  programmes: [programme],
  logs: [{ ...base.logs[0], sessions, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).filter((x) => x.readiness || x.activities || x.notes), bodyweight }],
};
writeFileSync(FILE, `${JSON.stringify(out, null, 2)}\n`);
console.log(`${sessions.length} sessions, ${out.logs[0].days.length} days, ${bodyweight.length} weigh-ins, ${START} to ${LAST}`);

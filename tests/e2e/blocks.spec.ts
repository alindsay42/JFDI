import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Blocks, deloads and the daily check, from the chunk 6 test thread. Two made-up people on Block 1's Session A
// and B (ad hoc, at least 2 rest days), with the demo's daily check. Settings are changed on the plan, as a
// person would, and the clock is moved on to run whole blocks.

function programme() {
  const p = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  const demo = JSON.parse(readFileSync("test-copy/demo.json", "utf8"));
  p.updatedAt = "2026-12-01T09:00:00Z";
  p.readiness = { ...demo.programmes[0].readiness, check48h: false };
  const d = { everyWeeks: 4, onDemand: true, restartWeek: 2, setsPercent: 60, loadPercent: 60 };
  p.phases = [{ id: "phase", name: "Phase", blocks: [{ id: "b1", name: "Block 1", weeks: null, deload: d }, { id: "b2", name: "Block 2", weeks: null, deload: d }] }];
  return p;
}

function person(id: string, name: string, colour: string, p: { id: string; updatedAt: string }) {
  return { format: "jfdi-profile", formatVersion: 1, id, name, colour, createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-01T09:00:00.000Z",
    programmes: { active: { programme: p.id, programmeUpdatedAt: p.updatedAt, startDate: "2027-01-04", startingLoads: {} }, history: [] } };
}

async function setUp(page: Page) {
  await page.clock.install({ time: new Date("2027-01-04T09:00:00") });
  const p = programme();
  const backup = { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-12-01T09:00:00Z", app: { version: "test" },
    profiles: [person("sam", "Sam", "#0d9488", p), person("alex", "Alex", "#7c3aed", p)], programmes: [p], logs: [] };
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await pick(page, "Sam");
}

async function pick(page: Page, name: string) {
  await page.goto("./#/today");
  const change = page.getByRole("button", { name: /Change person/ });
  if (await change.count()) await change.click();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

async function onDay(page: Page, date: string) {
  await page.clock.setSystemTime(new Date(`${date}T09:00:00`));
  await page.goto("./#/today");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

// Changes the programme's plan, then saves it
async function inPlan(page: Page, change: () => Promise<unknown>) {
  await page.goto("./#/programme/strength-block-1");
  await expect(page.getByRole("heading", { name: "Training blocks" })).toBeVisible();
  await change();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Unsaved changes.")).toHaveCount(0);
}

async function train(page: Page, check: "Green" | "Amber" = "Green") {
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
  const level = page.getByRole("radio", { name: new RegExp(check) });
  if (await level.count()) await level.check();
  await page.getByRole("button", { name: "Start workout" }).click();
  const sets = page.locator("button[aria-label$=' done']");
  await expect(sets.first()).toBeVisible();
  const n = await sets.count();
  for (let i = 0; i < n; i++) await sets.nth(i).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
}

const block = (page: Page, text: string) => expect(page.getByText(text, { exact: false }).first()).toBeVisible();
const target = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });

test("a week away doesn't use up a block week, the last week is a deload, and the next block restarts at the chosen week", async ({ page }) => {
  test.setTimeout(240_000);
  await setUp(page);
  await inPlan(page, async () => {
    await page.getByLabel("Deload weight, percent of normal").selectOption("50");
    await page.getByLabel("Deload sets, percent of normal").selectOption("40");
    await page.getByLabel("Week of the last block to start from").selectOption("3");
  });
  await onDay(page, "2027-01-04");
  await block(page, "Block 1 · Week 1 of 4");
  // Weeks 1 and 2 trained, then two weeks away
  for (const day of ["01-04", "01-07", "01-11", "01-14"]) {
    await onDay(page, `2027-${day}`);
    await train(page);
  }
  await onDay(page, "2027-02-01");
  await block(page, "Block 1 · Week 3 of 4");
  await expect(target(page, "Back squat")).toContainText("35kg · 5 × 5");
  await train(page);
  await onDay(page, "2027-02-04");
  await train(page);
  // Week 4 is the deload by itself: 50% of 37.5kg is under the bar, so the empty bar; 40% of the sets rounds up, so 2 of 5 and 2 of 3
  await onDay(page, "2027-02-08");
  await block(page, "Block 1 · Deload week");
  await expect(target(page, "Back squat")).toContainText("20kg · 2 × 5");
  await train(page);
  await onDay(page, "2027-02-11");
  await expect(target(page, "Deadlift")).toContainText("30kg · 2 × 5");
  await train(page);
  // Block 2 starts from week 3's numbers
  await onDay(page, "2027-02-15");
  await block(page, "Block 2 · Week 1 of 4");
  await expect(page.getByText("New block: starting from week 3's numbers of the last block.")).toBeVisible();
  await expect(target(page, "Back squat")).toContainText("35kg · 5 × 5");
  // Alex hasn't trained, so Alex is still in week 1 of the first block
  await pick(page, "Alex");
  await block(page, "Block 1 · Week 1 of 4");
});

test("after a deload, Carry on starts the next block from where it was before the deload", async ({ page }) => {
  test.setTimeout(240_000);
  await setUp(page);
  await inPlan(page, async () => {
    await page.getByLabel("Weeks in a block").fill("3");
    await page.getByLabel(/Carry on from where I was/).check();
  });
  for (const day of ["01-04", "01-07", "01-11", "01-14", "01-18", "01-21"]) {
    await onDay(page, `2027-${day}`);
    await train(page);
  }
  await onDay(page, "2027-01-25");
  await block(page, "Block 2 · Week 1 of 3");
  await expect(page.getByText(/New block: starting from week/)).toHaveCount(0);
  // 32.5kg in week 2, so 35kg next, as if the deload hadn't happened
  await expect(target(page, "Back squat")).toContainText("35kg · 5 × 5");
});

test("a deload from Today says what comes after it, by the programme's one rule, and that's what happens", async ({ page }) => {
  test.setTimeout(240_000);
  await setUp(page);
  for (const day of ["01-04", "01-07", "01-11", "01-14"]) {
    await onDay(page, `2027-${day}`);
    await train(page);
  }
  // Week 3: plateaued, so a deload from Today, until the Sunday
  await onDay(page, "2027-01-18");
  await block(page, "Block 1 · Week 3 of 4");
  await page.getByRole("button", { name: "Make this a deload week" }).click();
  const note = page.locator(".deload-note");
  await expect(note).toContainText("Deload week until 24 Jan. Afterwards, each lift restarts from what you did in week 2 of this block.");
  // Carry on in the plan, and the note follows it
  await inPlan(page, () => page.getByLabel(/Carry on from where I was/).check());
  await page.goto("./#/today");
  await expect(note).toContainText("Deload week until 24 Jan. Afterwards, weights pick up from before it.");
  // A restart week the block hasn't reached carries on, and says so
  await inPlan(page, async () => {
    await page.getByLabel("Start the next block from an earlier week's numbers").check();
    await page.getByLabel("Week of the last block to start from").selectOption("3");
  });
  await page.goto("./#/today");
  await expect(note).toContainText("Afterwards, weights pick up from before it.");
  await inPlan(page, () => page.getByLabel("Week of the last block to start from").selectOption("2"));
  await page.goto("./#/today");
  await expect(note).toContainText("each lift restarts from what you did in week 2 of this block.");
  await train(page);
  await onDay(page, "2027-01-21");
  await train(page);
  // As the note said: a new block from week 2's numbers
  await onDay(page, "2027-01-25");
  await block(page, "Block 2 · Week 1 of 4");
  await expect(target(page, "Back squat")).toContainText("32.5kg · 5 × 5");
});

test("each Amber choice changes the workout on its own, and the marks decide what it acts on", async ({ page }) => {
  await setUp(page);
  const choices = {
    halve: () => page.getByLabel("Halve every exercise's sets"),
    main: () => page.getByLabel("Main exercises down to fewer sets"),
    drop: () => page.getByLabel("Drop the extras"),
    rir: () => page.getByLabel("Leave more reps in the tank"),
  };
  async function amberWith(on: (keyof typeof choices)[], more?: () => Promise<unknown>) {
    await inPlan(page, async () => {
      for (const [name, box] of Object.entries(choices)) await box().setChecked(on.includes(name as keyof typeof choices));
      if (more) await more();
    });
    await onDay(page, "2027-01-04");
    await page.getByRole("radio", { name: /Amber/ }).check();
  }
  const giant = page.getByText(/Giant set × \d/i);

  await amberWith(["halve"]);
  await expect(target(page, "Back squat")).toContainText("3 × 5");
  await expect(target(page, "Romanian deadlift")).toContainText("2 × 6-8");
  await expect(giant).toContainText(/× 2/);

  await amberWith(["main"], () => page.getByLabel("Sets for main exercises on Amber").selectOption("2"));
  await expect(target(page, "Back squat")).toContainText("2 × 5");
  await expect(target(page, "Romanian deadlift")).toContainText("3 × 6-8");

  await amberWith(["drop"]);
  await expect(target(page, "Back squat")).toContainText("5 × 5");
  await expect(target(page, "Plank")).toHaveCount(0);

  await amberWith(["rir"], () => page.getByLabel("Reps to leave in the tank on Amber").selectOption("3"));
  await expect(page.getByText("Leave 3 more reps in reserve today.")).toBeVisible();
  await expect(target(page, "Plank")).toBeVisible();

  // Back squat marked Extra and the Romanian deadlift Main: Amber drops the squat and cuts the deadlift
  await page.goto("./#/programme/strength-block-1");
  await page.getByText("Session A").first().click();
  await page.getByLabel("Back squat priority").selectOption({ label: "Extra" });
  await page.getByLabel("Romanian deadlift priority").selectOption({ label: "Main" });
  await page.getByRole("link", { name: "Done" }).first().click();
  await amberWith(["main", "drop"], () => page.getByLabel("Sets for main exercises on Amber").selectOption("2"));
  await expect(target(page, "Back squat")).toHaveCount(0);
  await expect(target(page, "Romanian deadlift")).toContainText("2 × 6-8");
  await expect(target(page, "Bench press")).toBeVisible();
  // Back to Green, the whole workout is back
  await page.getByRole("radio", { name: /Green/ }).check();
  await expect(target(page, "Back squat")).toContainText("30kg · 5 × 5");
});

test("Repeat the weights after Amber, new wording, Red, the 48-hour check, and turning the daily check off", async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page);
  await inPlan(page, async () => {
    await page.getByRole("radio", { name: "Repeat the weights" }).check();
    await page.getByLabel("What Green means").fill("Good to go");
    await page.getByLabel(/48-hour check/).check();
  });
  await onDay(page, "2027-01-04");
  await expect(page.locator("fieldset.readiness")).toContainText("Good to go");
  await train(page, "Amber");
  // The day after: asked, answered, and kept
  await onDay(page, "2027-01-05");
  await expect(page.getByRole("heading", { name: "How have you felt since Monday's Session A?" })).toBeVisible();
  await page.getByRole("button", { name: "A bit worn but settling" }).click();
  await expect(page.getByText("Monday's Session A: A bit worn but settling.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Monday's Session A: A bit worn but settling.")).toBeVisible();
  // Red on Thursday: no lifting, and Session B is still next
  await onDay(page, "2027-01-07");
  await page.getByRole("radio", { name: /Red/ }).check();
  await expect(page.getByText("No lifting today")).toBeVisible();
  await onDay(page, "2027-01-08");
  await expect(target(page, "Deadlift")).toContainText("55kg · 3 × 5");
  await train(page);
  // Amber with Repeat the weights: the squat stays at 30kg
  await onDay(page, "2027-01-11");
  await expect(target(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(target(page, "Back squat").locator(".tag")).toHaveText("held");
  // Daily check off: nothing to pick, and the earlier picks are still counted
  await inPlan(page, async () => { await page.getByRole("radio", { name: "Off" }).check(); });
  await onDay(page, "2027-01-11");
  await expect(page.getByRole("radio", { name: /Green/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start workout" })).toBeEnabled();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByText("Green 1 · Amber 1 · Red 1")).toBeVisible();
  await expect(page.getByText("Fine 0 · A bit worn but settling 1 · Clearly worse 0")).toBeVisible();
});

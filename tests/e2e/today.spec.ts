import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Today, from the chunk 3 test thread: the check-in pick, skipping, deloads from Today, stepping a new block on,
// and set days with a planned walk. Two made-up people on Block 1's Session A and B, with the demo's daily check.

type Options = { plan?: unknown; deload?: Record<string, unknown> };

function programme({ plan, deload }: Options) {
  const p = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  const demo = JSON.parse(readFileSync("test-copy/demo.json", "utf8"));
  p.updatedAt = "2026-12-01T09:00:00Z";
  p.readiness = { ...demo.programmes[0].readiness, check48h: false };
  if (plan) p.plan = plan;
  const d = deload ?? { everyWeeks: 4, onDemand: true, restartWeek: 2, setsPercent: 60, loadPercent: 60 };
  p.phases = [{ id: "phase", name: "Phase", blocks: [{ id: "b1", name: "Block 1", weeks: null, deload: d }, { id: "b2", name: "Block 2", weeks: null, deload: d }] }];
  return p;
}

function person(id: string, name: string, colour: string, p: { id: string; updatedAt: string }) {
  return { format: "jfdi-profile", formatVersion: 1, id, name, colour, createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-01T09:00:00.000Z",
    programmes: { active: { programme: p.id, programmeUpdatedAt: p.updatedAt, startDate: "2027-01-04", startingLoads: {} }, history: [] } };
}

async function setUp(page: Page, options: Options = {}) {
  await page.clock.install({ time: new Date("2027-01-04T09:00:00") });
  const p = programme(options);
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
}

async function train(page: Page) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  const sets = page.locator("button[aria-label$=' done']");
  await expect(sets.first()).toBeVisible();
  const n = await sets.count();
  for (let i = 0; i < n; i++) await sets.nth(i).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
}

const workout = (page: Page, name: string) => expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
const target = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });

test("the check-in pick stays after reloading, and belongs to one person", async ({ page }) => {
  await setUp(page);
  const start = page.getByRole("button", { name: "Start workout" });
  await expect(start).toBeDisabled();
  await page.getByRole("radio", { name: /Amber/ }).check();
  await expect(start).toBeEnabled();
  await expect(page.getByText("Leave 2 more reps in reserve today.")).toBeVisible();
  // Saved straight away: there after going to Progress and back, and after the app is reloaded
  await page.getByRole("link", { name: "Progress" }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("radio", { name: /Amber/ })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: /Amber/ })).toBeChecked();
  await pick(page, "Alex");
  await expect(page.getByRole("radio", { name: /Amber/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeDisabled();
  await pick(page, "Sam");
  await expect(page.getByRole("radio", { name: /Amber/ })).toBeChecked();
});

test("Skip to next workout goes round, and Red moves the workout to next time", async ({ page }) => {
  await setUp(page);
  await workout(page, "Session A");
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await workout(page, "Session B");
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await workout(page, "Session A");
  await page.getByRole("radio", { name: /Red/ }).check();
  await expect(page.getByText("No lifting today")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start workout" })).toHaveCount(0);
  await onDay(page, "2027-01-05");
  await workout(page, "Session A");
});

test("a deload week from Today is lighter for 7 days, and End deload stops it", async ({ page }) => {
  await setUp(page);
  await expect(target(page, "Back squat")).toContainText("30kg · 5 × 5");
  await page.getByRole("button", { name: "Make this a deload week" }).click();
  await expect(page.getByText("Block 1 · Deload week")).toBeVisible();
  await expect(target(page, "Back squat")).toContainText("20kg · 3 × 5");
  await expect(page.getByText(/Deload week until Sun 10 Jan/)).toBeVisible();
  await onDay(page, "2027-01-11");
  await expect(target(page, "Back squat")).toContainText("30kg · 5 × 5");
  await page.getByRole("button", { name: "Make this a deload week" }).click();
  await expect(target(page, "Back squat")).toContainText("20kg · 3 × 5");
  await page.getByRole("button", { name: "End deload" }).click();
  await expect(target(page, "Back squat")).toContainText("30kg · 5 × 5");
  await expect(page.getByRole("button", { name: "Make this a deload week" })).toBeVisible();
});

test("a new block can start from a later week's numbers, a week at a time, up to the week before the deload", async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page, { deload: { everyWeeks: 4, restartWeek: 2, setsPercent: 60, loadPercent: 60 } });
  for (const day of ["01-04", "01-07", "01-11", "01-14", "01-18", "01-21", "01-25", "01-28"]) {
    await onDay(page, `2027-${day}`);
    await train(page);
  }
  await onDay(page, "2027-02-01");
  await expect(page.getByText("Block 2 · Week 1 of 4")).toBeVisible();
  await expect(page.getByText("New block: starting from week 2's numbers of the last block.")).toBeVisible();
  await expect(target(page, "Back squat")).toContainText("32.5kg");
  await expect(target(page, "Back squat").locator(".tag")).toHaveText("new block");
  await page.getByRole("button", { name: "Use week 3's numbers" }).click();
  await expect(page.getByText("New block: starting from week 3's numbers of the last block.")).toBeVisible();
  await expect(target(page, "Back squat")).toContainText("35kg");
  // Week 4 was the deload, so week 3 is as far as it goes
  await expect(page.getByRole("button", { name: /Use week \d+'s numbers/ })).toHaveCount(0);
  await page.reload();
  await expect(target(page, "Back squat")).toContainText("35kg");
});

test("set days: a planned walk day shows the walk to log, and a missed workout stays missed", async ({ page }) => {
  const rest = { type: "rest" };
  await setUp(page, { plan: { mode: "setDays", weeks: [{ days: {
    mon: { type: "workout", workout: "session-a" }, tue: rest, wed: { type: "conditioning", activity: "Walk", minutes: { min: 30, max: 45 } },
    thu: { type: "workout", workout: "session-b" }, fri: rest, sat: { type: "free", notes: "Classes" }, sun: rest } }] } });
  await workout(page, "Session A");
  // Monday missed: Tuesday is a rest day, not Session A
  await onDay(page, "2027-01-05");
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start workout" })).toHaveCount(0);
  await onDay(page, "2027-01-06");
  await expect(page.getByText("30 to 45 minutes.")).toBeVisible();
  await page.getByLabel("Walk minutes").fill("40");
  await page.getByRole("button", { name: "Log walk" }).click();
  await expect(page.getByText("Walk, 40 minutes")).toBeVisible();
  await onDay(page, "2027-01-07");
  await workout(page, "Session B");
  // Do a different workout today
  await page.getByRole("combobox").selectOption({ label: "Session A (Mon)" });
  await workout(page, "Session A");
});

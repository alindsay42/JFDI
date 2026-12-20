import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// The everyday bugs (group 2), from their test thread: a heavy top set's lighter sets, stretches that stay
// the same, rest days counted from the day after training, the rest timer through a reopen, a hotel gym with
// a bar but no plates, Match your kit saving every match, RPE in Edit, and the dashboard calendar following When.
// One person runs Block 1's Session A and B (ad hoc, at least 2 rest days), from 1 January 2027, a Friday.

const kit = (name: string, items: unknown[]) => ({ format: "jfdi-equipment", formatVersion: 1, name, updatedAt: "2026-12-02T12:00:00Z", items });

async function restore(page: Page, backup: unknown) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
}

async function onBlock1(page: Page, { tweak, gyms }: { tweak?: (p: Record<string, any>) => void; gyms?: unknown[] } = {}) {
  await page.clock.install({ time: new Date("2027-01-01T10:00:00") });
  const p = JSON.parse(readFileSync("examples/programmes/strength-block-1.json", "utf8"));
  p.updatedAt = "2026-11-07T17:00:00Z";
  tweak?.(p);
  await restore(page, { format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-11-07T17:00:00Z", app: { version: "test" }, profiles: [], programmes: [p], logs: [], ...(gyms ? { gyms } : {}) });
  await page.getByLabel("Name").fill("Sam");
  await page.getByRole("radio", { name: "Purple" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
  await page.goto("./#/programme/strength-block-1");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: "Sam is on this programme" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
}

async function start(page: Page) {
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
}

async function finish(page: Page) {
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();
}

async function nextA(page: Page) {
  await page.clock.setSystemTime(new Date("2027-01-04T10:00:00"));
  await page.reload();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await expect(page.getByRole("heading", { name: "Session A" })).toBeVisible();
}

const today = (page: Page, name: string) => page.locator(".preview-row", { hasText: name });
const topSet = (p: Record<string, any>) => {
  p.progressions.push({ id: "top", type: "topSetBackoff", incrementKg: 2.5, topRpe: 8, backoffPercent: 85 });
  p.workouts[0].items[0].slots[0].progression = "top";
};

test("a heavy top set's lighter sets are at 85% of it, follow it up, and hold with it after a hard top set", async ({ page }) => {
  await onBlock1(page, { tweak: topSet });
  // 85% of 30kg is 25.5kg, to the nearest the gym can make
  await expect(today(page, "Back squat")).toContainText("30kg · 1 × 5, then 25kg · 4 × 5");
  await start(page);
  const squat = page.getByRole("region", { name: "Back squat" });
  await expect(squat.getByLabel("Set 1 weight")).toHaveValue("30");
  for (const n of [2, 3, 4, 5]) await expect(squat.getByLabel(`Set ${n} weight`)).toHaveValue("25");
  await squat.getByLabel("Set 1 RPE").selectOption("8");
  for (const n of [1, 2, 3, 4, 5]) await squat.getByRole("button", { name: `Set ${n} done` }).click();
  await finish(page);
  await nextA(page);
  await expect(today(page, "Back squat")).toContainText("32.5kg · 1 × 5, then 27.5kg · 4 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toHaveText("up");
  // A top set at RPE 9 holds both
  await start(page);
  await squat.getByLabel("Set 1 RPE").selectOption("9");
  for (const n of [1, 2, 3, 4, 5]) await squat.getByRole("button", { name: `Set ${n} done` }).click();
  await finish(page);
  await page.clock.setSystemTime(new Date("2027-01-08T10:00:00"));
  await page.reload();
  await page.getByRole("button", { name: "Skip to next workout" }).click();
  await expect(today(page, "Back squat")).toContainText("32.5kg · 1 × 5, then 27.5kg · 4 × 5");
  await expect(today(page, "Back squat").locator(".tag")).toContainText("held");
});

test("a plank set to Stays the same in the builder keeps its target, and rises again once switched back", async ({ page }) => {
  await onBlock1(page);
  await page.goto("./#/programme/strength-block-1");
  await page.getByText("Session A", { exact: true }).first().click();
  await expect(page.getByLabel("Plank: next time")).toHaveValue(/./);
  await page.getByLabel("Plank: next time").selectOption({ label: "Stays the same" });
  // A stretch added now starts on Stays the same; a hold that isn't one rises
  const all = page.getByRole("listbox", { name: "All exercises" });
  for (const name of ["Hamstring stretch", "Ring support hold"]) {
    await page.getByLabel("Search exercises").fill(name);
    await all.getByRole("option", { name, exact: true }).click();
    await page.getByRole("button", { name: "Add highlighted" }).click();
  }
  await expect(page.getByLabel("Hamstring stretch: next time").locator("option:checked")).toHaveText("Stays the same");
  await expect(page.getByLabel("Ring support hold: next time").locator("option:checked")).toHaveText("Time rises when you hit it");
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await page.getByText("Session A", { exact: true }).first().click();
  await expect(page.getByLabel("Plank: next time").locator("option:checked")).toHaveText("Stays the same");

  await page.getByRole("link", { name: "Today" }).click();
  await start(page);
  const group = page.locator(".card", { hasText: "Plank" }).first();
  for (const r of [0, 1, 2]) {
    const round = group.locator(".round").nth(r);
    await round.getByLabel("Plank sec").fill("60");
    await round.getByRole("button", { name: "Plank done" }).click();
  }
  await finish(page);
  await nextA(page);
  await expect(today(page, "Plank")).toContainText("30-45s");
  await expect(today(page, "Plank").locator(".tag")).toHaveCount(0);
});

test("rest days are counted from the day after training, and Today says which day the next workout is due", async ({ page }) => {
  await onBlock1(page);
  await start(page);
  await page.getByRole("region", { name: "Back squat" }).getByRole("button", { name: "Set 1 done" }).click();
  await finish(page);
  await expect(page.getByText("Session B is next, on Monday, after 2 rest days.")).toBeVisible();
  await page.clock.setSystemTime(new Date("2027-01-03T10:00:00"));
  await page.reload();
  await expect(page.getByText("Session B is next, tomorrow.")).toBeVisible();
  await page.clock.setSystemTime(new Date("2027-01-04T10:00:00"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Session B" })).toBeVisible();
});

test("the rest timer carries on through a reopen and another screen, and is gone once rest is over", async ({ page }) => {
  await onBlock1(page);
  await start(page);
  await page.getByRole("region", { name: "Back squat" }).getByRole("button", { name: "Set 1 done" }).click();
  await expect(page.getByRole("timer")).toContainText("Rest 3:00");
  await page.clock.runFor(60_000);
  await page.reload();
  await expect(page.getByRole("timer")).toContainText(/Rest (2:00|1:5\d)/);
  await page.getByRole("link", { name: "Progress" }).click();
  await page.clock.runFor(60_000);
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("link", { name: "Carry on" }).click();
  await expect(page.getByRole("timer")).toContainText(/Rest (1:00|0:5\d)/);
  await page.clock.setSystemTime(new Date("2027-01-01T10:05:00"));
  await page.reload();
  await expect(page.getByRole("region", { name: "Back squat" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
});

test("a hotel gym with a bar but no plates asks for just the bar, says why, and goes back once it has plates", async ({ page }) => {
  const home = kit("Home gym", [
    { id: "barbell", name: "Barbell", kind: "bar", barType: "standard", kg: 20 },
    { id: "plates", name: "Plates", kind: "plates", plates: [1.25, 2.5, 5, 10, 20].map((kg) => ({ kg, count: 4 })) },
    { id: "rack", name: "Squat rack", kind: "rack" }, { id: "bench", name: "Bench", kind: "bench" }]);
  const hotel = kit("Hotel", [{ id: "hotel-bar", name: "Hotel bar", kind: "bar", barType: "standard", kg: 20 }]);
  await onBlock1(page, { gyms: [{ id: "home", kit: home }, { id: "hotel", kit: hotel }] });
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
  await page.getByLabel("Training at").selectOption({ label: "Hotel" });
  await expect(today(page, "Back squat")).toContainText("20kg · 5 × 5");
  await expect(today(page, "Romanian deadlift")).toContainText("20kg · 3 × 6-8");
  await page.goto("./#/equipment/hotel");
  await expect(page.getByRole("region", { name: "Kit the programmes need" }).getByRole("note").filter({ hasText: "need plates" }))
    .toContainText("Back squat, Bench press, Barbell row, Romanian deadlift, Deadlift and Overhead press (EZ bar), which need plates, and Hotel hasn't got any.");
  await page.getByRole("button", { name: "+ Add a plate set" }).click();
  await expect(page.getByLabel("Plates: how many 20kg")).toBeVisible();
  for (const kg of ["5", "10"]) {
    await page.getByLabel("Plates: new plate size").fill(kg);
    await page.getByLabel("Plates: new plate size").press("Enter");
    await expect(page.getByLabel(`Plates: how many ${kg}kg`)).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Kit the programmes need" }).getByRole("note").filter({ hasText: "need plates" })).toHaveCount(0);
  await page.getByRole("link", { name: "Today" }).click();
  await expect(today(page, "Back squat")).toContainText("30kg · 5 × 5");
});

test("Match your kit: four added while the bench waits each get their own guess, and one Save keeps all five", async ({ page }) => {
  await restore(page, JSON.parse(readFileSync("test-copy/demo.json", "utf8")));
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
  await page.goto("./#/equipment");
  const match = page.getByRole("region", { name: "Match your kit" });
  const other = page.getByRole("region", { name: "Other kit" });
  for (const name of ["Flat bench", "Gymnastic rings", "Yoga mat", "Cable machine"]) {
    await page.getByLabel("New kit name").fill(name);
    await other.getByRole("button", { name: "Add" }).click();
  }
  const guesses = { "Bench": "abx-bench", "Flat bench": "abx-bench", "Gymnastic rings": "rings", "Yoga mat": "mats", "Cable machine": "cable-pulleys" };
  for (const [name, value] of Object.entries(guesses)) await expect(match.getByLabel(`${name} is`, { exact: true })).toHaveValue(value);
  await match.getByRole("button", { name: "Save these 5 matches" }).click();
  await expect(match).toHaveCount(0);
  await page.reload();
  await expect(other.getByLabel("Cable machine: counts as", { exact: true })).toBeVisible();
  await expect(match).toHaveCount(0);
  for (const [name, value] of Object.entries(guesses)) await expect(page.getByLabel(`${name}: counts as`, { exact: true })).toHaveValue(value);
});

test("Edit in Progress: an RPE can be added and cleared, and one outside the list (5) is kept", async ({ page }) => {
  const history = JSON.parse(readFileSync("tests/fixtures/andrew-rebuild-history.json", "utf8"));
  const session = history.logs[0].sessions.find((s: { date: string }) => s.date === "2026-11-04");
  session.exercises[0].sets[0].rpe = 5;
  session.exercises[0].sets[1].rpe = 8;
  await page.clock.install({ time: new Date("2026-11-05T10:00:00") });
  await restore(page, history);
  await page.getByRole("button", { name: "Andrew" }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  await page.getByRole("gridcell", { name: /Wednesday, 4 November 2026/ }).click();
  const log = page.locator(".day-log");
  const sets = log.locator(".log-sets").first();
  await expect(sets).toHaveText("27.5kg × 8 @5, 27.5kg × 8 @8, 27.5kg × 7");
  await log.getByRole("button", { name: "Edit" }).click();
  const rpe = (n: number) => log.getByRole("combobox", { name: `Goblet squat to box set ${n} RPE` });
  await expect(rpe(1)).toHaveValue("5");
  await expect(rpe(2)).toHaveValue("8");
  await rpe(3).selectOption("9");
  await log.getByRole("textbox", { name: "Bench press set 1 weight" }).fill("67.5");
  await log.getByRole("button", { name: "Save changes" }).click();
  await expect(sets).toHaveText("27.5kg × 8 @5, 27.5kg × 8 @8, 27.5kg × 7 @9");
  await log.getByRole("button", { name: "Edit" }).click();
  await rpe(2).selectOption("");
  await log.getByRole("button", { name: "Save changes" }).click();
  await expect(sets).toHaveText("27.5kg × 8 @5, 27.5kg × 8, 27.5kg × 7 @9");
});

test.describe("on a PC", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

  test("the dashboard calendar ends where When ends, and odd dates in the address don't blank it", async ({ page }) => {
    await restore(page, JSON.parse(readFileSync("test-copy/demo.json", "utf8")));
    await page.getByRole("button", { name: /Sam/ }).click();
    await expect(page.locator(".you-bar")).toContainText("Sam");
    await page.goto("./#/dashboard/overview?when=custom&from=2026-03-01&to=2026-03-31");
    const calendar = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Calendar" }) });
    await calendar.getByRole("radio", { name: "Month", exact: true }).click();
    await expect(calendar.locator(".dash-wc").last()).toHaveText("w/c 30 Mar");
    await calendar.getByRole("radio", { name: "Year" }).click();
    await expect(calendar).toContainText("Mar");
    // Dates the wrong way round, a 30 February, or only one end: still a dashboard
    for (const q of ["from=2026-04-01&to=2026-03-01", "from=2026-02-30&to=2026-03-31", "from=2026-03-01", "to=2026-03-01", "from=banana&to=garbage&day=nope"]) {
      await page.goto(`./#/dashboard/overview?when=custom&${q}`);
      await page.reload();
      await expect(calendar.getByRole("heading", { name: "Calendar" })).toBeVisible();
    }
  });
});

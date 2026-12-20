import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Progress (whole-app test, chunk 10): walks on past days, How you've been, edits reaching Today,
// weigh-in and goal limits, All sessions, and two people kept apart.

/** Sam's demo: a year of history (8 Dec 2025 to 2 Dec 2026), 42 weigh-ins and two bodyweight goals; today is Friday 11 December 2026. */
async function samDemo(page: Page) {
  // A fixed date that lets timers run, so scrolling to an opened day finishes
  await page.clock.setFixedTime(new Date("2026-12-11T10:00:00"));
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

const card = (page: Page, heading: string) => page.locator(".card", { has: page.getByRole("heading", { name: heading, exact: true }) });
const day = (page: Page, date: string) => page.getByRole("gridcell", { name: new RegExp(`^\\w+day, ${date}`) });

test("walks: logged on a past day or today with sensible minutes, removed, and never on a day ahead", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const log = page.locator(".day-log");
  const been = card(page, "How you've been");
  await expect(been).toContainText("7 · 5 hr 30 min");

  await day(page, "4 December 2026").click();
  await log.getByRole("button", { name: "Log a walk" }).click();
  const minutes = log.getByLabel("Walk minutes");
  const logWalk = log.getByRole("button", { name: "Log walk" });
  for (const bad of ["0", "-5", "abc", ""]) {
    await minutes.fill(bad);
    await expect(logWalk).toBeDisabled();
  }
  // Too long, or part of a minute, says why beside the box rather than quietly changing it
  await minutes.fill("1441");
  await expect(logWalk).toBeDisabled();
  await expect(log.getByRole("alert")).toHaveText("Up to 1440 minutes, a whole day");
  await minutes.fill("2.5");
  await expect(logWalk).toBeDisabled();
  await expect(log.getByRole("alert")).toHaveText("Whole minutes, such as 3");
  await minutes.fill("40");
  await logWalk.click();
  await expect(log).toContainText("Walk, 40 minutes");
  await expect(day(page, "4 December 2026")).toHaveAccessibleName(/walk/);
  await expect(been).toContainText("8 · 6 hr 10 min");

  await log.getByRole("button", { name: "Remove Walk, 40 minutes" }).click();
  await expect(log).toContainText("Nothing logged on this day.");
  await expect(been).toContainText("7 · 5 hr 30 min");

  // Today can have a walk; tomorrow can't
  await day(page, "11 December 2026").click();
  await expect(log.getByRole("button", { name: "Log a walk" })).toBeVisible();
  await day(page, "12 December 2026").click();
  await expect(log).toContainText("Nothing logged on this day.");
  await expect(log.getByRole("button", { name: /walk/i })).toHaveCount(0);
});

test("How you've been: a workout marked clearly worse is listed, marked on the calendar and opens its day", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const been = card(page, "How you've been");
  await expect(been).toContainText("Fine 4 · A bit worn but settling 2 · Clearly worse 0");
  await expect(been.getByText("Clearly worse after")).toHaveCount(0);

  // Change the 48-hour answer on 2 December
  await day(page, "2 December 2026").click();
  const log = page.locator(".day-log");
  await log.getByRole("button", { name: "Edit" }).click();
  await log.getByRole("combobox").first().selectOption({ label: "Clearly worse" });
  await log.getByRole("button", { name: "Save changes" }).click();
  await expect(log).toContainText("48-hour check: Clearly worse");
  await expect(day(page, "2 December 2026")).toHaveAccessibleName(/felt clearly worse after/);
  await expect(been).toContainText("Fine 4 · A bit worn but settling 1 · Clearly worse 1");
  await expect(been.locator("tr", { hasText: "Mon 30 Nov" }).locator("td").last()).toHaveText("1");

  // 12 weeks also lists the one in October; tapping it opens that day in view
  await been.getByRole("button", { name: "12 weeks" }).click();
  await expect(been).toContainText("Mon 21 Sept to today");
  await expect(been).toContainText("Clearly worse 2");
  await log.getByRole("button", { name: "Close" }).click();
  await been.getByText("Fri 2 Oct · Session B").click();
  await expect(page.getByRole("heading", { name: "Friday, 2 October 2026" })).toBeInViewport();
});

test("editing or deleting the latest workout changes what Today asks for next, and edits stay after reopening", async ({ page }) => {
  await samDemo(page);
  const squat = page.locator(".preview-row", { has: page.getByText("Back squat", { exact: true }) });
  await expect(squat).toContainText("45kg · 3 × 5");

  await page.getByRole("link", { name: "Progress" }).click();
  await day(page, "30 November 2026").click();
  const log = page.locator(".day-log");
  await log.getByRole("button", { name: "Edit" }).click();
  for (let set = 1; set <= 5; set++) await log.getByLabel(`Back squat set ${set} weight`).fill("90");
  await log.getByRole("button", { name: "Save changes" }).click();
  await expect(log.locator(".log-sets").first()).toContainText("90kg × 3");

  await page.reload();
  await page.getByRole("link", { name: "Progress" }).click();
  await day(page, "30 November 2026").click();
  await expect(log.locator(".log-sets").first()).toContainText("90kg × 3");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(squat).toContainText("52.5kg · 3 × 5");

  await page.getByRole("link", { name: "Progress" }).click();
  await day(page, "30 November 2026").click();
  await log.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(log.locator(".session-log")).toHaveCount(0);
  await expect(card(page, "All sessions")).toContainText("137 sessions");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(squat).toContainText("40kg · 3 × 5");
});

test("weigh-ins and bodyweight goals: odd values are refused, and one weigh-in a day", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const bw = card(page, "Bodyweight");
  const kg = bw.getByRole("textbox", { name: "Bodyweight" });
  const save = bw.getByRole("button", { name: "Save weigh-in" });
  await expect(bw.getByRole("textbox", { name: "Date" })).toHaveAttribute("max", "2026-12-11");
  for (const bad of ["0", "-3", "abc"]) {
    await kg.fill(bad);
    await expect(save).toBeDisabled();
  }
  await kg.fill("999");
  await save.click();
  await expect(bw).toContainText("Bodyweight must be between 20 and 300kg");
  await kg.fill("81,4");
  await save.click();
  await expect(bw.locator(".lift-summary")).toContainText("81.4kg");
  await kg.fill("81.6");
  await save.click();
  await expect(bw.locator(".lift-summary")).toContainText("81.6kg");
  await expect(bw.getByText("Fri, 11 Dec 2026")).toHaveCount(1);

  await bw.getByRole("button", { name: "Add another goal" }).click();
  await bw.getByLabel("Goal bodyweight").fill("400");
  await bw.getByLabel("Reach it by").fill("2027-05-01");
  await bw.getByRole("button", { name: "Save goal" }).click();
  await expect(bw).toContainText("Goal weight must be between 20 and 300kg");
  await bw.getByLabel("Goal bodyweight").fill("0");
  await expect(bw.getByRole("button", { name: "Save goal" })).toBeDisabled();
  await bw.getByRole("button", { name: "Cancel" }).click();
  await expect(bw.getByRole("button", { name: /^Remove goal/ })).toHaveCount(2);
});

test("All sessions: newest first, Show all, and tapping an old one opens its day in view", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const all = card(page, "All sessions");
  await expect(all).toContainText("138 sessions, 114 days with a check-in or walk, 42 weigh-ins.");
  await expect(all.locator("li")).toHaveCount(10);
  await expect(all.locator("li").first()).toContainText("Wed, 2 Dec 2026");
  await all.getByRole("button", { name: "Show all 138" }).click();
  await expect(all.locator("li")).toHaveCount(138);
  await expect(all.locator("li").last()).toContainText("Mon, 8 Dec 2025");
  await all.locator("li", { hasText: "Mon, 16 Mar 2026" }).click();
  await expect(page.getByRole("heading", { name: "Monday, 16 March 2026" })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("two people: each sees only their own walks, weigh-ins, goals and workouts", async ({ page }) => {
  await samDemo(page);
  await page.locator(".you-bar").getByText("Change", { exact: true }).click();
  await page.getByRole("button", { name: /Add person/ }).click();
  await page.getByLabel("Name").fill("Alex");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Alex");
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByRole("heading", { name: "Alex's progress" })).toBeVisible();
  await expect(card(page, "How you've been")).toContainText("Nothing logged in the last 4 weeks.");
  await expect(card(page, "Lift progress")).toContainText("Finish a workout with weighted sets");
  await expect(card(page, "All sessions")).toContainText("Nothing logged yet.");

  await day(page, "10 December 2026").click();
  await page.locator(".day-log").getByRole("button", { name: "Log a walk" }).click();
  await page.locator(".day-log").getByLabel("Walk minutes").fill("25");
  await page.locator(".day-log").getByRole("button", { name: "Log walk" }).click();
  const bw = card(page, "Bodyweight");
  await bw.getByRole("textbox", { name: "Bodyweight" }).fill("64.3");
  await bw.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(card(page, "All sessions")).toContainText("0 sessions, 1 day with a check-in or walk, 1 weigh-in.");

  await page.locator(".you-bar").getByText("Change", { exact: true }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(day(page, "10 December 2026")).toHaveAccessibleName("Thursday, 10 December 2026");
  await expect(card(page, "Bodyweight").locator(".lift-summary")).toContainText("81.2kg");
  await expect(card(page, "Bodyweight").getByText("64.3kg")).toHaveCount(0);
  await expect(card(page, "All sessions")).toContainText("138 sessions, 114 days with a check-in or walk, 42 weigh-ins.");
});

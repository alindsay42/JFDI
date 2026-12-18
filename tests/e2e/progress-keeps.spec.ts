import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Test thread for 0.40.0: deleting a workout keeps the day's check-in, and a same-date bodyweight goal asks first.

/** Sam's demo: a year of history (8 Dec 2025 to 2 Dec 2026); today is Friday 11 December 2026. */
async function samDemo(page: Page) {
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

async function deleteWorkoutOn(page: Page, date: string) {
  await day(page, date).click();
  await page.locator(".day-log").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".day-log .session-log")).toHaveCount(0);
}

test("deleting a week of workouts keeps every check-in, a day's note too, and they stay after reopening", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const been = card(page, "How you've been");
  await expect(been).toContainText("Green 6 · Amber 1 · Red 1");

  for (const date of ["23 November 2026", "25 November 2026", "27 November 2026", "30 November 2026", "2 December 2026"]) await deleteWorkoutOn(page, date);
  await expect(been).toContainText("Green 6 · Amber 1 · Red 1");
  await expect(day(page, "30 November 2026")).toHaveAccessibleName("Monday, 30 November 2026, Green day");
  await expect(day(page, "2 December 2026")).toHaveAccessibleName("Wednesday, 2 December 2026, Amber day");

  // A day with a note: the note and the check-in both stay
  await page.getByRole("button", { name: "4 weeks earlier" }).click();
  await deleteWorkoutOn(page, "4 November 2026");
  await expect(page.locator(".day-log")).toContainText("Amber day");
  await expect(page.locator(".day-log")).toContainText("Bit of a headache, took it easy.");

  await page.reload();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(card(page, "How you've been")).toContainText("Green 6 · Amber 1 · Red 1");
  await expect(day(page, "2 December 2026")).toHaveAccessibleName("Wednesday, 2 December 2026, Amber day");
});

test("deleting today's workout keeps today's check-in on Today, and the workout is offered again", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("radio", { name: /Amber/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("button", { name: /Set 1: use last time/ }).first().click();
  await page.getByRole("button", { name: "Set 1 done" }).first().click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Rest day" })).toBeVisible();

  await page.getByRole("link", { name: "Progress" }).click();
  await expect(day(page, "11 December 2026")).toHaveAccessibleName(/1 workout, Amber day/);
  await deleteWorkoutOn(page, "11 December 2026");
  await expect(page.locator(".day-log")).toContainText("Amber day");

  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByRole("radio", { name: /Amber/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeEnabled();
});

test("a goal question: Cancel keeps what was typed, so another date saves without asking; another person's same date doesn't ask", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Progress" }).click();
  const bw = card(page, "Bodyweight");
  await bw.getByRole("button", { name: "Add another goal" }).click();
  await bw.getByLabel("Goal bodyweight").fill("85");
  await bw.getByLabel("Reach it by").fill("2027-01-16");
  await bw.getByLabel("Goal name").fill("Bulk");
  await bw.getByRole("button", { name: "Save goal" }).click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("Replace the goal for Sat, 16 Jan 2027?");
  await page.keyboard.press("Escape");
  await expect(question).toBeHidden();
  await expect(bw).toContainText("End of block: 81.5kg by Sat, 16 Jan 2027");
  await expect(bw.getByLabel("Goal bodyweight")).toHaveValue("85");
  await expect(bw.getByLabel("Goal name")).toHaveValue("Bulk");

  await bw.getByLabel("Reach it by").fill("2027-01-30");
  await bw.getByRole("button", { name: "Save goal" }).click();
  await expect(question).toBeHidden();
  await expect(bw).toContainText("Bulk: 85kg by Sat, 30 Jan 2027");
  await expect(bw).toContainText("End of block: 81.5kg by Sat, 16 Jan 2027");

  // Alex sets a goal on Sam's date: no question, and Sam's goals are untouched
  await page.locator(".you-bar").getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: /Add person/ }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Alex");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Alex");
  await page.getByRole("link", { name: "Progress" }).click();
  const alexBw = card(page, "Bodyweight");
  await alexBw.getByRole("button", { name: /goal/i }).first().click();
  await alexBw.getByLabel("Goal bodyweight").fill("70");
  await alexBw.getByLabel("Reach it by").fill("2027-01-16");
  await alexBw.getByRole("button", { name: "Save goal" }).click();
  await expect(question).toBeHidden();
  await expect(alexBw).toContainText("70kg by Sat, 16 Jan 2027");

  await page.locator(".you-bar").getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(card(page, "Bodyweight")).toContainText("End of block: 81.5kg by Sat, 16 Jan 2027");
  await expect(card(page, "Bodyweight")).not.toContainText("70kg");
});

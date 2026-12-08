import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// A PC: a wide screen and a mouse
test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

async function samDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

test("on a PC the app opens on the dashboard: headline numbers, strength, and a session opened beside them", async ({ page }) => {
  await samDemo(page);
  await page.goto("./");
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await expect(page.locator(".dash-where")).toHaveText(/Demo: two-session strength/);
  const workouts = page.locator(".dash-tile", { has: page.getByRole("heading", { name: "Workouts" }) });
  await expect(workouts.locator(".dash-big")).toHaveText("26");
  await expect(page.locator(".dash-lift")).toHaveCount(4);

  await page.locator(".dash-latest button").first().click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await expect(panel.getByRole("heading", { name: "Friday, 27 November 2026" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(page).toHaveURL(/day=2026-11-27/);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  // Back to the tablet screens and back again
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
});

test("sessions: every one in a table, searched, sorted, filtered, saved for Excel, and kept in the address", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await page.keyboard.press("2");
  const table = page.locator(".dash-table tbody tr");
  await expect(table).toHaveCount(26);

  // Search from anywhere with /
  await page.keyboard.press("/");
  await page.keyboard.type("rusty");
  await expect(table).toHaveCount(1);
  await expect(table.first()).toContainText("First one back after the week away");
  await page.getByRole("searchbox").fill("");
  await page.getByRole("searchbox").blur();

  // Sort by weight lifted, heaviest first
  await page.getByRole("button", { name: /^Weight lifted/ }).click();
  await expect(page.getByRole("columnheader", { name: /Weight lifted/ })).toHaveAttribute("aria-sort", "descending");
  await expect(table.first()).toContainText("4,388 kg");

  // Only the Amber days, then j and Enter open the first
  await page.getByRole("radio", { name: "Amber days" }).click();
  await expect(table).toHaveCount(5);
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await page.keyboard.press("Escape");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save for Excel (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^jfdi-sessions-sam-demo-2026-09-07-to-\d{4}-\d\d-\d\d\.csv$/);
  const csv = readFileSync((await file.path())!, "utf8");
  expect(csv.split("\r\n")[0]).toBe("Date,Workout,Programme week,Check-in,Sets done,Weight lifted (kg),Minutes,Swaps,Ended early,48-hour check,Notes");
  expect(csv.trim().split("\r\n")).toHaveLength(6);

  // The period is kept in the address, through a reload
  await page.getByLabel("When").selectOption("all");
  await expect(page).toHaveURL(/#\/dashboard\/sessions\?when=all/);
  await page.reload();
  await expect(page.getByLabel("When")).toHaveValue("all");
  await expect(table).toHaveCount(26);
});

test.describe("on a tablet", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  test("the app opens on Today, with no dashboard tab", async ({ page }) => {
    await samDemo(page);
    await page.goto("./");
    await expect(page.getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
    await expect(page).not.toHaveURL(/dashboard/);
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeHidden();
  });
});

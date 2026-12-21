import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
// @ts-expect-error: the PC program is plain JavaScript
import { createSyncServer } from "../../server/jfdi-sync.mjs";

// From the 0.46.0 test round (looks and wording, the rest): the scenarios worth keeping that the dev's tests
// don't cover. The sync card, the missing-bar box, the EZ bar wording, Compare's block list and years on the
// weekly charts were failing when written; the rest passed.

const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };

async function samDemo(page: Page, file = "test-copy/demo.json") {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: readFileSync(file) });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
}

test("a new device connects from its first screen with the code typed any way, and the sync dot goes to the sync card", async ({ page }) => {
  const server = createSyncServer({ dir: mkdtempSync(join(tmpdir(), "jfdi-e2e-wording-")), token: "8G9K-UG98" });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    await page.goto("./");
    await page.getByRole("link", { name: "Connect to the home PC" }).click();
    const card = page.getByRole("region", { name: "Sync with the home PC" });
    await card.getByLabel("PC address").fill(`127.0.0.1:${(server.address() as AddressInfo).port}`);
    await card.getByLabel("Pairing code").fill("8g9k ug98");
    await card.getByRole("button", { name: "Connect" }).click();
    await expect(card).toContainText("Synced");

    await page.goto("./");
    await page.getByLabel("Name").fill("Alex");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".you-bar")).toContainText("Alex");
    await go(page, "#/today");
    await page.getByRole("link", { name: "Connected to the home PC" }).click();
    await expect(page).toHaveURL(/#\/settings\/sync$/);
    await expect(page.getByRole("heading", { name: "Sync with the home PC" })).toBeInViewport();
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test("an empty device's backup says it's empty", async ({ page }) => {
  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Save a backup" }).click();
  await expect(page.getByRole("status")).toContainText("There's nothing on this device yet, so this backup is empty.");
});

test("walks are in whole minutes, and Who's training says when nothing has been backed up yet", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Name").fill("Alex");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Alex");
  await go(page, "#/today");
  await page.getByRole("button", { name: "Log a walk" }).click();
  await page.getByLabel("Walk minutes").fill("2.5");
  await expect(page.getByRole("alert")).toHaveText("Whole minutes, such as 3");
  await expect(page.getByRole("button", { name: "Log walk" })).toBeDisabled();
  await page.getByLabel("Walk minutes").fill("30");
  await page.getByRole("button", { name: "Log walk" }).click();
  await go(page, "#/who");
  await expect(page.getByText("Nothing on this device has been backed up yet.")).toBeVisible();
});

test("the missing-bar note's weight box says why in plain words, and says an EZ curl bar", async ({ page }) => {
  await samDemo(page);
  await go(page, "#/equipment");
  const bars = page.getByRole("region", { name: "Bars" });
  const junior = bars.getByLabel("Junior bar weight");
  // -5 turns Add off, so it should say why
  await junior.fill("-5");
  await expect(bars.getByRole("button", { name: /Add a junior bar/ })).toBeDisabled();
  await expect(bars.getByRole("alert")).toBeVisible();
  // 5000 is turned down in plain words, not "equipment schema: …"
  await junior.fill("5000");
  if (await bars.getByRole("button", { name: /Add a junior bar/ }).isEnabled()) await bars.getByRole("button", { name: /Add a junior bar/ }).click();
  await expect(bars.getByRole("alert")).toBeVisible();
  await expect(bars.getByRole("alert")).not.toContainText("schema");
  await junior.fill("10");

  await bars.getByRole("button", { name: "Remove EZ curl bar" }).click();
  const dialog = page.getByRole("dialog");
  if (await dialog.count()) await dialog.getByRole("button").last().click();
  await expect(bars).toContainText("uses an EZ curl bar");
  await expect(bars.getByRole("button", { name: "Add an EZ curl bar to Home gym" })).toBeVisible();
});

test.describe("on the home PC", () => {
  test.use(PC);

  test("the dashboard: too little before says so, Red days with no workout counted, commas, and it opens where you left it", async ({ page }) => {
    await samDemo(page);
    await go(page, "#/dashboard/overview?when=year");
    await expect(page.getByText("Too little in the period before to compare")).toBeVisible();
    await expect(page.locator("main")).toContainText("592,682 kg");

    await go(page, "#/dashboard/sessions?when=year&only=red");
    await expect(page.locator("main")).toContainText("There were 6 Red days with no workout; the calendar shows them.");

    await go(page, "#/dashboard/sessions?when=6m");
    await page.getByRole("radio", { name: "Amber days" }).click();
    await expect(page).toHaveURL(/#\/dashboard\/sessions\?when=6m&only=amber$/);
    await page.getByRole("link", { name: "Today" }).first().click();
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    await expect(page).toHaveURL(/#\/dashboard\/sessions\?when=6m&only=amber$/);
  });

  test("Compare doesn't offer the block the period ends in", async ({ page }) => {
    await samDemo(page);
    await go(page, "#/dashboard/compare?when=block");
    // This block runs to today, so only its start is fixed
    await expect(page.locator("main")).toContainText(/14 Sept 2026 to \d+ \w+ 20\d\d/);
    const against = page.locator("select").nth(2);
    await expect(against.locator("option", { hasText: "Block 4" })).toHaveCount(1);
    await expect(against.locator("option", { hasText: "Block 5" })).toHaveCount(0);
  });

  test("weekly charts over the last year show the years", async ({ page }) => {
    await samDemo(page);
    await go(page, "#/dashboard/balance?when=year");
    // The axis under the bars runs Dec to Dec, so it needs the years
    const axis = page.locator("section[aria-labelledby=mix-heading] svg text");
    await expect(axis.filter({ hasText: "Jan" }).first()).toBeVisible();
    await expect(axis.filter({ hasText: /20\d\d/ })).not.toHaveCount(0);
  });
});

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Settings, light or dark, and the app itself (whole-app test, chunk 13).

const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };
const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;

/** A fresh device with the demo backup restored and Sam (demo) chosen. */
async function samFromDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles("test-copy/demo.json");
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.goto("./#/who");
  await page.getByRole("button", { name: /^Sam \(demo\)/ }).first().click();
  await expect(page.locator(".you-bar")).toContainText("Sam (demo)");
}

async function startWorkout(page: Page) {
  await page.goto("./#/today");
  await page.getByRole("radio", { name: /Green/ }).check();
  await page.getByRole("button", { name: "Start workout" }).click();
  await expect(page).toHaveURL(/#\/session$/);
}

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK = "rgb(17, 18, 20)";
const LIGHT = "rgb(244, 244, 242)";

test.describe("on the home PC", () => {
  test.use(PC);

  test("settings: You, This device, Household and About, in that order, with the household jobs and the version", async ({ page }) => {
    await page.goto("./");
    await page.getByLabel("Name").fill("Alex");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".you-bar")).toContainText("Alex");
    await page.getByRole("link", { name: "Settings" }).first().click();

    const groups = await page.locator("main h2, main h3").allInnerTexts();
    const order = ["You", "This device", "Household", "About"].map((g) => groups.findIndex((t) => t.trim().toLowerCase() === g.toLowerCase()));
    expect(order.every((i) => i >= 0), groups.join(", ")).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    await expect(page.getByRole("button", { name: "Remove Alex" })).toBeVisible();
    await expect(page.getByTestId("Choose a backup to restore")).toBeAttached();
    await expect(page.getByTestId("Choose a Rebuild Log backup")).toBeAttached();
    await expect(page.locator("main").getByText(new RegExp(`Version ${version.replace(/\./g, "\\.")}`))).toBeVisible();
  });

  test("light or dark isn't in a backup, and restoring one leaves it as it was", async ({ page }) => {
    await page.goto("./");
    await page.getByLabel("Name").fill("Alex");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".you-bar")).toContainText("Alex");
    await page.getByRole("link", { name: "Settings" }).first().click();
    await page.getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark" }).click();
    expect(await background(page)).toBe(DARK);

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
    const saved = readFileSync((await download.path())!, "utf8");
    expect(saved).not.toMatch(/"theme"|"appearance"|"dark"/i);

    // Replace everything with the demo: Alex goes, the look stays
    await page.getByTestId("Choose a backup to restore").setInputFiles("test-copy/demo.json");
    await page.getByRole("dialog").getByRole("button", { name: "Replace everything…" }).click();
    const replace = page.getByRole("dialog", { name: "Replace everything on this device?" });
    await replace.getByLabel("I understand these will be removed").check();
    await replace.getByRole("button", { name: "Replace everything" }).click();
    await expect(page.getByText(/^Last restore: .*replaced everything with the backup/)).toBeVisible();
    await page.reload();
    expect(await background(page)).toBe(DARK);
    await expect(page.getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  });
});

test("Match device follows the device switching between light and dark while the app is open", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("./#/settings");
  await expect(page.getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Match device" })).toHaveAttribute("aria-pressed", "true");
  expect(await background(page)).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => background(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => background(page)).toBe(LIGHT);
  // A choice made here wins over the device
  await page.getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  expect(await background(page)).toBe(DARK);
});

test("switching light or dark mid-workout keeps what's been typed", async ({ page }) => {
  await samFromDemo(page);
  await startWorkout(page);
  const weight = page.getByLabel("Set 1 weight").first();
  await weight.fill("77.5");
  await weight.blur();
  await page.locator("main textarea").first().fill("Felt strong today");

  await page.getByRole("link", { name: "Settings" }).first().click();
  const looks = page.getByRole("group", { name: "Appearance" });
  const now = await looks.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed");
  await looks.getByRole("button", { name: now === "true" ? "Light" : "Dark" }).click();

  await page.getByRole("link", { name: "Today" }).first().click();
  await page.getByText("Carry on", { exact: true }).click();
  await expect(page.getByLabel("Set 1 weight").first()).toHaveValue("77.5");
  await expect(page.locator("main textarea").first()).toHaveValue("Felt strong today");
});

test("a workout done with no connection is kept, and there after reopening with no connection", async ({ page, context }) => {
  await samFromDemo(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await startWorkout(page);
  const ticks = page.locator("main button.tick");
  await ticks.nth(0).click();
  await ticks.nth(1).click();
  await expect(page.getByText(/^2 of \d+ sets done/)).toBeVisible();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page).not.toHaveURL(/#\/session$/);

  await page.close();
  const again = await context.newPage();
  await again.goto("./#/today");
  await expect(again.locator(".you-bar")).toContainText("Sam (demo)");
  await expect(again.getByText(/is under way/)).toHaveCount(0);
  await again.getByRole("link", { name: "What's new" }).click();
  await expect(again.getByRole("heading", { level: 2 }).first()).toHaveText(new RegExp(`^${version.replace(/\./g, "\\.")} · `));
});

test("odd addresses don't leave a blank screen, and Back from Help returns where you were", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Name").fill("Alex");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Alex");

  await page.goto("./#/help/no-such-section");
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  await page.goto("./#/no-such-screen");
  await expect(page.locator(".you-bar")).toContainText("Alex");
  await expect(page.locator("main")).not.toBeEmpty();
  await page.goto("./#/programme/no-such-programme");
  await expect(page.getByText("This programme isn't here any more.")).toBeVisible();

  await page.goto("./#/progress");
  await page.getByRole("link", { name: "Help", exact: true }).last().click();
  await expect(page).toHaveURL(/#\/help$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/progress$/);
  await page.getByRole("link", { name: "What's new", exact: true }).last().click();
  await expect(page).toHaveURL(/#\/whats-new$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/progress$/);
});

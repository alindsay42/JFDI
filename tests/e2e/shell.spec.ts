import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function addPerson(page: Page, name: string, colour: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

test("first run: add a person and land on their Today screen", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByText("Add the first person to get started.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();

  await addPerson(page, "Diane", "Purple");

  const bar = page.locator(".you-bar");
  await expect(bar).toContainText("Diane");
  // Her colour frames the screen (the browser's bars)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#7c3aed");
  await expect(page.getByRole("heading", { name: "No programme yet" })).toBeVisible();
  await expect(page.getByText(/Version \d+\.\d+\.\d+/)).toBeVisible();
});

test("switching between people, and it's remembered after closing", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Diane", "Purple");
  await page.getByRole("button", { name: "Diane. Change person" }).click();
  await expect(page.getByText("Who's training?")).toBeVisible();

  await page.getByRole("button", { name: "Add person" }).click();
  await addPerson(page, "Andrew", "Blue");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#2563eb");

  await page.reload();
  await expect(page.locator(".you-bar")).toContainText("Andrew");

  await page.getByRole("button", { name: "Andrew. Change person" }).click();
  await page.getByRole("button", { name: "Diane" }).click();
  await expect(page.locator(".you-bar")).toContainText("Diane");
});

test("nothing scrolls sideways", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "A name long enough to test wrapping", "Teal");
  for (const route of ["#/today", "#/who", "#/progress", "#/programme", "#/data", "#/help", "#/whats-new", "#/equipment", "#/exercises"]) {
    await page.goto(`./${route}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, route).toBeLessThanOrEqual(0);
  }
});

test("opens and keeps working with no network", async ({ page, context }) => {
  await page.goto("./");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Reload once so the service worker controls the page, as it does after the first visit on the tablet.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await addPerson(page, "Diane", "Purple");
  await expect(page.locator(".you-bar")).toContainText("Diane");
  await page.reload();
  await expect(page.locator(".you-bar")).toContainText("Diane");
});

test("help: from the bottom of any screen, with contents that jump to each section", async ({ page }) => {
  await page.goto("./");
  // Before anyone is added
  await page.getByRole("link", { name: "Help" }).click();
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  await page.goto("./");
  await addPerson(page, "Diane", "Purple");
  await page.getByRole("link", { name: "Help" }).click();
  await expect(page.locator(".you-bar")).toContainText("Diane");
  const contents = page.getByRole("navigation", { name: "Contents" });
  await contents.getByRole("link", { name: "Backup" }).click();
  await expect(page).toHaveURL(/#\/help\/backup$/);
  await expect(page.getByRole("heading", { name: "Backup", level: 2 })).toBeInViewport();
  await expect(page.getByText("Importing the same file again for the same person doesn't double anything up.")).toBeVisible();
});

test("what's new: from the bottom of any screen, and Today says what changed after an update", async ({ page }) => {
  const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;
  // Two releases back, so there's the newest and one earlier to tell
  const versions = [...readFileSync("src/help/changes.md", "utf8").matchAll(/^## (\S+) · /gm)].map((m) => m[1]!);
  await page.goto("./");
  await addPerson(page, "Diane", "Purple");
  // A first install has nothing to say
  await expect(page.getByRole("region", { name: /Updated to version/ })).toHaveCount(0);
  await page.getByRole("link", { name: "What's new" }).click();
  await expect(page.getByRole("heading", { name: "What's new", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(new RegExp(`^${version.replace(/\./g, "\\.")} · `));

  // As if this device last ran an older version
  await page.evaluate((seen) => new Promise<void>((done) => {
    const open = indexedDB.open("jfdi");
    open.onsuccess = () => {
      const tx = open.result.transaction("settings", "readwrite");
      tx.objectStore("settings").put({ key: "seenVersion", value: seen });
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }), versions[2]!);
  await page.getByRole("link", { name: "Today" }).click();
  const note = page.getByRole("region", { name: `Updated to version ${version}` });
  await expect(note).toBeVisible();
  await expect(note).toContainText("And 1 earlier update since you last looked.");
  await note.getByRole("button", { name: "Got it" }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "No programme yet" })).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("light or dark: chosen in Settings, kept on this device, or matching the device", async ({ page }) => {
  await page.goto("./#/settings");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const bar = () => page.locator('meta[name="theme-color"]').getAttribute("content");
  const looks = page.getByRole("group", { name: "Appearance" });
  await expect(looks.getByRole("button", { name: "Match device" })).toHaveAttribute("aria-pressed", "true");

  await looks.getByRole("button", { name: "Dark" }).click();
  await expect(looks.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  expect(await bg()).toBe("rgb(17, 18, 20)");
  expect(await bar()).toBe("#111214");
  await page.reload();
  expect(await bg()).toBe("rgb(17, 18, 20)");
  await expect(page.getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");

  await looks.getByRole("button", { name: "Light" }).click();
  expect(await bg()).toBe("rgb(244, 244, 242)");
  expect(await bar()).toBe("#f4f4f2");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");

  // Back to matching the device, whatever that is
  await looks.getByRole("button", { name: "Match device" }).click();
  const deviceDark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  expect(await bg()).toBe(deviceDark ? "rgb(17, 18, 20)" : "rgb(244, 244, 242)");
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
});

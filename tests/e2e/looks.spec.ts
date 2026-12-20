import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Looks and wording, from the test thread for 0.45.0: long words fit the screen, emoji initials,
// Add person's starting colour, the Gyms and equipment title, the order of people kept in a backup,
// and nothing poking out sideways on a narrow phone.

const LONG_NAME = "Supercalifragilisticexpialidociousnessxx"; // 40 letters, the most a name takes
const LONG_LINK = "https://www.example.com/really/long/pasted/link/without/any/spaces?query=amberdayfeelingoffbutstillwanttotrain";
const LONG_PROGRAMME = "Mytotallyawesomesuperlongprogrammenamewithoutspaces2026";
const LONG_WORKOUT = "Lowerbodyandcoreworkoutsessionnumberoneverylongname";

async function addPerson(page: Page, name: string, colour?: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  if (colour) await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name.trim());
}

async function samDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
}

/** How far the page can be scrolled sideways, in pixels: 0 when everything fits */
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const people = (page: Page) => page.locator(".people .person-name").filter({ hasNotText: "Add person" });

test("one long word fits: a name on Who's training and Today, and Amber wording, a programme and a workout name on Today", async ({ page }) => {
  await samDemo(page);
  await addPerson(page, LONG_NAME);
  await page.goto("./#/who");
  await expect(people(page)).toContainText([LONG_NAME]);
  expect(await sideways(page)).toBe(0);
  await page.goto("./");
  expect(await sideways(page)).toBe(0);

  await page.goto("./#/who");
  await page.locator(".people button", { hasText: "Sam (demo)" }).first().click();
  await expect(page.locator(".you-bar")).toContainText("Sam (demo)");
  await page.getByRole("link", { name: "Demo: two-session strength" }).click();
  await page.getByLabel("Programme name").fill(LONG_PROGRAMME);
  await page.getByLabel("What Amber means").fill(LONG_LINK);
  await page.getByText("Session A").first().click();
  await page.getByLabel("Workout name").fill(LONG_WORKOUT);
  await page.getByText("Done", { exact: true }).first().click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Saved");

  await page.goto("./");
  await expect(page.getByText(LONG_LINK)).toBeVisible();
  await expect(page.getByRole("heading", { name: LONG_WORKOUT })).toBeVisible();
  await page.getByRole("radio", { name: /Amber/ }).first().click();
  expect(await sideways(page)).toBe(0);
  // Start workout can be tapped without scrolling back first
  await page.getByRole("button", { name: "Start workout" }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/#\/session/);

  await page.goto("./#/programme");
  await expect(page.getByText(LONG_PROGRAMME).first()).toBeVisible();
  expect(await sideways(page)).toBe(0);
});

test("a name starting with an emoji shows the emoji as its initial, whole, not a broken ?", async ({ page }) => {
  for (const name of ["😀 Sam", "👨‍👩‍👧 Family", "🇬🇧 Brit", "Zoë"]) await addPerson(page, name);
  await page.goto("./#/who");
  for (const [name, initial] of [["😀 Sam", "😀"], ["👨‍👩‍👧 Family", "👨‍👩‍👧"], ["🇬🇧 Brit", "🇬🇧"], ["Zoë", "Z"]] as const) {
    const card = page.locator(".people button", { hasText: name }).first();
    await expect(card).toContainText(initial);
    await expect(card).not.toContainText("\uFFFD");
  }
  await page.locator(".people button", { hasText: "😀 Sam" }).first().click();
  await expect(page.locator(".you-bar")).toContainText("😀 Sam");
  await expect(page.locator(".you-bar")).not.toContainText("\uFFFD");
  await expect(page.locator(".you-bar")).toHaveText(/^😀/);
});

test("Add person starts on a colour nobody has, says who has each, and still takes a colour that's in use", async ({ page }) => {
  await addPerson(page, "Alex", "Purple");
  await addPerson(page, "Robin", "Blue");
  await page.goto("./#/who");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("radio", { name: /Purple/ })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: /Blue/ })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: /Teal/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Purple/ })).toHaveAccessibleName(/Alex/);
  await expect(page.getByRole("radio", { name: /Blue/ })).toHaveAccessibleName(/Robin/);
  // A colour someone has can still be picked
  await page.getByLabel("Name").fill("Jamie");
  await page.getByRole("radio", { name: /Purple/ }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Jamie");
});

test("the screen from Settings' Gyms and equipment button is titled Gyms and equipment", async ({ page }) => {
  await addPerson(page, "Alex");
  await page.goto("./#/settings");
  await page.getByRole("link", { name: "Gyms and equipment" }).or(page.getByRole("button", { name: "Gyms and equipment" })).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gyms and equipment");
});

test("the order of people goes into a backup, and restoring it on a fresh device puts it back", async ({ page, browser }, testInfo) => {
  for (const [name, colour] of [["Alex", "Purple"], ["Jamie", "Blue"], ["Robin", "Teal"]] as const) await addPerson(page, name, colour);
  await page.goto("./#/who");
  await expect(people(page)).toHaveText(["Alex", "Jamie", "Robin"]);
  await page.locator(".people button", { hasText: "Robin" }).first().focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(people(page)).toHaveText(["Robin", "Alex", "Jamie"]);

  await page.goto("./#/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  const file = testInfo.outputPath("order.json");
  await download.saveAs(file);

  const fresh = await browser.newContext({ ...testInfo.project.use, baseURL: testInfo.project.use.baseURL });
  const other = await fresh.newPage();
  await other.goto("./");
  await other.getByRole("link", { name: "Restore a backup instead" }).click();
  await other.getByTestId("Choose a backup to restore").setInputFiles(file);
  await other.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(other.getByRole("status")).toContainText("Restored");
  await other.goto("./#/who");
  await expect(people(other)).toHaveText(["Robin", "Alex", "Jamie"]);
  await other.reload();
  await expect(people(other)).toHaveText(["Robin", "Alex", "Jamie"]);
  await fresh.close();
});

for (const width of [360, 320]) {
  test.describe(`on a ${width}-wide phone`, () => {
    test.use({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true });

    test("nothing pokes out sideways: Settings, Gyms and equipment, Progress and a workout's editor", async ({ page }) => {
      await samDemo(page);
      await page.goto("./#/who");
      await page.locator(".people button", { hasText: "Sam (demo)" }).first().click();
      await expect(page.locator(".you-bar")).toContainText("Sam (demo)");
      const screens = ["./#/who", "./", "./#/settings", "./#/equipment", "./#/progress", "./#/programme/demo-strength", "./#/programme/demo-strength/session-a"];
      const pokingOut: string[] = [];
      for (const screen of screens) {
        await page.goto(screen);
        await page.locator("main, .who").first().waitFor();
        await page.waitForTimeout(300);
        const by = await sideways(page);
        if (by > 0) pokingOut.push(`${screen} by ${by}px`);
      }
      expect(pokingOut).toEqual([]);
    });
  });
}

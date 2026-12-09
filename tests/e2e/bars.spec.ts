import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/** Sam's demo: its programme rows with a junior bar, which the demo's home gym doesn't have. */
async function samDemo(page: Page) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
  await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

test("a bar a programme uses but the gym hasn't got is pointed out, and added in one step", async ({ page }) => {
  await samDemo(page);

  // The builder says so
  await page.goto("./#/programme/demo-strength");
  const note = page.getByRole("note").filter({ hasText: "junior bar" });
  await expect(note).toContainText("This programme uses a junior bar, which Home gym doesn't have.");
  await expect(note).toContainText("targets assume it weighs 10kg");

  // So does Equipment, naming the programme; adding it there clears both
  await page.goto("./#/equipment");
  const bars = page.getByRole("region", { name: "Bars" });
  await expect(bars.getByRole("note")).toContainText("Demo: two-session strength uses a junior bar, which Home gym doesn't have.");
  await expect(bars.getByLabel("Junior bar weight")).toHaveValue("10");
  await bars.getByLabel("Junior bar weight").fill("12");
  await bars.getByRole("button", { name: "Add a junior bar to Home gym" }).click();
  await expect(bars.getByRole("note")).toHaveCount(0);
  await expect(bars.getByLabel("Junior bar: weight")).toHaveValue("12");
  await page.goto("./#/programme/demo-strength");
  await expect(page.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: "junior bar" })).toHaveCount(0);
});

test("choosing a bar no gym has for your own exercise offers to add it", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Name").fill("Andy");
  await page.getByRole("radio", { name: "Blue" }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText("Andy");
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await form.getByLabel("What it counts").selectOption({ label: "Weight and reps" });
  await form.getByLabel("Done with").selectOption({ label: "Barbell" });
  const bar = form.getByLabel("Bar", { exact: true });
  await expect(bar.locator("option", { hasText: "Junior bar" })).toHaveText("Junior bar (none yet)");
  await expect(form.getByRole("note")).toHaveCount(0);

  await bar.selectOption({ label: "Junior bar (none yet)" });
  await expect(form.getByRole("note")).toContainText("No gym has a junior bar yet.");
  await expect(form.getByLabel("Junior bar weight")).toHaveValue("10");
  await form.getByRole("button", { name: "Add a junior bar to Home gym" }).click();
  await expect(form.getByRole("note")).toHaveCount(0);
  await expect(bar.locator("option", { hasText: "Junior bar" })).toHaveText("Junior bar");
  await expect(bar).toHaveValue("junior");
});

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Whole-app test, chunk 11: the PC dashboard's dates, people, side panel and Excel file.
// A PC: a wide screen and a mouse
test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

const demo = readFileSync("test-copy/demo.json", "utf8");

async function restore(page: Page, name: string, json: string, how: "first" | "add") {
  if (how === "first") {
    await page.goto("./");
    await page.getByRole("link", { name: "Restore a backup instead" }).click();
  } else {
    await page.goto("./#/settings");
  }
  await page.getByTestId("Choose a backup to restore").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(json) });
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: how === "first" ? "Restore" : "Add what's missing", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(how === "first" ? "Restored" : "Added");
}

async function samDemo(page: Page) {
  await restore(page, "demo.json", demo, "first");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("button", { name: /Sam/ }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");
}

/** A made-up second person: Sam's year copied, every other session dropped and the weights lighter. */
function alexBackup(): string {
  const b = JSON.parse(demo);
  Object.assign(b.profiles[0], { id: "alex-test", name: "Alex", targets: [] });
  const log = b.logs[0];
  log.profile = "alex-test";
  log.sessions = log.sessions.filter((_: unknown, i: number) => i % 2 === 0);
  for (const s of log.sessions) {
    s.id = `alex-${s.id}`;
    for (const e of s.exercises) for (const set of e.sets) if (typeof set.kg === "number") set.kg = Math.round((set.kg * 0.7) / 2.5) * 2.5;
  }
  return JSON.stringify(b);
}

const tile = (page: Page, name: string) => page.locator(".dash-tile", { has: page.getByRole("heading", { name }) }).locator(".dash-big");

test("two dates: either way round, a cleared box, kept through a reload, and keys typed into the boxes stay there", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await page.getByLabel("When").selectOption("custom");
  const from = page.locator("input[type=date]").first();
  const to = page.locator("input[type=date]").last();

  await from.fill("2026-03-01");
  await to.fill("2026-03-31");
  await expect(page).toHaveURL(/when=custom&from=2026-03-01&to=2026-03-31/);
  await expect(page.getByText("Sun, 1 Mar 2026 to Tue, 31 Mar 2026")).toBeVisible();
  await expect(tile(page, "Workouts")).toHaveText("12");

  // The end before the start is read the right way round
  await from.fill("2026-05-01");
  await to.fill("2026-03-01");
  await expect(page.getByText("Sun, 1 Mar 2026 to Fri, 1 May 2026")).toBeVisible();
  await expect(tile(page, "Workouts")).toHaveText("26");

  // A range with nothing in it says so
  await from.fill("2020-01-01");
  await to.fill("2020-12-31");
  await expect(tile(page, "Workouts")).toHaveText("0");
  await expect(page.getByText("No weigh-ins in this period")).toBeVisible();

  // A cleared start means everything up to the end
  await from.fill("2026-03-01");
  await to.fill("2026-03-31");
  await from.fill("");
  await expect(page.getByText("Everything to Tue, 31 Mar 2026")).toBeVisible();
  await expect(tile(page, "Workouts")).toHaveText("44");

  // Typing a view's number in a box doesn't switch views
  await from.fill("2026-03-01");
  await to.focus();
  await page.keyboard.press("3");
  await expect(page).toHaveURL(/#\/dashboard\/overview\?/);

  await page.reload();
  await expect(page.getByLabel("When")).toHaveValue("custom");
  await expect(from).toHaveValue("2026-03-01");
  await expect(to).toHaveValue("2026-03-31");
  await expect(tile(page, "Workouts")).toHaveText("12");

  // The search box takes digits too
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("/");
  await page.keyboard.type("5 sets");
  await expect(page.getByRole("searchbox")).toHaveValue("5 sets");
});

test("two people: Who shows only that person's training, and leaves the app's own person alone", async ({ page }) => {
  await samDemo(page);
  await restore(page, "alex.json", alexBackup(), "add");
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByLabel("Who")).toHaveValue("sam-demo");
  await expect(tile(page, "Workouts")).toHaveText("138");

  await page.getByLabel("Who").selectOption({ label: "Alex" });
  await expect(page).toHaveURL(/who=alex-test/);
  await expect(page.getByRole("heading", { name: "Alex's dashboard: Overview" })).toBeAttached();
  await expect(tile(page, "Workouts")).toHaveText("69");
  await page.keyboard.press("3");
  await expect(page.locator(".dash-table tbody tr")).toHaveCount(69);

  // Sam is still the one training on Today
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.locator(".you-bar")).toContainText("Sam");

  // Compare puts them side by side over the same dates
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await page.keyboard.press("7");
  await page.getByRole("combobox", { name: /with$/ }).selectOption({ label: "Alex" });
  await expect(page.locator(".dash-compare-table tbody tr").first()).toContainText(/138\s*69/);
});

test("the side panel: an edit and a delete reach the dashboard, and its width keeps within limits", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/dashboard/lifts?lift=deadlift&day=2026-12-02");
  const panel = page.getByRole("complementary", { name: "Details" });
  await expect(panel.getByRole("heading", { name: "Wednesday, 2 December 2026" })).toBeVisible();

  await panel.getByRole("button", { name: "Edit" }).click();
  await panel.locator("input").first().fill("112.5");
  await panel.getByRole("button", { name: "Save changes" }).click();
  await expect(panel).toContainText("112.5kg × 3, 110kg × 3");
  await expect(page.locator(".dash-sets li").first()).toContainText("112.5kg × 3, 110kg × 3, 110kg × 3");

  // Delete asks first, then the dashboard counts one fewer
  await page.goto("./#/dashboard/overview?day=2026-11-30");
  await expect(tile(page, "Workouts")).toHaveText("138");
  await panel.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("Mon, 30 Nov 2026");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(tile(page, "Workouts")).toHaveText("137");
  await expect(panel).toContainText("Nothing logged on this day.");

  // Dragged as far as it goes either way, it stops; double-click puts it back; arrow keys move it too
  const width = async () => Math.round((await panel.boundingBox())!.width);
  const separator = page.getByRole("separator", { name: /Side panel width/ });
  const start = await width();
  const drag = async (toX: number) => {
    const edge = (await separator.boundingBox())!;
    await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
    await page.mouse.down();
    await page.mouse.move(toX, edge.y + 200, { steps: 8 });
    await page.mouse.up();
  };
  await drag(5);
  const widest = await width();
  expect(widest).toBeGreaterThan(start);
  expect(widest).toBeLessThan(1440 * 0.7);
  await drag(1435);
  const narrowest = await width();
  expect(narrowest).toBeLessThan(start);
  expect(narrowest).toBeGreaterThanOrEqual(300);
  const edge = (await separator.boundingBox())!;
  await page.mouse.dblclick(edge.x + edge.width / 2, edge.y + 200);
  await expect.poll(width).toBe(start);
  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(width).toBeGreaterThan(start);
});

test("sessions: a note with a comma is one cell in the Excel file, and filters and search narrow what's saved", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/dashboard/sessions");
  const rows = page.locator(".dash-table tbody tr");
  await expect(rows).toHaveCount(138);
  await page.getByRole("radio", { name: "Ended early" }).click();
  await expect(rows).toHaveCount(9);
  await page.getByRole("radio", { name: "All" }).click();
  await page.getByRole("searchbox").fill("short on sleep");
  await expect(rows).toHaveCount(1);
  await expect(page).toHaveURL(/q=short\+on\+sleep/);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save for Excel (CSV)" }).click();
  const csv = readFileSync((await (await download).path())!, "utf8").trim().split("\r\n");
  expect(csv).toHaveLength(2);
  expect(csv[1]).toMatch(/^2026-10-09,"Session A · Squat, bench and rows",44,Amber,27,\d+,70,0,,[^,]*,"Short on sleep, kept it honest\."$/);

  await page.getByRole("searchbox").fill("zzzz");
  await expect(page.getByText("No sessions matching “zzzz” in this period.")).toBeVisible();
});

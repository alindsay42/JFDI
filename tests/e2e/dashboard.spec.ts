import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// A PC: a wide screen and a mouse
test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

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

test("on a PC the app opens on the dashboard: headline numbers, strength, and a session opened beside them", async ({ page }) => {
  await samDemo(page);
  await page.goto("./");
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await expect(page.locator(".dash-where")).toHaveText(/Demo: two-session strength/);
  const workouts = page.locator(".dash-tile", { has: page.getByRole("heading", { name: "Workouts" }) });
  await expect(workouts.locator(".dash-big")).toHaveText("138");
  await expect(page.locator(".dash-lift")).toHaveCount(4);

  await page.locator(".dash-latest button").first().click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await expect(panel.getByRole("heading", { name: "Wednesday, 2 December 2026" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Edit" })).toBeVisible();
  // Its left edge drags it wider, and it stays that width next time
  const before = (await panel.boundingBox())!.width;
  const edge = (await page.getByRole("separator", { name: /Side panel width/ }).boundingBox())!;
  await page.mouse.move(edge.x + 5, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge.x - 195, edge.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await panel.boundingBox())!.width)).toBe(Math.round(before + 200));
  await page.reload();
  await expect.poll(async () => Math.round((await panel.boundingBox())!.width)).toBe(Math.round(before + 200));
  await expect(page).toHaveURL(/day=2026-12-02/);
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
  await page.keyboard.press("3");
  const table = page.locator(".dash-table tbody tr");
  await expect(table).toHaveCount(138);

  // Search from anywhere with /
  await page.keyboard.press("/");
  await page.keyboard.type("bar speed");
  await expect(table).toHaveCount(1);
  await expect(table.first()).toContainText("Bar speed good on the top set.");
  await page.getByRole("searchbox").fill("");
  await page.getByRole("searchbox").blur();

  // Sort by weight lifted, heaviest first
  await page.getByRole("button", { name: /^Weight lifted/ }).click();
  await expect(page.getByRole("columnheader", { name: /Weight lifted/ })).toHaveAttribute("aria-sort", "descending");
  await expect(table.first()).toContainText("7,429 kg");

  // Only the Amber days, then j and Enter open the first
  await page.getByRole("radio", { name: "Amber days" }).click();
  await expect(table).toHaveCount(26);
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await page.keyboard.press("Escape");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save for Excel (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^jfdi-sessions-sam-demo-2025-12-08-to-\d{4}-\d\d-\d\d\.csv$/);
  const raw = readFileSync((await file.path())!, "utf8");
  // Starts with the UTF-8 marker, so Excel shows "·" and accents right
  expect(raw.startsWith("\uFEFF")).toBe(true);
  const csv = raw.slice(1);
  expect(csv.split("\r\n")[0]).toBe("Date,Workout,Programme week,Check-in,Sets done,Weight lifted (kg),Minutes,Swaps,Ended early,48-hour check,Notes");
  expect(csv.trim().split("\r\n")).toHaveLength(27);

  // The period and the filter are kept in the address, through a reload
  await page.getByLabel("When").selectOption("all");
  await expect(page).toHaveURL(/#\/dashboard\/sessions\?when=all&only=amber/);
  await page.reload();
  await expect(page.getByLabel("When")).toHaveValue("all");
  await expect(page.getByRole("radio", { name: "Amber days" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "All", exact: true }).click();
  await expect(table).toHaveCount(138);
});

test("strength: one switch for every chart, the lifts chosen remembered, and a calendar from a month to a year", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  const lifts = page.locator(".dash-lift");
  await expect(lifts).toHaveCount(4);
  await expect(lifts.first()).toContainText("Estimated max");
  await page.getByRole("radio", { name: "Heaviest set" }).click();
  await expect(lifts.first()).toContainText("Heaviest set");
  // Hovering a point describes only the measure shown
  await lifts.first().locator(".dash-hit").last().hover();
  await expect(page.locator(".dash-readout").first()).toContainText(/heaviest set \d/);
  await expect(page.locator(".dash-readout").first()).not.toContainText("estimated max");
  await expect(lifts.first().locator(".dash-crown")).toHaveCount(1);
  await expect(lifts.first()).toContainText("Block 1");

  await page.getByRole("checkbox", { name: "Romanian deadlift" }).uncheck();
  await expect(lifts).toHaveCount(3);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Heaviest set" })).toHaveAttribute("aria-checked", "true");
  await expect(lifts).toHaveCount(3);

  // The calendar: a month as weeks labelled by their Monday; a year as a grid, a week summed up on hover
  await page.getByRole("radio", { name: "Month", exact: true }).click();
  await expect(page.locator(".dash-week")).toHaveCount(5);
  await expect(page.locator(".dash-wc").first()).toHaveText(/^w\/c \d+ \w+$/);
  await page.getByRole("radio", { name: "Year" }).click();
  await page.locator(".dash-col").nth(30).hover();
  await expect(page.locator(".dash-card", { has: page.getByRole("heading", { name: "Calendar" }) }).locator(".dash-readout")).toContainText(/^Week beginning Monday, .*: \d+ workouts?/);

  // The calendar follows When: with March picked, it ends in March
  await page.evaluate(() => { location.hash = "#/dashboard/overview?when=custom&from=2026-03-01&to=2026-03-31"; });
  await page.getByRole("radio", { name: "Month", exact: true }).click();
  await expect(page.locator(".dash-wc").last()).toHaveText("w/c 30 Mar");
});

test("lifts: one in depth from the Overview, its bests for each number of reps, every set, and others compared", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await page.getByRole("button", { name: "Deadlift", exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\/lifts\?lift=deadlift/);
  await expect(page.getByRole("heading", { name: "Deadlift", level: 2, exact: true })).toBeVisible();
  await expect(page.getByLabel("Lift", { exact: true })).toHaveValue("deadlift");
  // New bests ringed in gold, the best of the period crowned
  await expect(page.locator(".dash-big-chart .dash-pb").first()).toBeVisible();
  await expect(page.locator(".dash-big-chart .dash-crown")).toHaveCount(1);

  const reps = page.locator(".dash-reps tbody tr");
  await expect(reps.first().locator("td").first()).toHaveText("1");
  await expect(reps.first()).toContainText(/\d+(\.\d)?kg/);
  const sets = page.locator(".dash-sets li");
  await expect(sets).toHaveCount(25);
  await page.getByRole("button", { name: /^Show all \d+$/ }).click();
  await expect(sets).toHaveCount(69);
  await sets.first().getByRole("button").click();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Compare two more, and weight lifted
  await page.getByLabel("Compare with").selectOption({ label: "Back squat" });
  await page.getByLabel("Compare with").selectOption({ label: "Romanian deadlift" });
  await expect(page.getByRole("heading", { name: "Lifts compared" })).toBeVisible();
  await expect(page.locator(".dash-big-chart polyline")).toHaveCount(3);
  await page.getByRole("radio", { name: "Weight lifted" }).click();
  await expect(page.locator(".dash-big-chart .dash-end").first()).toContainText(/\d kg$/);
  await page.getByRole("button", { name: "Stop comparing Back squat" }).click();
  await expect(page.locator(".dash-big-chart polyline")).toHaveCount(2);
  await expect(page).toHaveURL(/lift=deadlift%2Cromanian-deadlift/);
});

test("body and wellbeing, and the programme: bodyweight, weeks of check-ins and walks, the cycles and each block", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await page.keyboard.press("4");
  await expect(page.getByRole("heading", { name: "Bodyweight" })).toBeVisible();
  await page.locator(".dash-weigh").last().locator("..").hover();
  await expect(page.locator(".dash-readout").first()).toContainText(/7-day average \d/);
  await expect(page.getByRole("img", { name: /^Check-ins by week: \d+ Green, \d+ Amber and \d+ Red days$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Walking" })).toBeVisible();
  // A colour in a week's bar lists those days with what was written; the key lists them over the period
  await page.locator(".dash-seg[fill='#dc2626']").first().click();
  const red = page.getByRole("region", { name: "Red days" });
  await expect(red.getByRole("heading")).toContainText(/^Red days in the week beginning /);
  await expect(red.locator(".dash-notes-list li").first()).toBeVisible();
  await page.getByRole("button", { name: /^Amber \d+$/ }).click();
  await expect(page.getByRole("region", { name: "Amber days" }).getByRole("heading")).toContainText(/^Amber days with notes: \d+ of \d+ Amber days$/);
  await page.getByRole("region", { name: "Amber days" }).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Amber days" })).toHaveCount(0);

  await page.keyboard.press("5");
  await expect(page.getByRole("heading", { name: "Demo: two-session strength" })).toBeVisible();
  const timeline = page.getByRole("img", { name: /^Timeline: 3 phases, 5 blocks$/ });
  await expect(timeline).toBeVisible();
  await expect(timeline).toContainText("Foundation");
  await expect(timeline).toContainText("Block 5");
  await expect(page.locator(".dash-tl-week.is-deload").first()).toBeVisible();
  // No set days in this programme, so nothing planned a week
  await expect(page.getByText(/138 workouts done, [\d.]+ a week\./)).toBeVisible();
  const blocks = page.locator(".dash-blocks tbody tr");
  await expect(blocks).toHaveCount(5);
  await expect(blocks.last()).toContainText("Strength");
  await expect(blocks.last().locator(".dash-block-note.is-up").first()).toBeVisible();
  await blocks.first().click();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
});

test("balance and compare: kinds of movement, push against pull, and this block against another, then two people", async ({ page }) => {
  await samDemo(page);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Strength" })).toBeVisible();
  await page.keyboard.press("6");
  await expect(page.getByRole("heading", { name: "Kinds of movement, week by week" })).toBeVisible();
  await expect(page.locator(".dash-shares li")).toHaveCount(8);
  await expect(page.locator(".dash-ratio")).toContainText(/pull sets? for every push set/);
  await page.getByRole("radio", { name: "Weight lifted" }).click();
  await expect(page.locator(".dash-shares li").first()).toContainText(/kg/);

  // This block against the one before it
  await page.keyboard.press("7");
  await page.getByLabel("When").selectOption("block");
  const table = page.locator(".dash-compare-table");
  await expect(table).toContainText("This period");
  await expect(table).toContainText("The period before");
  await expect(table.locator("tbody tr").first()).toContainText("Workouts");
  await expect(table).toContainText("Deadlift, best estimated max");
  const vs = page.getByRole("combobox", { name: /with$/ });
  await vs.selectOption((await vs.locator("option", { hasText: "Block 4" }).getAttribute("value"))!);
  await expect(table).toContainText("Block 4");
  await expect(page).toHaveURL(/vs=block%3Ablock-4/);
  await expect(page.locator(".dash-overlay-a")).toHaveCount(1);
  await expect(page.locator(".dash-overlay-b")).toHaveCount(1);

  // Another person, over the same dates
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: /Change/ }).click();
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill("Diane");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Dashboard" }).click();
  await page.getByLabel("Who").selectOption({ label: "Sam (demo)" });
  await page.keyboard.press("7");
  await page.getByRole("combobox", { name: /with$/ }).selectOption({ label: "Diane" });
  await expect(table).toContainText("Diane");
  await expect(table.locator("tbody tr").first()).toContainText(/138\s*0/);
});

test("a search reaches back through the whole history, unless asked to keep to the period", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/dashboard/sessions?when=custom&from=2026-11-01&to=2026-11-30");
  const table = page.locator(".dash-table tbody tr");
  await expect(page.locator(".dash-count")).toContainText("11 sessions");
  // The note is from February, long before November
  await page.keyboard.press("/");
  await page.keyboard.type("bar speed");
  await expect(table).toHaveCount(1);
  await expect(table.first()).toContainText("13 Feb");
  await expect(page.locator(".dash-count")).toContainText("matching “bar speed” in all of the history");
  // Keep it to the period: nothing, and the address remembers
  await page.getByRole("checkbox", { name: "Only search this period" }).check();
  await expect(table).toHaveCount(0);
  await expect(page.getByText("No sessions matching “bar speed” in this period.")).toBeVisible();
  await expect(page).toHaveURL(/within=period/);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Only search this period" })).toBeChecked();
  await expect(table).toHaveCount(0);
  // With the search cleared, the table is the period again
  await page.getByRole("searchbox").fill("");
  await expect(page.getByRole("checkbox", { name: "Only search this period" })).toHaveCount(0);
  await expect(page.locator(".dash-count")).toContainText("11 sessions");
});

test("strength lines leave out deload weeks, though their sets are still listed", async ({ page }) => {
  await samDemo(page);
  // Back squat around February's deload: 5 normal sessions at 45 to 47.5 kg, and the deload at 27.5 kg
  await page.goto("./#/dashboard/lifts?when=custom&from=2026-01-26&to=2026-02-22&lift=back-squat");
  await expect(page.getByRole("heading", { name: "Back squat", level: 2, exact: true })).toBeVisible();
  await expect(page.locator(".dash-big-chart .dash-point")).toHaveCount(5);
  await expect(page.locator(".dash-readout")).toContainText("Deload weeks are left out of the lines.");
  await expect(page.locator(".dash-sets li")).toHaveCount(6);
  await expect(page.locator(".dash-sets")).toContainText("27.5");

  // The Overview's strength charts too
  await page.keyboard.press("1");
  const squat = page.locator(".dash-lift", { has: page.getByRole("button", { name: "Back squat", exact: true }) });
  await expect(squat.locator(".dash-point")).toHaveCount(5);
  await expect(squat.locator("figcaption")).toContainText("+3kg over the period");
  await expect(page.locator(".dash-readout").first()).toContainText("Deload weeks are left out of the lines.");
});

test("a period of only deload weeks says so, rather than that there's nothing to draw", async ({ page }) => {
  await samDemo(page);
  // 7 to 11 September 2026 is one of the demo's deload weeks
  await page.goto("./#/dashboard/lifts?when=custom&from=2026-09-07&to=2026-09-11&lift=back-squat");
  await expect(page.getByText("Only deload weeks in this period, which are left out of the lines. Its sets are listed below.")).toBeVisible();
  await expect(page.getByText(/isn't done for reps/)).toHaveCount(0);
  await expect(page.locator(".dash-sets li").first()).toBeVisible();

  await page.keyboard.press("1");
  await expect(page.getByText("Only deload weeks in this period, which are left out of the lines. Their sets are in each session.")).toBeVisible();

  // Against a year before, when there was nothing
  await page.goto("./#/dashboard/compare?when=custom&from=2026-09-07&to=2026-09-11&vs=lastYear");
  await expect(page.getByText("Only deload weeks in this period for this lift, which are left out of the lines.")).toBeVisible();
  await expect(page.getByText("Neither has this lift in the period.")).toHaveCount(0);
});

test.describe("on a screen 1920 wide", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test("the middle gets a second column of panels, back to one when the side panel opens", async ({ page }) => {
    await samDemo(page);
    await page.goto("./#/dashboard");
    const calendar = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Calendar" }) });
    const latest = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Latest sessions" }) });
    const strength = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Strength" }) });
    await expect(latest).toBeVisible();
    const side = async () => {
      const [c, l] = [(await calendar.boundingBox())!, (await latest.boundingBox())!];
      return l.x > c.x + c.width - 1 && Math.abs(l.y - c.y) < 2;
    };
    await expect.poll(side).toBe(true);
    // Strength keeps the full width, below them
    const [c, l, s] = [(await calendar.boundingBox())!, (await latest.boundingBox())!, (await strength.boundingBox())!];
    expect(s.width).toBeGreaterThan(c.width + l.width);
    expect(s.y).toBeGreaterThan(c.y);
    // Nothing scrolls sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);

    // Body and wellbeing: bodyweight beside the check-ins
    await page.keyboard.press("4");
    const bw = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
    const checks = page.locator(".dash-card", { has: page.locator("#checks-heading") });
    await expect.poll(async () => (await checks.boundingBox())!.x > (await bw.boundingBox())!.x + 100).toBe(true);

    // The side panel open: one column again
    await page.keyboard.press("1");
    await latest.locator(".dash-latest button").first().click();
    await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
    await expect.poll(async () => (await latest.boundingBox())!.y > (await calendar.boundingBox())!.y + 50).toBe(true);
  });

  test("a PC screen 1440 wide keeps one column", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await samDemo(page);
    await page.goto("./#/dashboard");
    const calendar = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Calendar" }) });
    const latest = page.locator(".dash-card", { has: page.getByRole("heading", { name: "Latest sessions" }) });
    await expect(latest).toBeVisible();
    expect((await latest.boundingBox())!.y).toBeGreaterThan((await calendar.boundingBox())!.y + 50);
  });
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

// Added by the PR 82 test round
test("old sessions a search turns up can be filtered, sorted, opened and saved, and typing in the box isn't a shortcut", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/dashboard/sessions?when=4w");
  const table = page.locator(".dash-table tbody tr");
  await page.keyboard.press("/");
  await page.keyboard.type("new belt");
  // Five sessions from February to September, all outside the last 4 weeks
  await expect(table).toHaveCount(5);
  await expect(table.first()).toContainText("30 Sept 2026");
  // Typing a view's number goes in the box
  await page.keyboard.type("3");
  await expect(page.getByRole("searchbox")).toHaveValue("new belt3");
  await expect(page).toHaveURL(/#\/dashboard\/sessions/);
  await page.getByRole("searchbox").fill("new belt");
  await expect(table).toHaveCount(5);
  await page.getByRole("button", { name: /^Date/ }).click();
  await expect(table.first()).toContainText("16 Feb 2026");
  // Save for Excel saves just these
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save for Excel (CSV)" }).click()]);
  const csv = readFileSync((await download.path())!, "utf8").trim().split("\n");
  expect(csv).toHaveLength(6);
  // Opened beside the table
  await table.first().click();
  await expect(page.getByRole("complementary", { name: "Details" }).getByRole("heading", { name: "Monday, 16 February 2026" })).toBeVisible();
});

test("compare: a block's line stops before its deload week", async ({ page }) => {
  await samDemo(page);
  // Block 5 so far against Block 4, which ends with the 7 to 11 September deload
  await page.goto("./#/dashboard/compare?when=custom&from=2026-09-14&to=2026-12-20&vs=block%3Ablock-4%402026-07-06");
  await expect(page.getByRole("combobox", { name: /with$/ })).toHaveValue(/block-4/);
  await expect(page.getByText("Lined up from the first day of each. Hover a point; click it to open the day. Deload weeks are left out.")).toBeVisible();
  // Block 4's deadlift line ends at 120 kg, not the deload's 50 kg
  await expect(page.getByText("Block 4 120kg")).toBeVisible();
  await expect(page.getByText("This period 122.2kg")).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";

// From the test thread for 0.41.0 (restores and imports ask first, say what goes, and can be undone).
// Household jobs, so on the home PC (a wide screen and a mouse), like data.spec.
const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };
test.use(PC);

const REBUILD_BACKUP = "tests/fixtures/rebuild-log-backup-sample.json";

async function addPerson(page: Page, name: string, colour: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

/** A backup holding only one own exercise, "Ab wheel rollout", counted as given */
function abWheelBackup(measure: string, implement: string) {
  const exercise = { id: "own-ab-wheel-rollout", name: "Ab wheel rollout", family: "own", measure, implement, pattern: "core", requires: [] };
  const backup = {
    format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-12-01T10:00:00Z", app: { version: "test" },
    profiles: [], programmes: [], logs: [], exercises: [exercise],
  };
  return { name: "ab-wheel.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) };
}

/** Adds what's missing from the file, and returns what the question said */
async function addWhatsMissing(page: Page, file: ReturnType<typeof abWheelBackup>): Promise<string> {
  await page.goto("./#/who");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(file);
  const choose = page.getByRole("dialog", { name: "Restore this backup?" });
  const said = await choose.innerText();
  await choose.getByRole("button", { name: "Add what's missing" }).click();
  await expect(choose).toBeHidden();
  return said;
}

/** Your exercises lists just these, by name (waiting for the list to catch up) */
async function expectOwnExercises(page: Page, names: string[]) {
  await page.goto("./#/exercises");
  await expect(page.getByRole("button", { name: "+ New exercise" })).toBeVisible();
  await expect.poll(async () => {
    const text = await page.locator("main").innerText();
    return text.split("\n").filter((l) => l.includes(" · ")).map((l) => (l.split(" · ")[0] ?? "").trim());
  }).toEqual(names);
}

test("adding the same backup again doesn't bring in a same-named exercise of its own a second time", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Alex", "Blue");
  // This device's own "Ab wheel rollout" counts time; the backup's counts weight and reps
  await addWhatsMissing(page, abWheelBackup("time", "band"));
  await expectOwnExercises(page, ["Ab wheel rollout"]);
  await addWhatsMissing(page, abWheelBackup("load", "other"));
  await expect(page.getByRole("status").first()).toContainText(`kept as "Ab wheel rollout (2)"`);
  await expectOwnExercises(page, ["Ab wheel rollout", "Ab wheel rollout (2)"]);

  // The same backup again: it's all here already, so nothing is added (0.41.0 adds "Ab wheel rollout (3)", and another each time)
  const said = await addWhatsMissing(page, abWheelBackup("load", "other"));
  expect(said).toContain("adds nothing, because everything in this backup is already here");
  await expectOwnExercises(page, ["Ab wheel rollout", "Ab wheel rollout (2)"]);
});

test("a same-named exercise of your own that counts the same way stays one exercise", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Alex", "Blue");
  await addWhatsMissing(page, abWheelBackup("load", "other"));
  // Once it shows under Your exercises: asked again straight away, the question can still count it as missing
  await expectOwnExercises(page, ["Ab wheel rollout"]);
  const said = await addWhatsMissing(page, abWheelBackup("load", "other"));
  expect(said).toContain("adds nothing");
  await expectOwnExercises(page, ["Ab wheel rollout"]);
});

test("Undo this import keeps what the person had logged before it", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Jamie", "Teal");
  // A weigh-in and a walk of Jamie's own first
  await page.getByRole("link", { name: "Progress" }).click();
  await page.getByRole("textbox", { name: "Bodyweight" }).fill("70");
  await page.getByRole("button", { name: "Save weigh-in" }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: "Log a walk" }).click();
  await page.getByRole("textbox", { name: /Walk/ }).or(page.getByRole("spinbutton", { name: /Walk/ })).first().fill("20");
  await page.getByRole("button", { name: "Log walk" }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByText("0 sessions, 1 day with a check-in or walk, 1 weigh-in.")).toBeVisible();

  await page.goto("./#/settings");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await page.getByRole("dialog", { name: "Import into Jamie's history?" }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("26 new sessions");

  await page.getByRole("button", { name: "Undo this import" }).click();
  const undo = page.getByRole("dialog", { name: "Undo the last import?" });
  // Only what the import brought is taken out; Jamie's own walk and weigh-in came before it, so nothing of theirs is listed
  await expect(undo).toContainText("It takes out what the import brought in: 26 sessions, 54 days of check-ins and walks and 9 weigh-ins");
  await expect(undo).toContainText("Nothing added since then would be removed");
  await undo.getByRole("button", { name: "Undo the import" }).click();
  await expect(page.getByText("Put everything back as it was before the import")).toBeVisible();

  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByText("0 sessions, 1 day with a check-in or walk, 1 weigh-in.")).toBeVisible();
});

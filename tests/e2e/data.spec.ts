import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const REBUILD_BACKUP = "tests/fixtures/rebuild-log-backup-sample.json";

// Backup, restore, import and removing people: household jobs, done on the home PC (a wide screen and a mouse).
// The tablet's side is at the end of the file.
const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };
const TABLET = { viewport: { width: 1000, height: 600 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
test.use(PC);

async function addPerson(page: Page, name: string, colour: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}


test("import Rebuild Log history, then again without doubling it", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await page.getByRole("dialog", { name: /^Import into / }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("26 new sessions, 54 days, 9 weigh-ins");

  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await page.getByRole("dialog", { name: /^Import into / }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("0 new sessions, 26 brought up to date as they'd changed");

  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByText("26 sessions, 54 days with a check-in or walk, 9 weigh-ins.")).toBeVisible();
  await expect(page.locator(".history-row")).toHaveCount(10);
  await page.getByRole("button", { name: "Show all 26" }).click();
  await expect(page.locator(".history-row")).toHaveCount(26);
});

test("back up on one tablet and restore on another", async ({ page, browser }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await page.getByRole("dialog", { name: /^Import into / }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("26 new sessions");
  await addPerson(page, "Diane", "Purple");
  await page.goto("./#/settings");
  await expect(page.getByText("Last backup: never")).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^jfdi-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();
  await expect(page.getByText("Last backup: never")).toBeHidden();

  // A fresh device: restore before adding anyone
  const other = await browser.newContext();
  const tablet = await other.newPage();
  await tablet.goto("./");
  await tablet.getByRole("link", { name: "Restore a backup instead" }).click();
  await tablet.getByTestId("Choose a backup to restore").setInputFiles(file);
  const dialog = tablet.getByRole("dialog", { name: "Restore this backup?" });
  await expect(dialog).toContainText("2 people (Andrew, Diane) and 26 sessions");
  await expect(dialog).toContainText("nothing will be lost");
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(tablet.getByRole("status")).toContainText("Restored the backup");

  await tablet.getByRole("link", { name: "Back" }).click();
  await tablet.getByRole("button", { name: "Andrew" }).click();
  await tablet.getByRole("link", { name: "Progress" }).click();
  await expect(tablet.getByText("26 sessions, 54 days")).toBeVisible();
  await other.close();
});

async function saveBackup(page: Page): Promise<string> {
  await page.goto("./#/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  return (await download.path())!;
}

async function people(page: Page): Promise<string[]> {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  const names: string[] = [];
  for (const n of ["Andrew", "Diane"]) if (await page.getByRole("button", { name: n, exact: true }).count()) names.push(n);
  return names;
}

test("restoring onto a device with data adds what's missing, replaces only once ticked, and can be undone", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await page.getByRole("dialog", { name: /^Import into / }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("26 new sessions");
  const andrewOnly = await saveBackup(page);
  await addPerson(page, "Diane", "Purple");
  const both = await saveBackup(page);

  // Diane removed by mistake: adding what's missing brings her back and touches nothing else
  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Remove Diane" }).click();
  await page.getByRole("dialog", { name: "Remove Diane?" }).getByRole("button", { name: "Remove Diane" }).click();
  // Gone once her Remove button is (reading straight away raced the removal, about 1 run in 4)
  await expect(page.getByRole("button", { name: "Remove Diane" })).toHaveCount(0);
  expect(await people(page)).toEqual(["Andrew"]);
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(both);
  const choose = page.getByRole("dialog", { name: "Restore this backup?" });
  await expect(choose).toContainText("keeps everything on this device and adds 1 person");
  await choose.getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 person from the backup");
  await expect(page.getByText(/Last restore: .* added what was missing/)).toBeVisible();
  expect(await people(page)).toEqual(["Andrew", "Diane"]);

  // An older backup: nothing to add, and replacing waits until the loss is acknowledged
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(andrewOnly);
  await expect(choose).toContainText("adds nothing, because everything in this backup is already here");
  await choose.getByRole("button", { name: "Replace everything…" }).click();
  const replace = page.getByRole("dialog", { name: "Replace everything on this device?" });
  await expect(replace).toContainText("they'd be removed: 1 person");
  await expect(replace).toContainText("People: Diane.");
  const go = replace.getByRole("button", { name: "Replace everything" });
  await expect(go).toBeDisabled();
  await replace.getByLabel("I understand these will be removed").check();
  await go.click();
  await expect(page.getByRole("status")).toContainText("Replaced everything with the backup");
  expect(await people(page)).toEqual(["Andrew"]);

  // Undo puts Diane back; undoing the undo takes her away again
  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Undo this restore" }).click();
  await page.getByRole("dialog", { name: "Undo the last restore?" }).getByRole("button", { name: "Undo the restore" }).click();
  await expect(page.getByRole("status")).toContainText("Put everything back as it was before the restore");
  expect(await people(page)).toEqual(["Andrew", "Diane"]);
  await page.goto("./#/settings");
  await expect(page.getByText(/Last restore: .* undid the restore of/)).toBeVisible();
  await page.getByRole("button", { name: "Undo this restore" }).click();
  const undo = page.getByRole("dialog", { name: "Undo the last restore?" });
  // This time Diane would go: she's what the undo brought back, so it says so, with nothing added since to tick for
  await expect(undo).toContainText("It takes out what the restore brought in: 1 person. People: Diane.");
  await expect(undo).toContainText("Nothing added since then would be removed");
  await undo.getByRole("button", { name: "Undo the restore" }).click();
  await expect(page.getByRole("status")).toContainText("Put everything back");
  expect(await people(page)).toEqual(["Andrew"]);
});

/** What's on the device, in short: who (with colour), and each session, check-in and weigh-in with where it came from */
async function onDevice(page: Page) {
  return page.evaluate(async () => {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.startsWith("jfdi"))!;
    const idb = await new Promise<IDBDatabase>((ok, fail) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = fail; });
    const all = (store: string) => new Promise<Record<string, unknown>[]>((ok) => {
      const r = idb.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => ok(r.result as Record<string, unknown>[]);
    });
    const [profiles, sessions, days, weighIns] = await Promise.all([all("profiles"), all("sessions"), all("days"), all("weighIns")]);
    idb.close();
    return {
      people: profiles.map((p) => `${p.name} ${p.colour}`).sort(),
      sessions: sessions.map((s) => s.notes as string).sort(),
      days: days.map((d) => `${d.date} ${d.notes}`).sort(),
      weighIns: weighIns.map((w) => `${w.profile} ${w.date} ${w.kg}kg`).sort(),
    };
  });
}

const RESTORE_TESTS = "test-copy/restore-tests";

test("the restore test files do what their README says", async ({ page }) => {
  const restore = async (file: string) => {
    await page.goto("./#/settings");
    await page.getByTestId("Choose a backup to restore").setInputFiles(`${RESTORE_TESTS}/${file}`);
    return page.getByRole("dialog", { name: /\?$/ });
  };

  // Step 1: an empty device simply restores
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles(`${RESTORE_TESTS}/1-andrew-start.json`);
  await page.getByRole("dialog", { name: "Restore this backup?" }).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
  const step1 = {
    people: ["Andrew #2563eb"],
    sessions: ["S1, from file 1", "S2, from file 1"],
    days: ["2026-12-01 Green, from file 1"],
    weighIns: ["andrew 2026-12-01 90kg"],
  };
  expect(await onDevice(page)).toEqual(step1);

  // Step 2: adding file 2 keeps file 1's S2, check-in, weigh-in and blue, and adds only the 5 December records
  let dialog = await restore("2-andrew-more.json");
  await expect(dialog).toContainText("adds 1 session, 1 day of check-ins and walks and 1 weigh-in");
  await dialog.getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 session");
  const step2 = {
    people: ["Andrew #2563eb"],
    sessions: ["S1, from file 1", "S2, from file 1", "S3, from file 2"],
    days: ["2026-12-01 Green, from file 1", "2026-12-05 Amber, from file 2"],
    weighIns: ["andrew 2026-12-01 90kg", "andrew 2026-12-05 89kg"],
  };
  expect(await onDevice(page)).toEqual(step2);

  // Step 3: adding file 3 brings in Diane with her own records
  dialog = await restore("3-diane.json");
  await expect(dialog).toContainText("adds 1 person, 1 session, 1 day of check-ins and walks and 1 weigh-in");
  await dialog.getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 person");
  const step3 = {
    people: ["Andrew #2563eb", "Diane #7c3aed"],
    sessions: ["D1, Diane's, from file 3", ...step2.sessions],
    days: ["2026-12-01 Green, from file 1", "2026-12-02 Green, Diane's, from file 3", "2026-12-05 Amber, from file 2"],
    weighIns: ["andrew 2026-12-01 90kg", "andrew 2026-12-05 89kg", "diane 2026-12-02 60kg"],
  };
  expect(await onDevice(page)).toEqual(step3);

  // Step 4: replacing with the older file 4 lists exactly what would go, and then leaves only file 4
  dialog = await restore("4-andrew-old.json");
  await expect(dialog).toContainText("adds nothing");
  await dialog.getByRole("button", { name: "Replace everything…" }).click();
  dialog = page.getByRole("dialog", { name: "Replace everything on this device?" });
  await expect(dialog).toContainText("The newest session here is Sat, 5 Dec 2026; the backup's newest is Tue, 1 Dec 2026.");
  await expect(dialog).toContainText("they'd be removed: 1 person, 3 sessions, 3 days of check-ins and walks and 2 weigh-ins. People: Diane.");
  await dialog.getByLabel("I understand these will be removed").check();
  await dialog.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByRole("status")).toContainText("Replaced everything");
  expect(await onDevice(page)).toEqual({
    people: ["Andrew #2563eb"],
    sessions: ["S1, from file 4"],
    days: [],
    weighIns: ["andrew 2026-12-01 90kg"],
  });

  // Step 5: undo puts back everything from step 3
  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Undo this restore" }).click();
  await page.getByRole("dialog", { name: "Undo the last restore?" }).getByRole("button", { name: "Undo the restore" }).click();
  await expect(page.getByRole("status")).toContainText("Put everything back");
  expect(await onDevice(page)).toEqual(step3);
});

test("Rebuild Log import asks whose history first, warns before doubling it into someone else, and can be undone", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await addPerson(page, "Diane", "Purple");
  await page.goto("./#/settings");
  await page.getByLabel("Whose history").selectOption({ label: "Andrew" });
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  const ask = page.getByRole("dialog", { name: "Import into Andrew's history?" });
  await expect(ask).toContainText("This Rebuild Log backup has 26 sessions");
  // Cancel brings in nothing
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  await ask.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("26 new sessions");

  // The same file into Diane: it says they're Andrew's, and waits for a tick
  await page.getByLabel("Whose history").selectOption({ label: "Diane" });
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(REBUILD_BACKUP);
  const diane = page.getByRole("dialog", { name: "Import into Diane's history?" });
  await expect(diane).toContainText("26 of these sessions are already in Andrew's history");
  await expect(diane.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
  await diane.getByLabel("Yes, import them into Diane's history too").check();
  await diane.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Imported into Diane's history: 26 new sessions");

  // Undo takes Diane's copy away
  await expect(page.getByText(/Last change: .* imported a Rebuild Log backup into Diane's history/)).toBeVisible();
  await page.getByRole("button", { name: "Undo this import" }).click();
  const undo = page.getByRole("dialog", { name: "Undo the last import?" });
  await expect(undo).toContainText("It takes out what the import brought in: 26 sessions, 54 days of check-ins and walks and 9 weigh-ins");
  await undo.getByRole("button", { name: "Undo the import" }).click();
  await expect(page.getByRole("region", { name: "Restore a backup" }).getByRole("status")).toContainText("Put everything back as it was before the import");
  await page.goto("./#/who");
  await page.getByRole("button", { name: "Diane", exact: true }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  await expect(page.getByText(/^Nothing logged yet/)).toBeVisible();
});

test("Replace everything names a workout under way", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  const empty = await saveBackup(page);
  // A workout started from a blank programme isn't possible, so one under way is put straight on the device
  await page.evaluate(async () => {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.startsWith("jfdi"))!;
    const idb = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); });
    await new Promise((ok) => {
      const tx = idb.transaction("sessions", "readwrite");
      tx.objectStore("sessions").put({
        profile: "andrew", id: "2026-12-15-a", date: "2026-12-15", startedAt: "2026-12-15T10:00:00Z", finishedAt: null, status: "active",
        programme: null, session: { id: "a", name: "Session A" }, readiness: null, exercises: [], endedEarly: null, check48h: null,
      });
      tx.oncomplete = ok;
    });
    idb.close();
  });
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(empty);
  await page.getByRole("dialog", { name: "Restore this backup?" }).getByRole("button", { name: "Replace everything…" }).click();
  const replace = page.getByRole("dialog", { name: "Replace everything on this device?" });
  await expect(replace).toContainText("so they'd be removed: 1 session");
  await expect(replace).toContainText("That includes a workout under way: Andrew's Session A.");
});

test("Add what's missing keeps a different exercise with the same name apart, under a name of its own", async ({ page }) => {
  const own = (measure: string, implement: string) => ({
    id: "own-ab-wheel-rollout", name: "Ab wheel rollout", family: "own", measure, implement, pattern: "core", requires: [],
  });
  const file = (exercises: unknown[]) => ({
    name: "b.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "jfdi-backup", formatVersion: 2, exportedAt: "2026-12-01T10:00:00Z", app: { version: "test" }, profiles: [], programmes: [], logs: [], exercises })),
  });
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(file([own("time", "band")]));
  await page.getByRole("dialog", { name: "Restore this backup?" }).getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 own exercise");

  // Another device's "Ab wheel rollout" counts weight and reps: it's kept, apart, as "Ab wheel rollout (2)"
  await page.getByTestId("Choose a backup to restore").setInputFiles(file([own("load", "other")]));
  await page.getByRole("dialog", { name: "Restore this backup?" }).getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 own exercise");
  await expect(page.getByRole("status")).toContainText(`The backup's "Ab wheel rollout" is a different exercise from the one here, so it's kept as "Ab wheel rollout (2)".`);
  await page.goto("./#/exercises");
  await expect(page.locator("main")).toContainText("Ab wheel rollout (2)");
});

test("files that aren't the right kind are explained", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(REBUILD_BACKUP);
  await expect(page.getByRole("alert")).toContainText("This is a Rebuild Log backup. Use Import from Rebuild Log instead.");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("alert").last()).toContainText("This isn't a Rebuild Log backup");
});

test("remove a person, after confirming", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await addPerson(page, "Test", "Teal");
  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Remove Test" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove Test?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Remove Test" }).click();
  await dialog.getByRole("button", { name: "Remove Test" }).click();
  await expect(page.getByText("Who's training?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Test" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Andrew" })).toBeVisible();
});

test("on the PC, a gym can be removed, sending anyone there back home", async ({ page }) => {
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await page.getByRole("link", { name: "Gyms and equipment" }).click();
  await page.getByRole("button", { name: "+ Add a gym" }).click();
  await page.getByLabel("New gym name").fill("Hotel");
  await page.getByRole("button", { name: "Add gym" }).click();
  await expect(page.getByRole("link", { name: "Hotel" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Remove this gym" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("link", { name: "Hotel" })).toHaveCount(0);
});

test("on the PC there's no Share, even where the browser could", async ({ page }) => {
  await page.addInitScript(() => Object.assign(navigator, { canShare: () => true, share: async () => undefined }));
  await page.goto("./");
  await addPerson(page, "Andrew", "Blue");
  await page.goto("./#/settings");
  await expect(page.getByRole("button", { name: "Save a backup" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share a backup…" })).toHaveCount(0);
});

test.describe("on a tablet", () => {
  test.use(TABLET);

  test("Settings has your name, colour, this device and the gyms, but household changes are left to the PC", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await addPerson(page, "Diane", "Purple");
    await page.getByRole("link", { name: "Settings" }).click();
    for (const h of ["You", "This device", "Household", "About"]) await expect(page.getByRole("heading", { name: h, level: 2 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save a backup" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Gyms and equipment" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
    await expect(page.getByTestId("Choose a backup to restore")).toHaveCount(0);
    await expect(page.getByTestId("Choose a Rebuild Log backup")).toHaveCount(0);
    await expect(page.getByText("so they're on the home PC")).toBeVisible();
  });

  test("where the device can share files, a backup can go straight to another app", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { shared: string[]; cancelNext: boolean };
      w.shared = [];
      w.cancelNext = false;
      Object.assign(navigator, {
        canShare: () => true,
        share: async ({ files }: { files: File[] }) => {
          if (w.cancelNext) { w.cancelNext = false; throw new DOMException("Cancelled", "AbortError"); }
          w.shared.push(`${files[0]!.name} ${await files[0]!.text()}`);
        },
      });
    });
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await page.goto("./#/settings");
    await expect(page.getByText("Last backup: never")).toBeVisible();
    // Cancelled in the share sheet: nothing happens
    await page.evaluate(() => { (window as unknown as { cancelNext: boolean }).cancelNext = true; });
    await page.getByRole("button", { name: "Share a backup…" }).click();
    await expect(page.getByText("Last backup: never")).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
    // Shared: the whole backup, as a file
    await page.getByRole("button", { name: "Share a backup…" }).click();
    await expect(page.getByRole("status")).toContainText("Shared jfdi-backup-");
    const shared = await page.evaluate(() => (window as unknown as { shared: string[] }).shared);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatch(/^jfdi-backup-.*\.json \{/);
    expect(shared[0]).toContain('"name": "Andrew"');
    await expect(page.getByText("Last backup: never")).toHaveCount(0);
  });

  test("on a touch screen: a tap chooses, a quick swipe doesn't move anyone, and hold-then-drag does", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await addPerson(page, "Brodie", "Green");
    await addPerson(page, "Diane", "Purple");
    await page.goto("./#/who");
    const names = page.locator(".people .person-name");
    await expect(names).toHaveText(["Andrew", "Brodie", "Diane", "Add person"]);
    const centre = async (name: string) => {
      const b = (await page.getByRole("button", { name: new RegExp(name) }).boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    // A finger's pointer events, as the tablet sends them
    const touch = (type: string, at: { x: number; y: number }, on?: string) => page.evaluate(([type, x, y, on]) => {
      const init = { pointerType: "touch", pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true };
      const target = on ? [...document.querySelectorAll(".people .person")].find((b) => b.textContent?.includes(on as string))! : window;
      target.dispatchEvent(new PointerEvent(type as string, init));
    }, [type, at.x, at.y, on] as const);

    // A quick swipe across: no drag
    const diane = await centre("Diane"), andrew = await centre("Andrew");
    await touch("pointerdown", diane, "Diane");
    await touch("pointermove", { x: diane.x - 40, y: diane.y }, undefined);
    await touch("pointermove", andrew, undefined);
    await touch("pointerup", andrew, undefined);
    await expect(names).toHaveText(["Andrew", "Brodie", "Diane", "Add person"]);

    // Held first, then dragged over Andrew: Diane moves to the front
    await touch("pointerdown", diane, "Diane");
    await page.waitForTimeout(500);
    await expect(page.locator(".people .is-dragging")).toContainText("Diane");
    await touch("pointermove", { x: andrew.x + 5, y: andrew.y }, undefined);
    await touch("pointermove", andrew, undefined);
    await touch("pointerup", andrew, undefined);
    await expect(names).toHaveText(["Diane", "Andrew", "Brodie", "Add person"]);

    // A tap still chooses
    await page.getByRole("button", { name: /Brodie/ }).tap();
    await expect(page.locator(".you-bar")).toContainText("Brodie");
  });

  test("without sharing, there's just Save", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await page.goto("./#/settings");
    await expect(page.getByRole("button", { name: "Save a backup" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Share a backup…" })).toHaveCount(0);
  });

  test("a restore made on a tablet can still be undone after reopening the app, and says what it would remove", async ({ page }) => {
    // A day after the demo's last weigh-in, so today's is a new one
    await page.clock.install({ time: new Date("2027-02-01T10:00:00") });
    await page.goto("./");
    await page.getByRole("link", { name: "Restore a backup instead" }).click();
    await page.getByTestId("Choose a backup to restore").setInputFiles({ name: "demo.json", mimeType: "application/json", buffer: readFileSync("test-copy/demo.json") });
    await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Restored");
    // With data on it now, the tablet doesn't offer another restore
    await expect(page.getByTestId("Choose a backup to restore")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo this restore" })).toBeVisible();

    // The app is closed and opened again: Undo is still there
    await page.reload();
    await page.goto("./#/settings");
    await expect(page.getByTestId("Choose a backup to restore")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo this restore" }).click();
    const undo = page.getByRole("dialog", { name: "Undo the last restore?" });
    // What the restore brought is said apart from anything added since, and needs no tick
    await expect(undo).toContainText("It takes out what the restore brought in: 1 person, 1 programme, 138 sessions");
    await expect(undo).toContainText("People: Sam (demo).");
    await expect(undo).toContainText("Nothing added since then would be removed");
    await expect(undo.getByLabel("I understand these will be removed")).toHaveCount(0);
    await undo.getByRole("button", { name: "Cancel" }).click();

    // A weigh-in logged since is named on its own, and needs a tick
    await page.goto("./#/who");
    await page.getByRole("button", { name: "Sam (demo)" }).click();
    await page.getByRole("link", { name: "Progress" }).click();
    const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
    await bw.getByRole("textbox", { name: "Bodyweight" }).fill("76.2");
    await bw.getByRole("button", { name: "Save weigh-in" }).click();
    await expect(bw.locator(".lift-summary")).toContainText("76.2kg");
    await page.goto("./#/settings");
    await page.getByRole("button", { name: "Undo this restore" }).click();
    await expect(undo).toContainText("It takes out what the restore brought in: 1 person, 1 programme, 138 sessions");
    await expect(undo).toContainText("These were added on this device since the restore, so they'd be removed: 1 weigh-in.");
    await expect(undo.getByRole("button", { name: "Undo the restore" })).toBeDisabled();
    await undo.getByLabel("I understand these will be removed").check();
    await undo.getByRole("button", { name: "Undo the restore" }).click();
    // Empty again, as before the restore (Sam, who was chosen, has gone), so a restore is offered again
    await expect(page.getByTestId("Choose a backup to restore")).toHaveCount(1);
  });

  test("an empty tablet can still restore", async ({ page }) => {
    await page.goto("./");
    await page.getByRole("link", { name: "Restore a backup instead" }).click();
    await expect(page.getByTestId("Choose a backup to restore")).toHaveCount(1);
    await expect(page.getByTestId("Choose a Rebuild Log backup")).toHaveCount(0);
  });

  test("rename yourself and change your colour, showing who has the others", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await addPerson(page, "Diane", "Purple");
    await page.goto("./#/settings");
    const name = page.locator("form", { has: page.getByRole("heading", { name: "Name" }) });
    await expect(name.getByRole("button", { name: "Rename" })).toBeDisabled();
    await name.getByRole("textbox").fill("Di");
    await name.getByRole("button", { name: "Rename" }).click();
    await expect(page.locator(".you-bar")).toContainText("Di");
    await expect(name.getByRole("status")).toContainText("Renamed");

    const colours = page.getByRole("region", { name: "Colour" });
    await expect(colours.getByRole("radio", { name: "Purple" })).toBeChecked();
    await expect(colours.getByRole("radio", { name: /^Blue\W+Andrew$/ })).toBeVisible();
    await colours.getByRole("radio", { name: "Teal" }).check();
    await expect(colours.getByRole("radio", { name: "Teal" })).toBeChecked();
    expect((await onDevice(page)).people).toEqual(["Andrew #2563eb", "Di #0d9488"]);
    await expect(page.locator(".screen.you")).toHaveAttribute("style", /--you-light: #0d9488/);
  });

  test("a picture is framed, shows instead of the initial, and can be removed", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await page.goto("./#/settings");
    const badge = page.locator(".you-bar .person-initial");
    await expect(badge).toHaveText("A");
    // Choosing one, then thinking better of it, changes nothing
    await page.getByTestId("Choose a picture").setInputFiles("tests/fixtures/photo.jpg");
    const view = page.getByRole("img", { name: "The part of the picture to keep" });
    await expect(view).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(badge).toHaveText("A");

    // Zoomed in and moved: what's kept is that part
    await page.getByTestId("Choose a picture").setInputFiles("tests/fixtures/photo.jpg");
    await page.getByLabel("Zoom").fill("2");
    const box = (await view.boundingBox())!;
    await page.mouse.move(box.x + 120, box.y + 120);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 160, { steps: 4 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Use this picture" }).click();
    await expect(page.locator(".you-bar img.person-photo")).toBeVisible();
    await expect(view).toHaveCount(0);
    const framed = (await page.locator(".you-bar img.person-photo").getAttribute("src"))!;
    // Used straight away instead, it's the middle: a different picture
    await page.getByTestId("Choose a picture").setInputFiles("tests/fixtures/photo.jpg");
    await page.getByRole("button", { name: "Use this picture" }).click();
    await expect(page.locator(".you-bar img.person-photo")).not.toHaveAttribute("src", framed);
    const photo = (await page.locator(".you-bar img.person-photo").getAttribute("src"))!;
    expect(photo).toMatch(/^data:image\/(webp|jpeg);base64,/);
    expect(photo.length).toBeLessThan(60_000);
    expect(await page.locator(".you-bar img.person-photo").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([256, 256]);
    await expect(page.getByRole("button", { name: "Change picture" })).toBeVisible();

    // On Who's training too
    await page.goto("./#/who");
    await expect(page.locator(".who img.person-photo")).toHaveCount(1);

    await page.goto("./#/settings");
    await page.getByRole("button", { name: "Remove picture" }).click();
    await expect(badge).toHaveText("A");
    await expect(page.locator("img.person-photo")).toHaveCount(0);

    // Something that isn't a picture is explained
    await page.getByTestId("Choose a picture").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") });
    await expect(page.getByRole("alert")).toContainText("couldn't be read as a picture");
  });

  test("people can be dragged into order on Who's training, and keep it", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await addPerson(page, "Brodie", "Green");
    await addPerson(page, "Diane", "Purple");
    await page.goto("./#/who");
    const names = page.locator(".people .person-name");
    await expect(names).toHaveText(["Andrew", "Brodie", "Diane", "Add person"]);
    await expect(page.getByText("Drag a person to change the order")).toBeVisible();

    // Diane dragged to the front; letting go doesn't choose her
    const from = (await page.getByRole("button", { name: /Diane/ }).boundingBox())!;
    const to = (await page.getByRole("button", { name: /Andrew/ }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(names).toHaveText(["Diane", "Andrew", "Brodie", "Add person"]);
    await expect(page.locator(".who")).toBeVisible();

    // With the keyboard: Shift and an arrow
    await page.getByRole("button", { name: /Brodie/ }).focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(names).toHaveText(["Diane", "Brodie", "Andrew", "Add person"]);

    // Kept on the device (once saved), so after a reload, and in the dashboard's list of people
    await expect.poll(() => page.evaluate(async () => {
      const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.startsWith("jfdi"))!;
      const idb = await new Promise<IDBDatabase>((ok, fail) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = fail; });
      const row = await new Promise<{ value?: string[] } | undefined>((ok) => { const r = idb.transaction("settings").objectStore("settings").get("peopleOrder"); r.onsuccess = () => ok(r.result); });
      idb.close();
      return row?.value?.join();
    })).toBe("diane,brodie,andrew");
    await page.reload();
    await expect(names).toHaveText(["Diane", "Brodie", "Andrew", "Add person"]);
    await page.getByRole("button", { name: /Andrew/ }).click();
    await expect(page.locator(".you-bar")).toContainText("Andrew");
    await page.goto("./#/dashboard");
    await expect(page.getByLabel("Who").locator("option")).toHaveText(["Diane", "Brodie", "Andrew"]);
  });

  test("changing a gym's kit says who else it affects", async ({ page }) => {
    await page.goto("./");
    await addPerson(page, "Andrew", "Blue");
    await addPerson(page, "Diane", "Purple");
    await page.goto("./#/equipment");
    await expect(page.getByRole("note")).toContainText("Andrew also trains at Home gym.");
    await expect(page.getByRole("note")).toContainText("changes their targets too");
  });
});

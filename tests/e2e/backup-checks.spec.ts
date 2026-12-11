import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// From the whole-app test of backup, restore and import (chunk 1, 11 December 2026).
// The scenarios here weren't covered by data.spec.ts. Restoring is a household job, so most run at PC size.
const PC = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 };
const TABLET = { viewport: { width: 1000, height: 600 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
test.use(PC);

const RESTORE_TESTS = "test-copy/restore-tests";
const DEMO = "test-copy/demo.json";

async function addPerson(page: Page, name: string, colour: string) {
  await page.goto("./#/who");
  await page.locator(".who").waitFor();
  if (!(await page.getByLabel("Name").isVisible())) await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: colour }).check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".you-bar")).toContainText(name);
}

/** On an empty device: Restore a backup instead, then Restore */
async function restoreOntoEmpty(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto("./");
  await page.getByRole("link", { name: "Restore a backup instead" }).click();
  await page.getByTestId("Choose a backup to restore").setInputFiles(file);
  const dialog = page.getByRole("dialog", { name: "Restore this backup?" });
  await expect(dialog).toContainText("nothing will be lost");
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Restored");
}

async function saveBackup(page: Page): Promise<string> {
  await page.goto("./#/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  return (await download.path())!;
}

/** How many of each thing the device holds, and who */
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
    return { people: profiles.map((p) => p.name as string).sort(), sessions: sessions.length, days: days.length, weighIns: weighIns.length };
  });
}

async function weighIn(page: Page, kg: string) {
  await page.getByRole("link", { name: "Progress" }).click();
  const bw = page.locator(".card", { has: page.getByRole("heading", { name: "Bodyweight" }) });
  await bw.getByRole("textbox", { name: "Bodyweight" }).fill(kg);
  const saved = await bw.getByRole("button", { name: /^Delete weigh-in/ }).count();
  await bw.getByRole("button", { name: "Save weigh-in" }).click();
  await expect(bw.getByRole("button", { name: /^Delete weigh-in/ })).toHaveCount(saved + 1);
}

const file = (name: string, text: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });

test("a backup that can't be used is explained, and nothing on the device changes", async ({ page }) => {
  await restoreOntoEmpty(page, `${RESTORE_TESTS}/1-andrew-start.json`);
  const before = await onDevice(page);
  const good = readFileSync(`${RESTORE_TESTS}/3-diane.json`, "utf8");
  const tries: Array<[ReturnType<typeof file>, string]> = [
    [file("empty.json", ""), "This file isn't a backup: it can't be read as JSON."],
    [file("cut-off.json", good.slice(0, 400)), "This file isn't a backup: it can't be read as JSON."],
    [{ name: "photo.jpg", mimeType: "image/jpeg", buffer: readFileSync("tests/fixtures/photo.jpg") }, "This file isn't a backup"],
    [file("list.json", "[]"), "This file isn't a J.F.D.I. backup."],
    [file("newer.json", JSON.stringify({ ...JSON.parse(good), formatVersion: 99 })), "nothing was restored"],
    [file("orphan.json", JSON.stringify({ ...JSON.parse(good), logs: [{ ...JSON.parse(good).logs[0], profile: "nobody" }] })), "nothing was restored"],
  ];
  for (const [f, says] of tries) {
    await page.goto("./#/settings");
    await page.getByTestId("Choose a backup to restore").setInputFiles(f);
    await expect(page.getByRole("alert")).toContainText(says);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  // A J.F.D.I. backup chosen for Import from Rebuild Log
  await page.goto("./#/settings");
  await page.getByTestId("Choose a Rebuild Log backup").setInputFiles(`${RESTORE_TESTS}/3-diane.json`);
  await expect(page.getByRole("alert").last()).toContainText("This is a J.F.D.I. backup. Use Restore instead.");
  expect(await onDevice(page)).toEqual(before);
});

test("cancelling or closing any restore dialog changes nothing, and unticking greys Replace again", async ({ page }) => {
  await restoreOntoEmpty(page, `${RESTORE_TESTS}/1-andrew-start.json`);
  const before = await onDevice(page);
  const choose = async () => {
    await page.goto("./#/settings");
    await page.getByTestId("Choose a backup to restore").setInputFiles(`${RESTORE_TESTS}/3-diane.json`);
    return page.getByRole("dialog", { name: "Restore this backup?" });
  };

  await (await choose()).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await choose();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await (await choose()).getByRole("button", { name: "Replace everything…" }).click();
  const replace = page.getByRole("dialog", { name: "Replace everything on this device?" });
  const go = replace.getByRole("button", { name: "Replace everything" });
  const tick = replace.getByLabel("I understand these will be removed");
  await expect(go).toBeDisabled();
  await tick.check();
  await expect(go).toBeEnabled();
  await tick.uncheck();
  await expect(go).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await onDevice(page)).toEqual(before);
});

test("undoing a restore warns that later changes go too, and takes them", async ({ page }) => {
  await restoreOntoEmpty(page, `${RESTORE_TESTS}/1-andrew-start.json`);
  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(`${RESTORE_TESTS}/3-diane.json`);
  await page.getByRole("dialog", { name: "Restore this backup?" }).getByRole("button", { name: "Add what's missing" }).click();
  await expect(page.getByRole("status")).toContainText("Added 1 person");

  // A weigh-in after the restore
  await page.goto("./#/who");
  await page.getByRole("button", { name: "Andrew", exact: true }).click();
  await weighIn(page, "88.8");
  expect((await onDevice(page)).weighIns).toBe(3);

  await page.goto("./#/settings");
  await page.getByRole("button", { name: "Undo this restore" }).click();
  const undo = page.getByRole("dialog", { name: "Undo the last restore?" });
  await expect(undo).toContainText("Anything changed on this device since then goes back too.");
  await undo.getByRole("button", { name: "Undo the restore" }).click();
  await expect(page.getByRole("status")).toContainText("Put everything back");
  expect(await onDevice(page)).toEqual({ people: ["Andrew"], sessions: 2, days: 1, weighIns: 1 });
});

test("names with accents, emoji and symbols, and a picture, come through a backup and restore", async ({ page, browser }) => {
  await page.goto("./");
  const odd = "Zoë O'Brien 🏋️ <b>x</b> & Co";
  await addPerson(page, odd, "Teal");
  await page.goto("./#/settings");
  await page.getByTestId("Choose a picture").setInputFiles("tests/fixtures/photo.jpg");
  await page.getByRole("button", { name: "Use this picture" }).click();
  const photo = (await page.locator(".you-bar img.person-photo").getAttribute("src"))!;
  const backup = await saveBackup(page);

  const other = await browser.newContext(PC);
  const pc = await other.newPage();
  await pc.goto("./");
  await pc.getByRole("link", { name: "Restore a backup instead" }).click();
  await pc.getByTestId("Choose a backup to restore").setInputFiles(backup);
  const dialog = pc.getByRole("dialog", { name: "Restore this backup?" });
  await expect(dialog).toContainText(`1 person (${odd})`);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();
  await pc.goto("./#/who");
  await pc.getByRole("button", { name: odd }).click();
  await expect(pc.locator(".you-bar")).toContainText(odd);
  await expect(pc.locator(".you-bar img.person-photo")).toHaveAttribute("src", photo);
  await other.close();
});

test("a history the size of 2019 to 2026 restores, adds nothing a second time, and saves back whole", async ({ page }) => {
  test.slow();
  // Made from the demo: Alex trains four times a week from January 2019, Robin and Jamie join later
  const demo = JSON.parse(readFileSync(DEMO, "utf8"));
  const template = demo.logs[0].sessions as Array<Record<string, unknown>>;
  const person = (id: string, name: string, colour: string, from: string) => {
    const sessions: unknown[] = [], days: unknown[] = [], bodyweight: unknown[] = [];
    let i = 0;
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date("2026-12-06T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10);
      const weekday = d.getUTCDay();
      if ([1, 3, 5, 6].includes(weekday)) {
        const s = structuredClone(template[i % template.length]!);
        i++;
        delete s.check48h;
        Object.assign(s, { id: `${date}-${i}`, date, startedAt: `${date}T12:15:00.000Z`, finishedAt: `${date}T13:20:00.000Z` });
        sessions.push(s);
      } else days.push({ date, activities: [{ exercise: "walk", minutes: 45 }], readiness: "green" });
      if (weekday === 0) bodyweight.push({ date, kg: 80 + (i % 20) / 10, fasted: true });
    }
    return {
      profile: { ...demo.profiles[0], id, name, colour },
      log: { format: "jfdi-log", formatVersion: 2, profile: id, sessions, days, bodyweight },
    };
  };
  const people = [person("alex", "Alex", "#2563eb", "2019-01-07"), person("robin", "Robin", "#9333ea", "2025-06-02"), person("jamie", "Jamie", "#16a34a", "2026-03-02")];
  const big = { ...demo, profiles: people.map((p) => p.profile), logs: people.map((p) => p.log) };
  const counts = (logs: typeof big.logs) => ({
    sessions: logs.reduce((n: number, l: { sessions: unknown[] }) => n + l.sessions.length, 0),
    days: logs.reduce((n: number, l: { days: unknown[] }) => n + l.days.length, 0),
    weighIns: logs.reduce((n: number, l: { bodyweight: unknown[] }) => n + l.bodyweight.length, 0),
  });
  const expected = { people: ["Alex", "Jamie", "Robin"], ...counts(big.logs) };
  expect(expected.sessions).toBeGreaterThan(1900);
  const bigFile = file("big.json", JSON.stringify(big));

  await restoreOntoEmpty(page, bigFile);
  expect(await onDevice(page)).toEqual(expected);

  await page.goto("./#/settings");
  await page.getByTestId("Choose a backup to restore").setInputFiles(bigFile);
  await expect(page.getByRole("dialog", { name: "Restore this backup?" })).toContainText("adds nothing, because everything in this backup is already here");
  await page.keyboard.press("Escape");

  const saved = JSON.parse(readFileSync(await saveBackup(page), "utf8"));
  expect({ people: saved.profiles.map((p: { name: string }) => p.name).sort(), ...counts(saved.logs) }).toEqual(expected);
});

test.describe("the backup reminder", () => {
  test.use(TABLET);

  test("shows until a backup is saved, and comes back after a while once something new is logged", async ({ page }) => {
    const start = new Date("2026-12-11T09:00:00Z").getTime();
    const day = 24 * 60 * 60 * 1000;
    await page.clock.install({ time: start });
    const reminder = page.getByText("It's been a while since the last backup.");
    const whoAt = async (days: number) => {
      await page.clock.setSystemTime(start + days * day);
      await page.goto("./#/who");
      await page.reload();
      await page.locator(".who").waitFor();
    };

    await page.goto("./");
    await addPerson(page, "Alex", "Blue");
    await whoAt(0);
    await expect(reminder).toBeVisible();
    await saveBackup(page);
    await whoAt(0);
    await expect(reminder).toBeHidden();

    // Something new: not straight away, but after a while
    await page.getByRole("button", { name: "Alex", exact: true }).click();
    await weighIn(page, "80.5");
    await whoAt(3);
    await expect(reminder).toBeHidden();
    await whoAt(14);
    await expect(reminder).toBeVisible();

    // Saved again with nothing new since: no reminder, however long it's been
    await saveBackup(page);
    await whoAt(90);
    await expect(reminder).toBeHidden();
  });
});

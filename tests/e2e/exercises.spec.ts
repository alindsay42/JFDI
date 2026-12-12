import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Your exercises (whole-app test, chunk 9): names, Like, Needs, rounding, and what stays once used.

/** Sam's demo: a home gym with a bar, plates from 1.25kg to 20kg (2 of each), dumbbells, a rack, a bench and a pull-up bar. */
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

type NewExercise = { name: string; movement: string; counts?: string; doneWith?: string; like?: string; two?: boolean; needs?: string[] };

async function addExercise(page: Page, ex: NewExercise) {
  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  await form.getByLabel("Exercise name").fill(ex.name);
  await form.getByLabel("Movement").selectOption({ label: ex.movement });
  if (ex.like) await form.getByLabel("Like").selectOption({ label: ex.like });
  if (ex.counts) await form.getByLabel("What it counts").selectOption({ label: ex.counts });
  if (ex.doneWith) await form.getByLabel("Done with").selectOption({ label: ex.doneWith });
  if (ex.two) await form.getByRole("checkbox", { name: "Two at once, so the weight is for each" }).check();
  for (const kit of ex.needs ?? []) await form.getByRole("checkbox", { name: kit }).check();
  await form.getByRole("button", { name: "Add exercise" }).click();
  await expect(page.locator(".kit-row", { hasText: ex.name })).toBeVisible();
}

/** A new programme with one workout of these exercises (and weights where given), saved and used by the current person. */
async function useProgramme(page: Page, name: string, exercises: [string, string?][]) {
  await page.getByRole("link", { name: "Programme", exact: true }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: /Day 1/ }).click();
  const all = page.getByRole("listbox", { name: "All exercises" });
  const chosen = page.getByRole("listbox", { name: "In this workout" });
  for (const [ex] of exercises) {
    await page.getByLabel("Search exercises").fill(ex);
    await all.getByRole("option", { name: ex, exact: true }).click();
    await page.getByRole("button", { name: "Add highlighted" }).click();
    await expect(chosen.getByRole("option", { name: ex, exact: true })).toBeVisible();
  }
  for (const [ex, kg] of exercises) if (kg) await page.getByLabel(`${ex} weight`, { exact: true }).fill(kg);
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.getByRole("button", { name: "Use this programme" }).click();
  await expect(page.getByRole("heading", { name: /is on this programme/ })).toBeVisible();
}

const target = (page: Page, ex: string) => page.locator(".preview-row", { has: page.getByText(ex, { exact: true }) });

test("no two exercises share a name: not with different capitals or spaces, and not a name the app already has", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/exercises");
  await addExercise(page, { name: "Ab wheel rollout", movement: "Core", counts: "Reps", doneWith: "Other" });

  await page.getByRole("button", { name: "+ New exercise" }).click();
  const form = page.getByRole("form", { name: "New exercise" });
  const add = form.getByRole("button", { name: "Add exercise" });
  await form.getByLabel("Movement").selectOption({ label: "Core" });
  // Blank or spaces: nothing to add yet
  await expect(add).toBeDisabled();
  await form.getByLabel("Exercise name").fill("   ");
  await expect(add).toBeDisabled();
  // The same name, however it's typed, and the app's own exercises
  for (const name of ["Ab wheel rollout", "ab wheel rollout", "  Ab wheel  rollout ", "Back squat", "goblet squat"]) {
    await form.getByLabel("Exercise name").fill(name);
    await add.click();
    await expect(form).toContainText(/already an exercise called/i);
  }
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".kit-row")).toHaveCount(1);

  // Odd characters are kept as typed, not read as anything else
  await addExercise(page, { name: `Sam's "rollout" & <b>more</b>`, movement: "Core", counts: "Reps", doneWith: "Other" });
  await expect(page.locator(".kit-row strong").getByText(`Sam's "rollout" & <b>more</b>`, { exact: true })).toBeVisible();

  // An exercise that hasn't been used yet can change anything, and be removed after asking
  await page.getByRole("button", { name: "Edit Ab wheel rollout" }).click();
  const edit = page.getByRole("form", { name: "Change Ab wheel rollout" });
  await edit.getByLabel("What it counts").selectOption({ label: "Time" });
  await edit.getByLabel("Done with").selectOption({ label: "Bodyweight" });
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".kit-row", { hasText: "Ab wheel rollout" })).toContainText("Core · Bodyweight");
  await page.getByRole("button", { name: "Remove Ab wheel rollout" }).click();
  await expect(page.getByRole("dialog")).toContainText("It won't be offered when building workouts any more.");
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.locator(".kit-row")).toHaveCount(1);
});

test("Like makes your exercise a swap for that family and the family a swap for it, only at a gym with the kit it needs", async ({ page }) => {
  await samDemo(page);
  await page.goto("./#/equipment");
  await page.getByLabel("New kit name").fill("Ab wheel");
  await page.getByLabel("New kit type").selectOption({ label: "Accessory" });
  await page.getByRole("region", { name: "Other kit" }).getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("region", { name: "Other kit" }).getByLabel("Ab wheel: name")).toHaveValue("Ab wheel");
  await page.goto("./#/exercises");
  await addExercise(page, { name: "Ab wheel rollout", movement: "Core", like: "Flexion and hanging core", counts: "Reps", doneWith: "Other", needs: ["Ab wheel"] });
  await useProgramme(page, "Core", [["Hanging knee raise"], ["Plank"]]);

  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: "Start workout" }).click();
  // Offered among the close swaps for a hanging knee raise
  const raise = page.getByRole("region", { name: "Hanging knee raise" });
  await raise.getByRole("button", { name: "Swap" }).click();
  const swaps = raise.getByRole("group", { name: "Swap Hanging knee raise" });
  await expect(swaps.getByRole("button", { name: "Ab wheel rollout" })).toBeVisible();
  await swaps.getByRole("button", { name: "Ab wheel rollout" }).click();
  // And the family is offered for it
  const rollout = page.getByRole("region", { name: "Ab wheel rollout" });
  await expect(rollout).toContainText("Instead of Hanging knee raise");
  await rollout.getByRole("button", { name: "Swap" }).click();
  const back = rollout.getByRole("group", { name: "Swap Ab wheel rollout" });
  await expect(back.getByRole("button", { name: "GHD sit-up" })).toBeVisible();
  await back.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();

  // A hotel with a pull-up bar but no ab wheel: not offered there, and the plan says why
  await page.goto("./#/equipment");
  await page.getByRole("button", { name: "+ Add a gym" }).click();
  await page.getByLabel("New gym name").fill("Hotel");
  await page.getByLabel("Start the new gym from").selectOption({ label: "Nothing" });
  await page.getByRole("button", { name: "Add gym" }).click();
  await expect(page.getByRole("link", { name: "Hotel" })).toHaveAttribute("aria-current", "page");
  await page.getByLabel("New kit name").fill("Pull-up bar");
  await page.getByRole("region", { name: "Other kit" }).getByRole("button", { name: "Add" }).click();
  await page.getByRole("region", { name: "Match your kit" }).getByRole("button", { name: "Save this match" }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByLabel("Training at").selectOption({ label: "Hotel" });
  await page.getByRole("button", { name: "Start workout" }).click();
  await raise.getByRole("button", { name: "Swap" }).click();
  await swaps.getByRole("button", { name: "Show more" }).click().catch(() => {});
  await expect(swaps.getByRole("button", { name: "Plank" }).or(swaps.getByRole("button", { name: "Side plank" })).first()).toBeVisible();
  await expect(swaps.getByRole("button", { name: "Ab wheel rollout" })).toHaveCount(0);
});

test("your exercises round to the gym's kit: plates to a plate size, weighted kit to what you have, two at once to pairs", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-04T10:00:00") });
  await samDemo(page);
  // Kettlebells: two 12s, one 16, two 24s
  await page.goto("./#/equipment");
  const kit = page.getByRole("region", { name: "Weighted kit" });
  await kit.getByLabel("New weighted kit name").fill("Kettlebells");
  await kit.getByRole("button", { name: "+ Add weighted kit" }).click();
  for (const kg of ["12", "16", "24"]) {
    await kit.getByLabel("Kettlebells: new weight").fill(kg);
    await kit.getByRole("button", { name: "Add a weight" }).click();
    await expect(kit.getByText(`${kg}kg`, { exact: true })).toBeVisible();
  }
  for (const [kg, count] of [["12", "2"], ["16", "1"], ["24", "2"]] as const) {
    await kit.getByLabel(`Kettlebells: how many ${kg}kg`).fill(count);
    await kit.getByLabel(`Kettlebells: how many ${kg}kg`).blur();
  }

  await page.goto("./#/exercises");
  await addExercise(page, { name: "Plate front raise", movement: "Isolation", counts: "Weight and reps", doneWith: "Plates" });
  await addExercise(page, { name: "Plate pinch carry", movement: "Carry", counts: "Weight and reps", doneWith: "Plates", two: true });
  await addExercise(page, { name: "Bell swing", movement: "Hinge", counts: "Weight and reps", doneWith: "Kettlebells" });
  await addExercise(page, { name: "Double bell squat", movement: "Squat", counts: "Weight and reps", doneWith: "Kettlebells", two: true });
  await addExercise(page, { name: "Twin dumbbell press", movement: "Push", counts: "Weight and reps", doneWith: "Dumbbells", two: true });
  await useProgramme(page, "Rounding", [
    ["Plate front raise", "7"], ["Plate pinch carry", "18"], ["Bell swing", "15"], ["Double bell squat", "15"], ["Twin dumbbell press", "11"],
  ]);

  await page.getByRole("link", { name: "Today" }).click();
  await expect(target(page, "Plate front raise")).toContainText("5kg · 3 × 8");
  await expect(target(page, "Plate pinch carry")).toContainText("20kg each · 3 × 8");
  await expect(target(page, "Bell swing")).toContainText("16kg · 3 × 8-12");
  // Only one 16kg bell, so two at once goes to the 12s
  await expect(target(page, "Double bell squat")).toContainText("12kg each · 3 × 8-12");
  await expect(target(page, "Twin dumbbell press")).toContainText("10kg each · 3 × 8");

  // Every set hit: each goes up to the next weight the gym can make
  await page.getByRole("button", { name: "Start workout" }).click();
  for (const ex of ["Plate front raise", "Plate pinch carry", "Bell swing", "Double bell squat", "Twin dumbbell press"]) {
    const card = page.getByRole("region", { name: ex, exact: true });
    if (/bell/i.test(ex)) for (const n of [1, 2, 3]) await card.getByLabel(`Set ${n} reps`).fill("12");
    for (const n of [1, 2, 3]) await card.getByRole("button", { name: `Set ${n} done` }).click();
  }
  await expect(page.getByText("15 of 15 sets done")).toBeVisible();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish" }).click();
  await page.clock.setSystemTime(new Date("2027-01-05T10:00:00"));
  await page.goto("./#/today");
  await page.reload();
  await expect(target(page, "Plate front raise")).toContainText("10kg · 3 × 8");
  await expect(target(page, "Bell swing")).toContainText("24kg · 3 × 8-12");
  await expect(target(page, "Double bell squat")).toContainText("24kg each · 3 × 8-12");
  await expect(target(page, "Twin dumbbell press")).toContainText("12.5kg each · 3 × 8");
});

test("once someone has done it, it stays even out of every programme; renamed, its progression and lift progress carry on", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-04T10:00:00") });
  await samDemo(page);
  await page.goto("./#/exercises");
  await addExercise(page, { name: "Own curl", movement: "Isolation", counts: "Weight and reps", doneWith: "Dumbbells" });
  await useProgramme(page, "Curls", [["Own curl", "10"], ["Plank"]]);
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: "Start workout" }).click();
  const curl = page.getByRole("region", { name: "Own curl", exact: true });
  for (const n of [1, 2, 3]) await curl.getByRole("button", { name: `Set ${n} done` }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();

  // Taken out of the programme
  await page.goto("./#/programme/curls");
  await page.getByRole("link", { name: /Day 1/ }).click();
  await page.getByRole("listbox", { name: "In this workout" }).getByRole("option", { name: "Own curl" }).click();
  await page.getByRole("button", { name: "Remove highlighted" }).click();
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  // Still locked, and can't be removed, because it's in Sam's history
  await page.goto("./#/exercises");
  await page.getByRole("button", { name: "Edit Own curl" }).click();
  const edit = page.getByRole("form", { name: "Change Own curl" });
  await expect(edit.getByLabel("What it counts")).toBeDisabled();
  await expect(edit.getByLabel("Done with")).toBeDisabled();
  await expect(edit).toContainText("It's been used, so what it counts and what it's done with stay as they are.");
  await edit.getByLabel("Exercise name").fill("Hammer curl (own)");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".kit-row", { hasText: "Hammer curl (own)" })).toBeVisible();
  await page.getByRole("button", { name: "Remove Hammer curl (own)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("It's in someone's history, so it stays.");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  // The old name is free again, for a different exercise
  await addExercise(page, { name: "Own curl", movement: "Pull", counts: "Time", doneWith: "Band" });

  // Back in the programme under its new name, it carries on from what was lifted
  await page.goto("./#/programme/curls");
  await page.getByRole("link", { name: /Day 1/ }).click();
  await page.getByLabel("Search exercises").fill("Hammer curl (own)");
  await page.getByRole("listbox", { name: "All exercises" }).getByRole("option", { name: "Hammer curl (own)", exact: true }).click();
  await page.getByRole("button", { name: "Add highlighted" }).click();
  await page.getByRole("link", { name: "Done" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.clock.setSystemTime(new Date("2027-01-05T10:00:00"));
  await page.goto("./#/today");
  await page.reload();
  await expect(target(page, "Hammer curl (own)")).toContainText("12.5kg · 3 × 8");
  await page.getByRole("button", { name: "Start workout" }).click();
  const hammer = page.getByRole("region", { name: "Hammer curl (own)", exact: true });
  for (const n of [1, 2, 3]) await hammer.getByRole("button", { name: `Set ${n} done` }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finish" }).click();
  await page.getByRole("link", { name: "Progress" }).click();
  const lift = page.locator(".card", { has: page.getByRole("heading", { name: "Lift progress" }) });
  await expect(lift.getByLabel("Lift").getByRole("option", { name: "Hammer curl (own) (2 sessions)" })).toHaveCount(1);
});

// The test copy at /test/ starts with demo data: Sam, with 12 weeks of history. It's loaded the first time the
// test copy opens empty, and never again, so anything done there afterwards stays as it is.
import { parseBackup, restoreBackup } from "./backup.ts";
import type { JfdiDatabase } from "./db.ts";
import { setCurrentProfileId } from "./profiles.ts";

const KEY = "testCopyDemoLoaded";

export async function loadTestCopyDemo(db: JfdiDatabase): Promise<void> {
  if ((await db.settings.get(KEY)) || (await db.profiles.count())) return;
  const response = await fetch("demo.json", { cache: "no-store" });
  if (!response.ok) return;
  const backup = parseBackup(await response.text());
  await restoreBackup(db, backup);
  await setCurrentProfileId(db, backup.profiles[0]?.id ?? null);
  await db.settings.put({ key: KEY, value: true });
}

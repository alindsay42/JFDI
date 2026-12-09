import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startAppearance } from "./shared/appearance.ts";
import { isPC } from "./shared/device.ts";
import { db, isTestCopy, requestPersistentStorage } from "./store/db.ts";
import { syncBundledProgrammes } from "./store/programmes.ts";
import { loadTestCopyDemo } from "./store/testCopy.ts";
import { startSyncing } from "./sync/runner.ts";
import "./shared/theme.css";

startAppearance();
// On a PC (a wide screen with a mouse), J.F.D.I. opens on the dashboard
if (!location.hash.replace(/^#\/?/, "") && isPC()) {
  history.replaceState(history.state, "", "#/dashboard");
}
void requestPersistentStorage();
void syncBundledProgrammes(db)
  .then(() => (isTestCopy(location.pathname) ? loadTestCopyDemo(db) : undefined))
  .catch(() => undefined);
startSyncing(db);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

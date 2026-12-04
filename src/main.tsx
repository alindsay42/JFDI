import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startAppearance } from "./shared/appearance.ts";
import { db, isTestCopy, requestPersistentStorage } from "./store/db.ts";
import { syncBundledProgrammes } from "./store/programmes.ts";
import { loadTestCopyDemo } from "./store/testCopy.ts";
import "./shared/theme.css";

startAppearance();
void requestPersistentStorage();
void syncBundledProgrammes(db)
  .then(() => (isTestCopy(location.pathname) ? loadTestCopyDemo(db) : undefined))
  .catch(() => undefined);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

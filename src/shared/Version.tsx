import { useState } from "react";
import { getAppearance, setAppearance, type Appearance } from "./appearance.ts";
import { SyncLine } from "../sync/SyncCard.tsx";

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export const APP = { version: __APP_VERSION__, commit: __APP_COMMIT__ };

const LOOKS: Array<[Appearance, string]> = [["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]];

/** Light, dark, or whatever the device is set to. Shown at the bottom of every screen. */
export function AppearancePicker() {
  const [look, setLook] = useState(getAppearance);
  return (
    <span className="appearance" role="group" aria-label="Appearance">
      {LOOKS.map(([a, name]) => (
        <button key={a} type="button" className="btn btn-quiet btn-small" aria-pressed={look === a}
          onClick={() => { setAppearance(a); setLook(a); }}>{name}</button>
      ))}
    </span>
  );
}

export function Version() {
  return (
    <footer className="version">
      <SyncLine />
      <AppearancePicker />
      <p><a href="#/help">Help</a> · <a href="#/whats-new">What's new</a> · Version {APP.version} ({APP.commit})</p>
    </footer>
  );
}

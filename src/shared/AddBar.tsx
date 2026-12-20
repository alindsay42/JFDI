// Adding a bar a programme or exercise needs to a gym, in one step, with its weight to check first.
import { useState, type ReactNode } from "react";
import { db } from "../store/db.ts";
import { FieldError } from "./FieldError.tsx";
import { addBar, type Gym } from "../store/gyms.ts";

export const BAR_TYPES: Array<[string, string]> = [
  ["standard", "Barbell"], ["junior", "Junior bar"], ["ez", "EZ curl bar"], ["ssb", "Safety squat bar"],
  ["trap", "Trap bar"], ["log", "Log"], ["swiss", "Swiss bar"],
];

export const barName = (barType: string) => BAR_TYPES.find(([t]) => t === barType)?.[1] ?? `${barType} bar`;
/** "a trap bar", "an EZ curl bar": the bar's name in small letters (keeping EZ's capitals), with the right a or an. */
export const aBar = (barType: string) => {
  const name = barName(barType);
  const n = /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;
  return `${/^[aeiou]/i.test(n) ? "an" : "a"} ${n}`;
};

export function AddBar({ gym, barType, kg, lead }: { gym: Gym; barType: string; kg: number; lead: ReactNode }) {
  const name = barName(barType);
  const [text, setText] = useState(String(kg));
  const [error, setError] = useState("");
  const value = Number(text.replace(",", "."));
  // A bar's weight from 0 to 1000kg, said beside the box rather than in the gym file's own words
  const ok = text.trim() !== "" && value > 0 && value <= 1000;
  return (
    <div className="add-bar" role="note">
      <p>{lead}</p>
      <div className="goal-form">
        <label className="field field-inline"><span>Its weight</span>
          <span className="num-field">
            <input aria-label={`${name} weight`} inputMode="decimal" value={text} aria-invalid={!ok || undefined} onChange={(e) => setText(e.target.value)} />
            <span aria-hidden="true">kg</span>
            {!ok && <FieldError>A weight above 0, up to 1000kg</FieldError>}
          </span>
        </label>
        <button type="button" className="btn btn-you" disabled={!ok}
          onClick={() => { setError(""); addBar(db, gym.id, { name, barType, kg: value }).catch((e: Error) => setError(e.message)); }}>
          Add {aBar(barType)} to {gym.kit.name}
        </button>
      </div>
      {error && <p className="problems" role="alert">{error}</p>}
    </div>
  );
}

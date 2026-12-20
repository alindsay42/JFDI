// Adding a bar a programme or exercise needs to a gym, in one step, with its weight to check first.
import { useState, type ReactNode } from "react";
import { db } from "../store/db.ts";
import { addBar, type Gym } from "../store/gyms.ts";

export const BAR_TYPES: Array<[string, string]> = [
  ["standard", "Barbell"], ["junior", "Junior bar"], ["ez", "EZ curl bar"], ["ssb", "Safety squat bar"],
  ["trap", "Trap bar"], ["log", "Log"], ["swiss", "Swiss bar"],
];

export const barName = (barType: string) => BAR_TYPES.find(([t]) => t === barType)?.[1] ?? `${barType} bar`;
/** "a trap bar", "an EZ curl bar": the bar's name in lower case, with the right a or an. */
export const aBar = (barType: string) => { const n = barName(barType).toLowerCase(); return `${/^[aeiou]/.test(n) ? "an" : "a"} ${n}`; };

export function AddBar({ gym, barType, kg, lead }: { gym: Gym; barType: string; kg: number; lead: ReactNode }) {
  const name = barName(barType);
  const [text, setText] = useState(String(kg));
  const [error, setError] = useState("");
  const value = Number(text.replace(",", "."));
  return (
    <div className="add-bar" role="note">
      <p>{lead}</p>
      <div className="goal-form">
        <label className="field field-inline"><span>Its weight</span>
          <span className="num-field">
            <input aria-label={`${name} weight`} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
            <span aria-hidden="true">kg</span>
          </span>
        </label>
        <button type="button" className="btn btn-you" disabled={!(value > 0)}
          onClick={() => { setError(""); addBar(db, gym.id, { name, barType, kg: value }).catch((e: Error) => setError(e.message)); }}>
          Add a {name.toLowerCase()} to {gym.kit.name}
        </button>
      </div>
      {error && <p className="problems" role="alert">{error}</p>}
    </div>
  );
}

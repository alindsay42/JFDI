import { PROFILE_COLOURS } from "../store/profiles.ts";
import { cssVar } from "./style.ts";

/** The person colours as a row of swatches, one to pick. `others` names who already has each colour. */
export function Swatches({ value, onChange, others = {} }: { value: string; onChange: (hex: string) => void; others?: Record<string, string[]> }) {
  return (
    <div className="swatches">
      {PROFILE_COLOURS.map((c) => (
        <label key={c.hex} className="swatch" style={cssVar("--swatch", c.hex)}>
          <input type="radio" name="colour" value={c.hex} checked={value === c.hex} onChange={() => onChange(c.hex)} />
          <span>
            {c.name}
            {others[c.hex] && <span className="swatch-who"><span className="visually-hidden">, </span>{others[c.hex]!.join(", ")}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

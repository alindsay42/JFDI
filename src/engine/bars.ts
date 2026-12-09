// Bars a programme needs that a gym doesn't have. A programme records each bar its lifts use, with a weight to
// fall back on, but targets should come from a real bar in the gym, so a missing one is worth pointing out.
import type { JFDIHouseholdEquipment } from "../formats/generated/equipment.ts";

/** The parts of a programme this needs: its name, the bars it records, and which bar each lift uses */
interface Programme {
  name: string;
  equipment: ReadonlyArray<{ id: string; barType: string; kg: number }>;
  exercises: ReadonlyArray<{ bar?: string }>;
}

export interface MissingBar {
  barType: string;
  /** The weight the programmes have been assuming, from the first that uses it */
  kg: number;
  /** Names of the programmes that use it */
  programmes: string[];
}

/** The bar types the programmes' exercises use that `kit` has no bar of, in the order first met. */
export function missingBars(programmes: Programme[], kit: Pick<JFDIHouseholdEquipment, "items">): MissingBar[] {
  const have = new Set<string | undefined>(kit.items.filter((i) => i.kind === "bar").map((i) => i.barType));
  const missing = new Map<string, MissingBar>();
  for (const p of programmes) {
    const used = new Set(p.exercises.map((e) => e.bar).filter((b): b is string => !!b));
    for (const bar of p.equipment) {
      if (!used.has(bar.id) || have.has(bar.barType)) continue;
      const m = missing.get(bar.barType) ?? { barType: bar.barType, kg: bar.kg, programmes: [] };
      if (!m.programmes.includes(p.name)) m.programmes.push(p.name);
      missing.set(bar.barType, m);
    }
  }
  return [...missing.values()];
}

/** Whether any of the gyms has a bar of this type. */
export const anyGymHas = (gyms: Array<{ kit: Pick<JFDIHouseholdEquipment, "items"> }>, barType: string) =>
  gyms.some((g) => g.kit.items.some((i) => i.kind === "bar" && i.barType === barType));

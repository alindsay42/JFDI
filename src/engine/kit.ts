// Linking the household's kit to the app's equipment list, and spotting kit a programme needs that a gym
// hasn't got. The library's exercises say what they need by the ids in data/equipment.json ("rack", "ghd");
// kit added in the app has ids of its own ("station-ghd"), so each item can say which of the app's it is.
import type { JFDIHouseholdEquipment } from "../formats/generated/equipment.ts";
import type { Exercise } from "../formats/generated/library.ts";

type Item = JFDIHouseholdEquipment["items"][number];

/** The app's equipment list, apart from bars, by plain name: what a piece of kit can count as. */
export const STANDARD_KIT: ReadonlyArray<readonly [id: string, name: string]> = [
  ["rack", "Rack or cage"], ["rack-safeties", "Rack safety arms"], ["rack-monolift", "Monolift arms"],
  ["rack-landmine", "Landmine attachment"], ["landmine-handles", "Landmine handle"],
  ["abx-bench", "Adjustable bench"], ["abx-leg", "Leg extension and curl"], ["abx-cable", "Bench cable attachment"],
  ["abx-situp", "Sit-up attachment"], ["abx-curl", "Curl attachment"],
  ["hyper", "Back extension bench"], ["ghd", "GHD"], ["dip-bars", "Dip bars"], ["pull-up-bar", "Pull-up bar"],
  ["rings", "Gymnastic rings"], ["cable-pulleys", "Cable and pulleys"],
  ["plates-bumper", "Bumper plates"], ["plates-iron", "Iron plates"], ["plates-rubber", "Rubber-coated plates"],
  ["dumbbells", "Fixed dumbbells"], ["db-loadable", "Loadable dumbbell handles"],
  ["sandbag", "Sandbag"], ["chains", "Chains"], ["collars", "Collars"],
  ["battle-ropes", "Battle ropes"], ["boxing-bag", "Boxing bag"], ["skipping-rope", "Skipping rope"],
  ["bands", "Resistance bands"], ["dip-belt", "Dip belt"], ["lifting-belt", "Lifting belt"], ["mats", "Mats"],
];
const NAMES = new Map(STANDARD_KIT);
/** An item that's nothing on the app's list */
export const NONE = "none";

export const standardName = (id: string) => NAMES.get(id);

/** What an item counts as: what it says, else its own id if that's on the app's list. */
export const standardOf = (i: Item): string | undefined => i.standard ?? (NAMES.has(i.id) ? i.id : undefined);

/** Everything a gym's kit provides: each item's own id and what it counts as. */
export const provides = (items: readonly Item[]) =>
  new Set(items.flatMap((i) => [i.id, ...(i.standard && i.standard !== NONE ? [i.standard] : [])]));

// Most specific first: "Dip and pull-up loading belt" is a dip belt, "ABX leg curl" isn't a curl attachment
const GUESSES: Array<[RegExp, string]> = [
  [/\b(dip|loading)\b.*\bbelt\b/, "dip-belt"], [/\blifting belt\b/, "lifting-belt"],
  [/\bbumper/, "plates-bumper"], [/\brubber/, "plates-rubber"], [/\biron\b/, "plates-iron"],
  [/\bsafet/, "rack-safeties"], [/\bmonolift/, "rack-monolift"],
  [/\blandmine\b.*\bhandle|\bhandle\b.*\blandmine/, "landmine-handles"], [/\blandmine/, "rack-landmine"],
  [/\bleg (extension|curl)/, "abx-leg"], [/\b(crunch|sit-?up)/, "abx-situp"],
  [/\bghd\b|glute.?ham/, "ghd"], [/\bhyper|back ext/, "hyper"],
  [/\b(dip|parallel) (bars?|station)/, "dip-bars"], [/\b(pull|chin)-?up bar/, "pull-up-bar"],
  [/\brings?\b/, "rings"], [/\bcable/, "cable-pulleys"], [/\bbattle ropes?/, "battle-ropes"],
  [/\b(boxing|punch(ing)?) bag/, "boxing-bag"], [/\b(skipping|jump) rope/, "skipping-rope"],
  [/\bbands?\b/, "bands"], [/\bsandbag/, "sandbag"], [/\bchains?\b/, "chains"], [/\bcollars?\b/, "collars"],
  [/\bcurl/, "abx-curl"], [/\bmats?\b/, "mats"],
];

/** The item on the app's list a piece of kit most likely is, from its kind and name, if any. */
export function guessStandard(i: Pick<Item, "kind" | "name">): string | undefined {
  const name = i.name.toLowerCase();
  if (i.kind === "bar") return undefined;
  if (i.kind === "dumbbells") return /loadable|handle/.test(name) ? "db-loadable" : "dumbbells";
  if (i.kind === "rack") return "rack";
  if (i.kind === "plates") return GUESSES.find(([re, id]) => id.startsWith("plates-") && re.test(name))?.[1];
  const hit = GUESSES.find(([re]) => re.test(name))?.[1];
  if (hit) return hit;
  if (i.kind === "bench" || /\bbench\b/.test(name)) return "abx-bench";
  if (/\b(cage|rack)\b/.test(name)) return "rack";
  return undefined;
}

/** Items that haven't said what they are and look like something on the app's list, with that guess. */
export const unmatched = (items: readonly Item[]) =>
  items.filter((i) => standardOf(i) === undefined).flatMap((i) => {
    const guess = guessStandard(i);
    return guess ? [{ item: i, guess }] : [];
  });

/** The kit with each still-unmatched item taken as its guess: what it will be once the matches are saved. */
export const withGuesses = (items: readonly Item[]): Item[] => {
  const guesses = new Map(unmatched(items).map((u) => [u.item.id, u.guess]));
  return items.map((i) => (guesses.has(i.id) ? { ...i, standard: guesses.get(i.id)! } : i));
};

/** The parts of a programme this needs */
interface Programme { name: string; exercises: ReadonlyArray<{ id: string; name: string }> }

export interface MissingKit {
  /** What's missing: an id on the app's list, an item's own id, or "dumbbells"/"plates" for any of them */
  id: string;
  name: string;
  /** Names of the exercises that need it */
  exercises: string[];
  /** Names of the programmes they're in */
  programmes: string[];
}

/**
 * Kit the programmes' exercises need that `kit` hasn't got, in the order first met. Bars are left to
 * missingBars, and any plates or dumbbells count as the kind an exercise asks for. `elsewhere` is every gym's kit, to name an item of the household's own that this one lacks;
 * one removed everywhere is "kit that's been removed".
 */
export function missingKit(
  programmes: readonly Programme[], exercises: readonly Exercise[], kit: Pick<JFDIHouseholdEquipment, "items">,
  elsewhere: ReadonlyArray<Pick<JFDIHouseholdEquipment, "items">>,
): MissingKit[] {
  const here = provides(kit.items);
  const kinds = new Set(kit.items.map((i) => i.kind));
  const named = new Map(elsewhere.flatMap((g) => g.items.map((i) => [i.id, i.name] as const)));
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const missing = new Map<string, MissingKit>();
  const note = (id: string, name: string, ex: string, programme: string) => {
    const m = missing.get(id) ?? { id, name, exercises: [], programmes: [] };
    if (!m.exercises.includes(ex)) m.exercises.push(ex);
    if (!m.programmes.includes(programme)) m.programmes.push(programme);
    missing.set(id, m);
  };
  for (const p of programmes) {
    for (const copy of p.exercises) {
      const ex = byId.get(copy.id);
      if (!ex) continue;
      if (ex.weights && !here.has(ex.weights)) note(ex.weights, named.get(ex.weights) ?? "Kit that's been removed", copy.name, p.name);
      if (ex.implement === "dumbbell" && !kinds.has("dumbbells")) note("dumbbells", "Dumbbells", copy.name, p.name);
      // A barbell with no plates is only ever the bar; with no bar at all, the missing bar is pointed out instead
      if ((ex.implement === "plate" || (ex.implement === "barbell" && kinds.has("bar"))) && !kinds.has("plates")) note("plates", "Plates", copy.name, p.name);
      for (const r of ex.requires) {
        // Any plates or dumbbells will do for pointing out what's missing; swaps can be choosier
        if (here.has(r) || (r.startsWith("plates-") && kinds.has("plates")) || ((r === "dumbbells" || r === "db-loadable") && kinds.has("dumbbells"))) continue;
        note(r, standardName(r) ?? named.get(r) ?? "Kit that's been removed", copy.name, p.name);
      }
    }
  }
  return [...missing.values()];
}

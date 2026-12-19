import { describe, expect, it } from "vitest";
import { guessStandard, missingKit, NONE, withGuesses, provides, STANDARD_KIT, standardName, standardOf, unmatched } from "../../src/engine/kit.ts";
import { canDo } from "../../src/engine/swaps.ts";
import type { JFDIHouseholdEquipment } from "../../src/formats/generated/equipment.ts";
import type { Exercise } from "../../src/formats/generated/library.ts";
import { bundledLibrary, equipment } from "../../src/store/household.ts";

type Item = JFDIHouseholdEquipment["items"][number];
const item = (id: string, kind: Item["kind"], name: string, extra: Partial<Item> = {}) => ({ id, kind, name, ...extra }) as Item;

// Kit as it's added in the app: ids of its own, made from the kind and name
const HOME: Item[] = [
  item("plates", "plates", "Olympic Competition Bumper Plates (Jordan)", { plates: [{ kg: 20, count: 2 }] }),
  item("plates-plates", "plates", "Iron Plates (BodyMax)", { plates: [{ kg: 10, count: 2 }] }),
  item("plates-plates-2", "plates", "Rubber coated Plates (BodyMax)", { plates: [{ kg: 5, count: 2 }] }),
  item("plates-plates-3", "plates", "Spare plates", { plates: [{ kg: 5, count: 2 }] }),
  item("dumbbells", "dumbbells", "Dumbbells", { pairsKg: [10] }),
  item("dumbbells-2", "dumbbells", "Loadable handles", { count: 2 }),
  item("pull-up-bar", "station", "Pull-up bar"),
  item("station-back-hyper-extension", "station", "Back Hyper Extension"),
  item("station-ghd-primal-strength", "station", "GHD Primal Strength"),
  item("station-abx-bench", "station", "ABX Bench"),
  item("station-abx-leg-extension", "station", "ABX Leg Extension"),
  item("station-abx-leg-curl", "station", "ABX Leg Curl"),
  item("station-abx-chest-supported-row", "station", "ABX Chest Supported Row"),
  item("station-abx-db-curls", "station", "ABX Db Curls"),
  item("station-abx-crunch-attachment", "station", "ABX Crunch Attachment"),
  item("station-cable-machine-jerry-rigged", "station", "Cable Machine (Jerry-rigged)"),
  item("weights-sandbag", "weights", "Sandbag", { weights: [] }),
  item("weights-chains", "weights", "Chains", { weights: [] }),
  item("station-landmine-cage-attachment", "station", "Landmine Cage Attachment"),
  item("station-parallel-bars", "station", "Parallel bars"),
  item("station-dip-bars", "station", "Dip bars (adjustable height)"),
  item("conditioning-battle-ropes", "conditioning", "Battle ropes"),
  item("conditioning-boxing-bag", "conditioning", "Boxing bag"),
  item("station-gymnastic-rings", "station", "Gymnastic rings"),
  item("conditioning-skipping-rope", "conditioning", "Skipping rope"),
  item("handle-landmine", "handle", "Mirafit M3 parallel landmine handle"),
  item("rack-riot-cage", "rack", "Riot Cage"),
  item("accessory-monolift-arms", "accessory", "Monolift arms"),
  item("accessory-belt", "accessory", "Dip and pull-up loading belt"),
  item("accessory-lifting-belt", "accessory", "Lifting belt"),
  item("accessory-bands", "accessory", "Resistance bands"),
  item("accessory-mats", "accessory", "Floor mats"),
  item("accessory-safeties", "attachment", "Safety arms", { attachesTo: "rack-riot-cage" }),
  item("collars-x", "collars", "Spring collars"),
  item("bench-flat", "bench", "Flat bench"),
  item("station-old-cage", "station", "Old power rack"),
  item("bar-x", "bar", "Barbell", { barType: "standard", kg: 20 }),
];

describe("matching kit to the app's equipment list", () => {
  it("names everything on the app's list apart from bars, and nothing else", () => {
    const listed = equipment.items.filter((i) => i.kind !== "bar").map((i) => i.id).sort();
    expect(STANDARD_KIT.map(([id]) => id).sort()).toEqual(listed);
    expect(standardName("ghd")).toBe("GHD");
    expect(standardName("nope")).toBeUndefined();
  });

  it("guesses what kit added in the app is, from its kind and name", () => {
    expect(Object.fromEntries(HOME.map((i) => [i.name, guessStandard(i) ?? null]))).toEqual({
      "Olympic Competition Bumper Plates (Jordan)": "plates-bumper",
      "Iron Plates (BodyMax)": "plates-iron",
      "Rubber coated Plates (BodyMax)": "plates-rubber",
      "Spare plates": null,
      "Dumbbells": "dumbbells",
      "Loadable handles": "db-loadable",
      "Pull-up bar": "pull-up-bar",
      "Back Hyper Extension": "hyper",
      "GHD Primal Strength": "ghd",
      "ABX Bench": "abx-bench",
      "ABX Leg Extension": "abx-leg",
      "ABX Leg Curl": "abx-leg",
      "ABX Chest Supported Row": null,
      "ABX Db Curls": "abx-curl",
      "ABX Crunch Attachment": "abx-situp",
      "Cable Machine (Jerry-rigged)": "cable-pulleys",
      "Sandbag": "sandbag",
      "Chains": "chains",
      "Landmine Cage Attachment": "rack-landmine",
      "Parallel bars": "dip-bars",
      "Dip bars (adjustable height)": "dip-bars",
      "Battle ropes": "battle-ropes",
      "Boxing bag": "boxing-bag",
      "Gymnastic rings": "rings",
      "Skipping rope": "skipping-rope",
      "Mirafit M3 parallel landmine handle": "landmine-handles",
      "Riot Cage": "rack",
      "Monolift arms": "rack-monolift",
      "Dip and pull-up loading belt": "dip-belt",
      "Lifting belt": "lifting-belt",
      "Resistance bands": "bands",
      "Floor mats": "mats",
      "Safety arms": "rack-safeties",
      "Spring collars": "collars",
      "Flat bench": "abx-bench",
      "Old power rack": "rack",
      "Barbell": null,
    });
    expect(guessStandard(item("x", "station", "Sled"))).toBeUndefined();
  });

  it("lists kit still to match, leaving out what's matched, what's on the list already, and what can't be guessed", () => {
    const kit = [
      item("station-ghd", "station", "GHD"),
      item("station-hyper", "station", "Hyper", { standard: "hyper" }),
      item("station-sled", "station", "Sled"),
      item("station-thing", "station", "Back extension", { standard: NONE }),
      item("rings", "station", "Rings"),
    ];
    expect(unmatched(kit).map((u) => [u.item.id, u.guess])).toEqual([["station-ghd", "ghd"]]);
    expect(kit.map(standardOf)).toEqual([undefined, "hyper", undefined, NONE, "rings"]);
    expect([...provides(kit)]).toEqual(["station-ghd", "station-hyper", "hyper", "station-sled", "station-thing", "rings"]);
    // Before they're saved, the guesses can stand in for matches
    expect(withGuesses(kit).map((i) => i.standard)).toEqual(["ghd", "hyper", undefined, NONE, undefined]);
  });

  it("lets swaps use matched kit, and hold kit some gym has matched against one that hasn't got it", () => {
    const ghdSitUp = bundledLibrary.exercises.find((e) => e.requires.length === 1 && e.requires[0] === "ghd")!;
    const gym = (items: Item[]) => ({ ...equipment, items }) as JFDIHouseholdEquipment;
    const matched = gym([item("station-ghd", "station", "GHD", { standard: "ghd" })]);
    const known = provides(matched.items);
    expect(canDo(ghdSitUp, matched, known)).toBe(true);
    expect(canDo(ghdSitUp, gym([]), known)).toBe(false);
    // Nobody has matched a GHD yet: it isn't held against anyone
    expect(canDo(ghdSitUp, gym([]), new Set())).toBe(true);
  });
});

describe("kit a programme needs that a gym hasn't got", () => {
  const ex = (id: string, extra: Partial<Exercise>) =>
    ({ id, name: id, family: "x", measure: "load", implement: "bodyweight", pattern: "push", requires: [], ...extra }) as Exercise;
  const exercises = [
    ex("ghd-raise", { requires: ["ghd"] }),
    ex("ghd-sit-up", { requires: ["ghd", "mats"] }),
    ex("db-press", { implement: "dumbbell", requires: ["dumbbells"] }),
    ex("plate-raise", { implement: "plate" }),
    ex("bell-swing", { implement: "other", weights: "weights-bells" }),
    ex("own-wheel", { requires: ["station-wheel"] }),
    ex("own-gone", { requires: ["station-gone"], weights: "weights-gone" }),
    ex("rows", { requires: ["station-row"] }),
    ex("deficit-pull", { implement: "barbell", requires: ["plates-bumper", "db-loadable"] }),
  ];
  const programme = (name: string, ids: string[]) => ({ name, exercises: ids.map((id) => ({ id, name: `${id}!` })) });

  it("names each missing piece, the exercises that need it and the programmes they're in", () => {
    const here = { items: [item("station-row", "station", "Row"), item("station-mats", "accessory", "Mats", { standard: "mats" })] };
    const elsewhere = [here, { items: [item("station-wheel", "station", "Ab wheel"), item("weights-bells", "weights", "Kettlebells", { weights: [] })] }];
    const found = missingKit(
      [programme("A", ["ghd-raise", "db-press", "rows", "not-in-library"]), programme("B", ["ghd-sit-up", "ghd-raise", "plate-raise", "bell-swing", "own-wheel", "own-gone"])],
      exercises, here, elsewhere,
    );
    expect(found).toEqual([
      { id: "ghd", name: "GHD", exercises: ["ghd-raise!", "ghd-sit-up!"], programmes: ["A", "B"] },
      { id: "dumbbells", name: "Dumbbells", exercises: ["db-press!"], programmes: ["A"] },
      { id: "plates", name: "Plates", exercises: ["plate-raise!"], programmes: ["B"] },
      { id: "weights-bells", name: "Kettlebells", exercises: ["bell-swing!"], programmes: ["B"] },
      { id: "station-wheel", name: "Ab wheel", exercises: ["own-wheel!"], programmes: ["B"] },
      { id: "weights-gone", name: "Kit that's been removed", exercises: ["own-gone!"], programmes: ["B"] },
      { id: "station-gone", name: "Kit that's been removed", exercises: ["own-gone!"], programmes: ["B"] },
    ]);
  });

  it("a bar with no plates: barbell exercises need plates", () => {
    const hotel = { items: [item("bar", "bar", "Barbell", { barType: "standard", kg: 20 })] };
    expect(missingKit([programme("A", ["deficit-pull", "db-press"])], exercises, hotel, [hotel])).toEqual([
      { id: "plates", name: "Plates", exercises: ["deficit-pull!"], programmes: ["A"] },
      { id: "plates-bumper", name: "Bumper plates", exercises: ["deficit-pull!"], programmes: ["A"] },
      { id: "db-loadable", name: "Loadable dumbbell handles", exercises: ["deficit-pull!"], programmes: ["A"] },
      { id: "dumbbells", name: "Dumbbells", exercises: ["db-press!"], programmes: ["A"] },
    ]);
  });

  it("is nothing when the gym has it all, matched or by the app's own ids", () => {
    const kit = { items: [
      item("station-ghd", "station", "GHD", { standard: "ghd" }), item("mats", "accessory", "Mats"),
      item("dumbbells", "dumbbells", "Dumbbells", { pairsKg: [10] }), item("plates", "plates", "Plates", { plates: [{ kg: 5, count: 2 }] }),
    ] };
    expect(missingKit([programme("A", ["ghd-sit-up", "db-press", "plate-raise", "deficit-pull"])], exercises, kit, [kit])).toEqual([]);
    expect(missingKit([programme("A", ["deficit-pull"])], exercises, { items: [] }, [])).toEqual([
      { id: "plates-bumper", name: "Bumper plates", exercises: ["deficit-pull!"], programmes: ["A"] },
      { id: "db-loadable", name: "Loadable dumbbell handles", exercises: ["deficit-pull!"], programmes: ["A"] },
    ]);
  });
});

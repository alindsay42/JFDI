import type { JFDIProfile } from "../formats/generated/profile.ts";
import { markChanged, type JfdiDatabase } from "./db.ts";

/** Colours offered when adding a person. Chosen to be told apart at a glance, in light and dark. */
export const PROFILE_COLOURS = [
  { name: "Purple", hex: "#7c3aed" },
  { name: "Blue", hex: "#2563eb" },
  { name: "Teal", hex: "#0d9488" },
  { name: "Green", hex: "#16a34a" },
  { name: "Orange", hex: "#ea580c" },
  { name: "Red", hex: "#dc2626" },
  { name: "Pink", hex: "#db2777" },
  { name: "Slate", hex: "#475569" },
] as const;

/** Two names that read the same, whatever the capitals or spaces (two spaces inside look like one). */
const plain = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase();
export const sameName = (a: string, b: string) => plain(a) === plain(b);

/** A colour's name, for telling apart two people with the same name. */
export const colourName = (hex: string) => PROFILE_COLOURS.find((c) => c.hex === hex.toLowerCase())?.name ?? "own colour";

/**
 * A person's name as lists and buttons show it: with their colour when someone else has the same name, so
 * two Alexes can be told apart (they can arrive through Combine, or the same name added on two devices).
 */
export function personLabel(p: { id: string; name: string; colour: string }, all: ReadonlyArray<{ id: string; name: string; colour: string }>): string {
  const twins = all.filter((o) => o.id !== p.id && sameName(o.name, p.name));
  if (!twins.length) return p.name;
  const colour = colourName(p.colour);
  return twins.some((o) => colourName(o.colour) === colour) ? `${p.name} (${colour}, ${p.id})` : `${p.name} (${colour})`;
}

/** A profile id from a name: lower case, letters and digits joined by hyphens, unique among `taken`. */
export function profileId(name: string, taken: Iterable<string>): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "person";
  const used = new Set(taken);
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function newProfile(name: string, colour: string, taken: Iterable<string>, now = new Date()): JFDIProfile {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("A name is needed");
  if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error(`Not a colour: ${colour}`);
  const stamp = now.toISOString();
  return {
    format: "jfdi-profile",
    formatVersion: 1,
    id: profileId(trimmed, taken),
    name: trimmed,
    colour: colour.toLowerCase(),
    createdAt: stamp,
    updatedAt: stamp,
    programmes: { history: [] },
  };
}

export async function addProfile(db: JfdiDatabase, name: string, colour: string): Promise<JFDIProfile> {
  return db.transaction("rw", db.profiles, db.settings, async () => {
    const ids = (await db.profiles.toCollection().primaryKeys()) as string[];
    const profile = newProfile(name, colour, ids);
    await db.profiles.add(profile);
    await markChanged(db);
    return profile;
  });
}

/** Changes a person's colour. It shows everywhere at once, and syncs to the other devices. */
export async function setProfileColour(db: JfdiDatabase, id: string, colour: string, now = new Date()): Promise<void> {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error(`Not a colour: ${colour}`);
  await db.transaction("rw", db.profiles, db.settings, async () => {
    await db.profiles.update(id, { colour: colour.toLowerCase(), updatedAt: now.toISOString() });
    await markChanged(db);
  });
}

/** Renames a person. Their id stays the same, so nothing they've logged moves. */
export async function setProfileName(db: JfdiDatabase, id: string, name: string, now = new Date()): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("A name is needed");
  await db.transaction("rw", db.profiles, db.settings, async () => {
    await db.profiles.update(id, { name: trimmed, updatedAt: now.toISOString() });
    await markChanged(db);
  });
}

/** Sets a person's picture (a data URL from shrinkPhoto), or takes it away with null. */
export async function setProfilePhoto(db: JfdiDatabase, id: string, photo: string | null, now = new Date()): Promise<void> {
  await db.transaction("rw", db.profiles, db.settings, async () => {
    // Dexie removes a field set to undefined
    await db.profiles.update(id, { photo: photo ?? undefined, updatedAt: now.toISOString() });
    await markChanged(db);
  });
}

const ORDER = "peopleOrder";

/** People in an order: as arranged, then anyone not in it (added since, or on another device) as they come. */
export function inOrder<T extends { id: string }>(people: T[], order: readonly string[]): T[] {
  const at = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return [...people].sort((a, b) => at(a.id) - at(b.id));
}

/** Everyone, in the order they're arranged on Who's training; anyone not arranged yet goes last, by name. */
export async function getPeople(db: JfdiDatabase): Promise<JFDIProfile[]> {
  const order = (await db.settings.get(ORDER))?.value;
  return inOrder(await db.profiles.orderBy("name").toArray(), Array.isArray(order) ? order as string[] : []);
}

/** Writes the order alone, inside a change that marks itself (a restore). */
export const setPeopleOrderIn = (db: JfdiDatabase, ids: string[]) => db.settings.put({ key: ORDER, value: ids });

/** Arranges the people, for everyone on every synced device. */
export async function setPeopleOrder(db: JfdiDatabase, ids: string[]): Promise<void> {
  await db.settings.put({ key: ORDER, value: ids });
  await markChanged(db);
}

const CURRENT = "currentProfile";

export async function getCurrentProfileId(db: JfdiDatabase): Promise<string | null> {
  const s = await db.settings.get(CURRENT);
  return typeof s?.value === "string" ? s.value : null;
}

export async function setCurrentProfileId(db: JfdiDatabase, id: string | null): Promise<void> {
  await db.settings.put({ key: CURRENT, value: id });
}

/** Removes a person and everything they've logged. */
export async function deleteProfile(db: JfdiDatabase, id: string): Promise<void> {
  await db.transaction("rw", [db.profiles, db.sessions, db.days, db.weighIns, db.settings], async () => {
    await db.profiles.delete(id);
    await db.sessions.where("profile").equals(id).delete();
    await db.days.where("profile").equals(id).delete();
    await db.weighIns.where("profile").equals(id).delete();
    if ((await getCurrentProfileId(db)) === id) await setCurrentProfileId(db, null);
    await markChanged(db);
  });
}

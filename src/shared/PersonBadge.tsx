import type { JFDIProfile } from "../formats/generated/profile.ts";

/** A person's picture in a circle, or their initial when they haven't set one. */
export function PersonBadge({ profile }: { profile: Pick<JFDIProfile, "name" | "photo"> }) {
  return profile.photo ? (
    <img className="person-initial person-photo" src={profile.photo} alt="" aria-hidden="true" />
  ) : (
    <span className="person-initial" aria-hidden="true">{initialOf(profile.name)}</span>
  );
}

/** The first letter, or the whole first emoji (one character on screen, however many code points it takes). */
export function initialOf(name: string): string {
  const first = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim())][0]?.segment ?? "";
  return first.toUpperCase();
}

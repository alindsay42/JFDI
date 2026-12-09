import type { JFDIProfile } from "../formats/generated/profile.ts";

/** A person's picture in a circle, or their initial when they haven't set one. */
export function PersonBadge({ profile }: { profile: Pick<JFDIProfile, "name" | "photo"> }) {
  return profile.photo ? (
    <img className="person-initial person-photo" src={profile.photo} alt="" aria-hidden="true" />
  ) : (
    <span className="person-initial" aria-hidden="true">{profile.name.slice(0, 1).toUpperCase()}</span>
  );
}

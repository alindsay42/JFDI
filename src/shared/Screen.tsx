import type { ReactNode } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { go, type Route } from "./route.ts";
import { useEffect } from "react";
import { setFrame } from "./appearance.ts";
import { youStyle } from "./style.ts";
import { SyncDot } from "../sync/SyncCard.tsx";
import { PersonBadge } from "./PersonBadge.tsx";
import { Version } from "./Version.tsx";

const TABS: Array<{ route: Route; label: string }> = [
  { route: "today", label: "Today" },
  { route: "programme", label: "Programme" },
  { route: "progress", label: "Progress" },
  { route: "settings", label: "Settings" },
];

function Cog() {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** A screen for one person: their colour along the top, their name (tap to change person), and the main tabs. */
export function Screen({ profile, route, children, wide }: { profile: JFDIProfile; route: Route; children: ReactNode; wide?: boolean }) {
  // The person's colour frames the screen: the browser's bar at the top and the phone's bar at the bottom
  useEffect(() => {
    setFrame(profile.colour);
    return () => setFrame(null);
  }, [profile.colour]);
  return (
    <div className="screen you" style={youStyle(profile.colour)}>
      <header className="you-bar">
        <button type="button" className="you-name" onClick={() => go("who")} aria-label={`${profile.name}. Change person`}>
          <PersonBadge profile={profile} />
          {profile.name}
          <span className="you-switch" aria-hidden="true">Change</span>
        </button>
        <nav className="tabs" aria-label="Main">
          {TABS.map((t) => (
            <a key={t.route} href={`#/${t.route}`} className="tab" aria-current={t.route === route ? "page" : undefined}>
              {t.route === "settings" && <Cog />}
              {t.label}
            </a>
          ))}
          <a href="#/dashboard" className="tab tab-wide">Dashboard</a>
        </nav>
        <SyncDot />
      </header>
      <main className={wide ? "page page-wide" : "page"}>{children}</main>
      <Version />
    </div>
  );
}

/** A screen that doesn't belong to anyone, such as Backup before anyone has been added. */
export function PlainScreen({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="screen">
      <header className="plain-bar">
        <a href="#/who" className="btn btn-quiet">Back</a>
        <span className="brand brand-small"><img className="brand-mark" src={`${import.meta.env.BASE_URL}icons/logo.webp`} alt="" width={32} height={32} />J.F.D.I.</span>
        <SyncDot />
      </header>
      <main className={wide ? "page page-wide" : "page"}>
        <h1 className="page-title">{title}</h1>
        {children}
      </main>
      <Version />
    </div>
  );
}

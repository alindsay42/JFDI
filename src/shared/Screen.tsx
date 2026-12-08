import type { ReactNode } from "react";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { go, type Route } from "./route.ts";
import { useEffect } from "react";
import { setFrame } from "./appearance.ts";
import { youStyle } from "./style.ts";
import { SyncDot } from "../sync/SyncCard.tsx";
import { Version } from "./Version.tsx";

const TABS: Array<{ route: Route; label: string }> = [
  { route: "today", label: "Today" },
  { route: "programme", label: "Programme" },
  { route: "progress", label: "Progress" },
  { route: "data", label: "Backup" },
];

/** A screen for one person: their colour along the top, their name (tap to change person), and the main tabs. */
export function Screen({ profile, route, children }: { profile: JFDIProfile; route: Route; children: ReactNode }) {
  // The person's colour frames the screen: the browser's bar at the top and the phone's bar at the bottom
  useEffect(() => {
    setFrame(profile.colour);
    return () => setFrame(null);
  }, [profile.colour]);
  return (
    <div className="screen you" style={youStyle(profile.colour)}>
      <header className="you-bar">
        <button type="button" className="you-name" onClick={() => go("who")} aria-label={`${profile.name}. Change person`}>
          <span className="person-initial" aria-hidden="true">{profile.name.slice(0, 1).toUpperCase()}</span>
          {profile.name}
          <span className="you-switch" aria-hidden="true">Change</span>
        </button>
        <nav className="tabs" aria-label="Main">
          {TABS.map((t) => (
            <a key={t.route} href={`#/${t.route}`} className="tab" aria-current={t.route === route ? "page" : undefined}>
              {t.label}
            </a>
          ))}
          <a href="#/dashboard" className="tab tab-wide">Dashboard</a>
        </nav>
        <SyncDot />
      </header>
      <main className="page">{children}</main>
      <Version />
    </div>
  );
}

/** A screen that doesn't belong to anyone, such as Backup before anyone has been added. */
export function PlainScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="screen">
      <header className="plain-bar">
        <a href="#/who" className="btn btn-quiet">Back</a>
        <span className="brand brand-small"><img className="brand-mark" src={`${import.meta.env.BASE_URL}icons/logo.webp`} alt="" width={32} height={32} />J.F.D.I.</span>
        <SyncDot />
      </header>
      <main className="page">
        <h1 className="page-title">{title}</h1>
        {children}
      </main>
      <Version />
    </div>
  );
}

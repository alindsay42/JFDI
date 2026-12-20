// The PC dashboard: the views down the left, one filter bar for who and when, and a side panel with the day
// or session clicked. What's shown lives in the address (#/dashboard/sessions?who=andrew&when=12w), so any
// view can be bookmarked or reopened as it was.
import { personLabel } from "../store/profiles.ts";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import { periodRange, PERIODS, PERIOD_NAMES, type PeriodKey, type Range } from "../engine/dashboard.ts";
import type { JFDIProfile } from "../formats/generated/profile.ts";
import { asProgramme } from "../formats/programme.ts";
import { setFrame } from "../shared/appearance.ts";
import { formatShortDate } from "../shared/format.ts";
import { setHash, useRouteParams, useRouteQuery } from "../shared/route.ts";
import { youStyle } from "../shared/style.ts";
import { Version } from "../shared/Version.tsx";
import { db } from "../store/db.ts";
import { localDate } from "../store/programmes.ts";
import { SyncDot } from "../sync/SyncCard.tsx";
import { DayLog, type ProgressData } from "../train/ProgressParts.tsx";
import { remember } from "./chart.ts";
import { Balance } from "./Balance.tsx";
import { Body } from "./Body.tsx";
import { Compare } from "./Compare.tsx";
import { Lifts } from "./Lifts.tsx";
import { Overview } from "./Overview.tsx";
import { ProgrammeView } from "./ProgrammeView.tsx";
import { Sessions } from "./Sessions.tsx";
import "./dashboard.css";

const VIEWS = [
  { id: "overview", name: "Overview" },
  { id: "lifts", name: "Lifts" },
  { id: "sessions", name: "Sessions" },
  { id: "body", name: "Body and wellbeing" },
  { id: "programme", name: "Programme" },
  { id: "balance", name: "Balance" },
  { id: "compare", name: "Compare" },
] as const;
export type View = (typeof VIEWS)[number]["id"];

export interface DashState {
  view: View;
  who: string;
  when: PeriodKey;
  from: string;
  to: string;
  q: string;
  /** The day open in the side panel */
  day: string;
  /** The lifts on the Lifts view, the first the one looked at in depth */
  lift: string[];
  /** What Compare sets beside the person and period: person:id, before, lastYear or block:id@from */
  vs: string;
  /** The Sessions filter: green, amber, red, ended, swaps or worse */
  only: string;
  /** A search keeps to the period ("period"), rather than the whole history */
  within: string;
}

/** A real date from the address (2026-03-01), or nothing: a bookmark with a mistyped date opens as if it had none */
function dateOr(text: string | null): string {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const d = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text ? text : "";
}

/** The dashboard's address for a state, leaving out what's at its default */
export function dashHash(s: DashState, defaultWho: string): string {
  const q = new URLSearchParams();
  if (s.who !== defaultWho) q.set("who", s.who);
  if (s.when !== "programme") q.set("when", s.when);
  if (s.when === "custom") { if (s.from) q.set("from", s.from); if (s.to) q.set("to", s.to); }
  if (s.q) q.set("q", s.q);
  if (s.lift.length) q.set("lift", s.lift.join(","));
  if (s.vs) q.set("vs", s.vs);
  if (s.only) q.set("only", s.only);
  if (s.within) q.set("within", s.within);
  if (s.day) q.set("day", s.day);
  const query = q.toString();
  return `#/dashboard/${s.view}${query ? `?${query}` : ""}`;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName));

export function Dashboard({ profiles, current }: { profiles: JFDIProfile[]; current: JFDIProfile }) {
  const params = useRouteParams();
  const query = useRouteQuery();
  const state: DashState = {
    view: VIEWS.some((v) => v.id === params[0]) ? (params[0] as View) : "overview",
    who: profiles.some((p) => p.id === query.get("who")) ? query.get("who")! : current.id,
    when: (PERIODS as readonly string[]).includes(query.get("when") ?? "") ? (query.get("when") as PeriodKey) : "programme",
    from: dateOr(query.get("from")),
    to: dateOr(query.get("to")),
    q: query.get("q") ?? "",
    day: dateOr(query.get("day")),
    lift: (query.get("lift") ?? "").split(",").filter(Boolean),
    vs: query.get("vs") ?? "",
    only: query.get("only") ?? "",
    within: query.get("within") === "period" ? "period" : "",
  };
  const profile = profiles.find((p) => p.id === state.who)!;
  // Each change starts from the last one asked for, even before the screen has caught up (keys pressed quickly)
  const stateRef = useRef(state);
  stateRef.current = state;
  const update = (change: Partial<DashState>, replace = false) => {
    stateRef.current = { ...stateRef.current, ...change };
    setHash(dashHash(stateRef.current, current.id), replace);
  };
  // Coming back to the dashboard opens it where this person left it, on this PC (not the side panel's day)
  const lastKey = `jfdi-dash-last:${current.id}`;
  const bare = params.length === 0 && [...query.keys()].length === 0;
  useEffect(() => {
    const saved = bare ? remember.get(lastKey) : null;
    if (saved && saved.startsWith("#/dashboard/")) setHash(saved, true);
  }, []);
  const here = dashHash({ ...state, day: "" }, current.id);
  useEffect(() => { if (!bare) remember.set(lastKey, here); }, [here, bare, lastKey]);
  const updateRef = useRef(update);
  updateRef.current = update;
  const search = useRef<HTMLInputElement>(null);
  // The table headings stay just under the filter bar, however tall it wraps
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => root.current?.style.setProperty("--dash-bar", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // This person's colour frames the screen
  useEffect(() => {
    setFrame(profile.colour);
    return () => setFrame(null);
  }, [profile.colour]);

  const active = profile.programmes.active;
  const data = useLiveQuery(async (): Promise<ProgressData> => {
    const programme = active ? await db.programmes.get(active.programme) : undefined;
    return {
      sessions: await db.sessions.where("profile").equals(profile.id).toArray(),
      days: await db.days.where("profile").equals(profile.id).toArray(),
      weighIns: await db.weighIns.where("profile").equals(profile.id).sortBy("date"),
      programme: programme ? asProgramme(programme) : null,
    };
  }, [profile.id, active?.programme]);

  const today = localDate(new Date());
  const range: Range | null = useMemo(
    () => (data ? periodRange(state.when, today, data.sessions, active ? { programme: active.programme, startDate: active.startDate } : null, { from: state.from, to: state.to }) : null),
    [data, state.when, state.from, state.to, today, active],
  );

  // Keys: 1 to 7 for the views, / to search, Esc to close the side panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        if (typing(e.target)) (e.target as HTMLElement).blur();
        else if (stateRef.current.day) updateRef.current({ day: "" });
        return;
      }
      if (typing(e.target)) return;
      if (e.key === "/") { e.preventDefault(); search.current?.focus(); return; }
      const view = VIEWS[Number(e.key) - 1];
      if (view) updateRef.current({ view: view.id });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const open = (date: string) => update({ day: date });
  // The side panel's width, dragged wider or narrower by its left edge, and kept for next time
  const [panelWidth, setPanelWidthState] = useState<number | null>(() => Number(remember.get("jfdi-dash-panel")) || null);
  const setPanelWidth = (w: number | null) => {
    setPanelWidthState(w);
    remember.set("jfdi-dash-panel", w ? String(w) : "");
  };

  return (
    <div className="dash you" style={youStyle(profile.colour)} ref={root}>
      <nav className="dash-rail" aria-label="Dashboard">
        <div className="dash-brand">
          <span className="brand brand-small">J.F.D.I.</span>
          <SyncDot />
        </div>
        <ul className="dash-views">
          {VIEWS.map((v, i) => (
            <li key={v.id}>
              <a href={dashHash({ ...state, view: v.id }, current.id)} aria-current={v.id === state.view ? "page" : undefined}>
                {v.name}<kbd aria-hidden="true">{i + 1}</kbd>
              </a>
            </li>
          ))}
        </ul>
        <ul className="dash-apps" aria-label="The rest of J.F.D.I.">
          <li><a href="#/today">Today</a></li>
          <li><a href="#/programme">Programmes</a></li>
          <li><a href="#/progress">Progress</a></li>
          <li><a href="#/settings">Settings</a></li>
        </ul>
      </nav>

      <div className="dash-main">
        <div className="dash-filters" role="search" ref={bar}>
          <label className="dash-field">
            <span>Who</span>
            <select value={state.who} onChange={(e) => update({ who: e.target.value, day: "" })}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{personLabel(p, profiles)}</option>)}
            </select>
          </label>
          <label className="dash-field">
            <span>When</span>
            <select value={state.when} onChange={(e) => update({ when: e.target.value as PeriodKey })}>
              {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_NAMES[p]}{!active && (p === "programme" || p === "phase" || p === "block") ? " (none on the go: the last 12 weeks)" : ""}</option>)}
            </select>
          </label>
          {state.when === "custom" && (
            <>
              <label className="dash-field"><span>From</span><input type="date" value={state.from} max={today} onChange={(e) => update({ from: e.target.value }, true)} /></label>
              <label className="dash-field"><span>To</span><input type="date" value={state.to} max={today} onChange={(e) => update({ to: e.target.value }, true)} /></label>
            </>
          )}
          {range && <span className="dash-range">{range.from ? `${formatShortDate(range.from)} to ${formatShortDate(range.to)}` : `Everything to ${formatShortDate(range.to)}`}</span>}
          <label className="dash-field dash-search">
            <span className="visually-hidden">Search sessions</span>
            <input
              ref={search}
              type="search"
              placeholder="Search notes, exercises and workouts  ( / )"
              value={state.q}
              onChange={(e) => update({ q: e.target.value, view: "sessions" }, true)}
            />
          </label>
        </div>

        <main className="dash-content">
          <h1 className="visually-hidden">{profile.name}'s dashboard: {VIEWS.find((v) => v.id === state.view)!.name}</h1>
          {data && range && state.view === "overview" && (
            <Overview profile={profile} data={data} range={range} today={today} open={open} selected={state.day} showSessions={() => update({ view: "sessions" })} showLift={(id) => update({ view: "lifts", lift: [id] })} />
          )}
          {data && range && state.view === "lifts" && (
            <Lifts data={data} range={range} open={open} selected={state.day} chosen={state.lift} choose={(lift) => update({ lift })} />
          )}
          {data && range && state.view === "body" && <Body profile={profile} data={data} range={range} today={today} open={open} />}
          {data && range && state.view === "programme" && <ProgrammeView profile={profile} data={data} range={range} today={today} open={open} />}
          {data && range && state.view === "balance" && <Balance data={data} range={range} />}
          {data && range && state.view === "compare" && (
            <Compare profiles={profiles} profile={profile} data={data} range={range} open={open} vs={state.vs} setVs={(vs) => update({ vs })} />
          )}
          {data && range && state.view === "sessions" && (
            <Sessions profile={profile} data={data} range={range} today={today} query={state.q} open={open} selected={state.day} only={state.only} setOnly={(only) => update({ only }, true)}
              periodOnly={state.within === "period"} setPeriodOnly={(on) => update({ within: on ? "period" : "" }, true)} />
          )}
        </main>
        <Version />
      </div>

      {state.day && data && (
        <aside className="dash-panel" aria-label="Details" style={panelWidth ? { width: panelWidth } : undefined}>
          <PanelEdge width={panelWidth} setWidth={setPanelWidth} />
          <DayLog key={state.day} profile={profile} date={state.day} data={data} close={() => update({ day: "" })} />
        </aside>
      )}
    </div>
  );
}

const PANEL_MIN = 340;
const panelMax = () => Math.max(PANEL_MIN, Math.round(innerWidth * 0.6));

/** The side panel's left edge: drag it, or use the arrow keys, to make the panel wider or narrower */
function PanelEdge({ width, setWidth }: { width: number | null; setWidth: (w: number | null) => void }) {
  const edge = useRef<HTMLDivElement>(null);
  const current = () => width ?? edge.current?.parentElement?.offsetWidth ?? 420;
  const clamp = (w: number) => Math.min(panelMax(), Math.max(PANEL_MIN, Math.round(w)));
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = e.clientX, was = current();
    const move = (m: PointerEvent) => setWidth(clamp(was + (from - m.clientX)));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); document.body.classList.remove("dash-resizing"); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    document.body.classList.add("dash-resizing");
  };
  return (
    <div
      ref={edge}
      className="dash-panel-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Side panel width: drag, or use the left and right arrow keys"
      aria-valuemin={PANEL_MIN}
      aria-valuemax={panelMax()}
      aria-valuenow={Math.round(current())}
      tabIndex={0}
      title="Drag to make the panel wider or narrower. Double-click to put it back."
      onPointerDown={start}
      onDoubleClick={() => setWidth(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") { e.preventDefault(); setWidth(clamp(current() + 40)); }
        else if (e.key === "ArrowRight") { e.preventDefault(); setWidth(clamp(current() - 40)); }
      }}
    />
  );
}

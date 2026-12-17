// Hash routing (#/today, #/who, #/programme/<programme>/<workout>...), so the app works from any address,
// including pull request test versions.
import { useSyncExternalStore } from "react";

export const ROUTES = ["today", "who", "progress", "settings", "programme", "session", "help", "whats-new", "equipment", "exercises", "dashboard"] as const;
/** Older addresses, still understood */
const ALIASES: Record<string, Route> = { person: "progress", history: "progress", build: "programme", data: "settings" };
export type Route = (typeof ROUTES)[number];

/** The address after the #, without any ?query (the dashboard keeps its filters there) */
const bare = (hash: string) => hash.replace(/^#\/?/, "").split("?")[0]!;
const path = () => bare(location.hash).split("/").filter(Boolean).map(decodeURIComponent);

function read(): Route {
  const [first = ""] = path();
  if (ALIASES[first]) return ALIASES[first];
  return (ROUTES as readonly string[]).includes(first) ? (first as Route) : "today";
}

// A screen with changes not saved can hold a change of address (the Back button, Change person) to ask first.
// This listener is added before any screen's, so a held change never reaches them.
let shown = location.hash;
let holdLeaving: ((leave: () => void) => void) | null = null;
addEventListener("hashchange", (e) => {
  const target = location.hash;
  if (!holdLeaving || target === shown) { shown = target; return; }
  e.stopImmediatePropagation();
  history.pushState(history.state, "", shown || location.pathname);
  holdLeaving(() => { holdLeaving = null; location.hash = target; });
});

/**
 * While set, a change of address is held and `ask` is called instead, with `leave` to go on. Returns the
 * function that stops holding.
 */
export function guardLeaving(ask: (leave: () => void) => void): () => void {
  holdLeaving = ask;
  return () => { if (holdLeaving === ask) holdLeaving = null; };
}

function subscribe(cb: () => void) {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, read);
}

/** The parts of the address after the route, such as the programme and workout ids in #/programme/p/w. */
export function useRouteParams(): string[] {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return bare(hash).split("/").filter(Boolean).slice(1).map(decodeURIComponent);
}

export function go(route: Route, ...params: string[]) {
  location.hash = `#/${[route, ...params.map(encodeURIComponent)].join("/")}`;
}

export const href = (route: Route, ...params: string[]) => `#/${[route, ...params.map(encodeURIComponent)].join("/")}`;

/** The ?query after the route, kept live */
export function useRouteQuery(): URLSearchParams {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return new URLSearchParams(hash.split("?")[1] ?? "");
}

/**
 * Changes the address. `replace` keeps it out of the back button's history (typing in a search box, say);
 * either way the screens hear of it.
 */
export function setHash(next: string, replace = false) {
  if (location.hash === next) return;
  if (!replace) { location.hash = next; return; }
  history.replaceState(history.state, "", next);
  dispatchEvent(new HashChangeEvent("hashchange"));
}

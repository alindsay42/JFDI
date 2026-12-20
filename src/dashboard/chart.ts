// Pieces the dashboard's charts share: each lift's colour and line, month labels along a time axis, the width a
// chart is drawn at, and what this PC remembers between visits.
import { useEffect, useMemo, useRef, useState } from "react";
import { rankLifts } from "../engine/lifts.ts";
import type { ProgressData } from "../train/ProgressParts.tsx";

/** Line patterns, so lifts are told apart without relying on colour */
const DASHES = ["", "7 4", "2 3", "10 3 2 3", "1 4", "6 2", "4 2 1 2", "12 4"];

/**
 * Each lift keeps its colour and line whatever the period or view: by its place among everything this person
 * has lifted, most done first, so the main lifts get the 8 distinct colours.
 */
export function useLiftLook(sessions: ProgressData["sessions"]): Map<string, { colour: string; dash: string }> {
  return useMemo(() => {
    const all = rankLifts(sessions);
    return new Map(all.map((l, i) => [l.exercise, { colour: `var(--series-${(i % 8) + 1})`, dash: DASHES[i % 8]! }]));
  }, [sessions]);
}

/** Midday on a date, as a time */
export const t = (d: string) => Date.parse(`${d}T12:00:00Z`);
const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/**
 * Labels at the 1st of months between two times: every month, then every 2nd (over 200 days), 3rd (400), 6th
 * (700) or 12th (1500). Over 300 days the first label and each January carry the year; yearly ones are just it.
 */
export function monthTicks(t0: number, t1: number): Array<{ at: number; label: string }> {
  const ticks: Array<{ at: number; label: string }> = [];
  const days = (t1 - t0) / 864e5;
  const step = days > 1500 ? 12 : days > 700 ? 6 : days > 400 ? 3 : days > 200 ? 2 : 1;
  const d = new Date(t0);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  while (step >= 6 && d.getUTCMonth() % step !== 0) d.setUTCMonth(d.getUTCMonth() + 1);
  for (; d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + step)) {
    const year = String(d.getUTCFullYear());
    const label = step === 12 ? year : days > 300 && (!ticks.length || d.getUTCMonth() === 0) ? `${month.format(d)} ${year}` : month.format(d);
    ticks.push({ at: d.getTime(), label });
  }
  return ticks;
}

/** The width an element is drawn at, kept up to date, so a chart's words stay their size */
export function useWidth(fallback: number) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** This PC's memory, which may be unavailable (a private window, say) */
export const remember = {
  get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not kept */ } },
};

/** The crown on a best: its outline, sitting just above a point */
export const crownPath = (x: number, y: number) => `M${x} ${y - 9}m-7 4v-8l3.5 4 3.5-6 3.5 6 3.5-4v8z`;

/** Up to 5 round steps covering lo to hi */
export function niceTicks(lo: number, hi: number): number[] {
  const steps = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  const step = steps.find((s) => (hi - lo) / s <= 4) ?? 20000;
  const first = Math.floor(lo / step) * step;
  return Array.from({ length: Math.round((Math.ceil(hi / step) * step - first) / step) + 1 }, (_, i) => first + i * step);
}

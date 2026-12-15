import { useEffect, useState } from "react";
import { localDate } from "../store/programmes.ts";

/**
 * The time now, moved on whenever the date changes: at midnight, and when a screen left open overnight
 * is woken, shown again or focused. So a tablet left on Today shows today, and files today's check-in today.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const check = () => setNow((was) => {
      const at = new Date();
      return localDate(at) === localDate(was) ? was : at;
    });
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    // A sleeping tablet may miss the midnight timer, so check every minute too
    const every = window.setInterval(check, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      window.clearInterval(every);
    };
  }, []);
  return now;
}

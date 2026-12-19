import { useRegisterSW } from "virtual:pwa-register/react";

// A new version never reloads by itself, so it can't interrupt a session. Everything is saved as you go,
// so updating is safe whenever the button is pressed.
/** How often an open app looks for a new version */
const CHECK_MS = 30 * 60_000;

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // Left open (a tablet that's never closed), it still looks for a new version: every half hour, and when it comes back on screen
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => { if (navigator.onLine) void registration.update().catch(() => { /* offline or the site's away */ }); };
      setInterval(check, CHECK_MS);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    },
  });

  if (!needRefresh) return null;
  return (
    <div className="update" role="status">
      <span>A new version of J.F.D.I. is ready.</span>
      <button type="button" className="btn btn-quiet" onClick={() => setNeedRefresh(false)}>Later</button>
      <button type="button" className="btn" onClick={() => void updateServiceWorker(true)}>Update</button>
    </div>
  );
}

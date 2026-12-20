// issue 394: when a search's results are no longer valid. The length always comes from the gateway: its
// expires_in_seconds counted from when the answer arrived (does not depend on the device's clock),
// else its expires_at. Nothing is shown while the time runs.
import { useEffect, useState } from "react";

/** The moment (ms since 1970) this answer expires, or null when the gateway gave no validity. */
export function searchDeadline(receivedAt: number, answer?: { expires_in_seconds?: number | null; expires_at?: string | null }): number | null {
  if (typeof answer?.expires_in_seconds === "number") return receivedAt + answer.expires_in_seconds * 1000;
  const at = answer?.expires_at ? Date.parse(answer.expires_at) : NaN;
  return Number.isFinite(at) ? at : null;
}

/** True once the wall clock has passed the deadline. It compares times instead of counting ticks, and looks
 *  again when the tab comes back, so a background tab or a sleeping computer shows it at once. */
export function useDeadlinePassed(deadline: number | null): boolean {
  const [, setPassed] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) return undefined;
    const check = () => { if (Date.now() >= deadline) setPassed(deadline); };
    const timer = window.setInterval(check, 1000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, [deadline]);
  return deadline !== null && Date.now() >= deadline;
}

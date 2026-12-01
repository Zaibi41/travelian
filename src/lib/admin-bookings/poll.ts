/** The usual refresh of bookings on screen. */
export const REFRESH_MS = 60_000;
/** The gateway ends expired holds every 30 seconds: ask often until the booking shows it, then go back to the usual. */
const AFTER_EXPIRY_MS = 10_000;
const AFTER_EXPIRY_FOR_MS = 5 * 60_000;

/** When to load again, given the expiry times of the open holds on screen: right after the next one ends, every few
 *  seconds just after that (so the booking changes to Expired by itself), otherwise every minute. */
export function pollAtExpiry(expiries: (string | null | undefined)[], now = Date.now()) {
  let wait = REFRESH_MS;
  for (const value of expiries) {
    const left = value ? new Date(value).getTime() - now : NaN;
    if (!Number.isFinite(left)) continue;
    if (left > 0) wait = Math.min(wait, left + 1000);
    else if (left > -AFTER_EXPIRY_FOR_MS) wait = Math.min(wait, AFTER_EXPIRY_MS);
  }
  return wait;
}

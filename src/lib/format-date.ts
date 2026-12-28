// The one way the app writes a date (#467, #468): "21 Dec 2026", with "14:05" after it where the time matters.
// Display only: API values, addresses and stored data keep their own formats.

const WRITTEN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Value = string | Date | null | undefined;

function parts(value: Value, timeZone?: string) {
  if (!value) return null;
  // A date (or date and time) with no time zone is shown as written: the same day everywhere.
  const written = typeof value === "string" ? WRITTEN.exec(value) : null;
  if (written) {
    const [, year, month, day, hour, minute] = written;
    if (!MONTHS[Number(month) - 1]) return null;
    return { day: `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`, time: hour ? `${hour}:${minute}` : "" };
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const read = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(part => [part.type, part.value]));
  return { day: `${read.day} ${MONTHS[Number(read.month) - 1]} ${read.year}`, time: `${read.hour}:${read.minute}` };
}

/** What can't be read is shown as it came. */
const asSent = (value: Value) => (typeof value === "string" ? value : "");

/** "21 Dec 2026". `timeZone` only matters for a moment in time (e.g. "Asia/Karachi"). */
export const formatDate = (value: Value, timeZone?: string) => parts(value, timeZone)?.day ?? asSent(value);

/** "21 Dec 2026, 14:05"; the date alone when the value has no time. */
export function formatDateAndTime(value: Value, timeZone?: string) {
  const read = parts(value, timeZone);
  return read ? [read.day, read.time].filter(Boolean).join(", ") : asSent(value);
}

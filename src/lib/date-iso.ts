import { format, isValid, parseISO } from "date-fns";

// Form dates are kept and sent as ISO yyyy-MM-dd and shown day first ("24 Nov 2026") everywhere.

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const isoToDate = (iso?: string | null) => (iso && ISO.test(iso) && isValid(parseISO(iso)) ? parseISO(iso) : undefined);
export const dateToIso = (date: Date) => format(date, "yyyy-MM-dd");

/** "2026-11-24" -> "24 Nov 2026"; "" when empty. */
export const formatPickedDate = (iso?: string | null) => {
  const date = isoToDate(iso);
  return date ? format(date, "d MMM yyyy") : "";
};

/** Today as ISO, in the browser's own day. */
export const todayIso = () => dateToIso(new Date());

/** The ISO day `days` after (or before) `iso`. */
export const addDaysIso = (iso: string, days: number) => {
  const [year, month, day] = iso.split("-").map(Number);
  return dateToIso(new Date(year, month - 1, day + days));
};

/** What a person types -> "14-03-1990" (day, month, year; dashes added). Digits only ("14031990"), "14/03/1990",
 *  "14 03 1990" and "1/8/1990" all work; a day or month typed with one digit and a separator after it is padded.
 *  Read one character at a time, so it works while typing: a digit past a full day or month starts the next part. */
export function maskDayFirst(raw: string) {
  const sizes = [2, 2, 4];
  const parts = ["", "", ""];
  let at = 0;
  for (const char of raw) {
    if (/\d/.test(char)) {
      if (parts[at].length === sizes[at] && at < 2) at += 1;
      if (parts[at].length < sizes[at]) parts[at] += char;
    } else if (/[\s/.-]/.test(char) && parts[at] && at < 2) {
      parts[at] = parts[at].padStart(2, "0");
      at += 1;
    }
  }
  const text = parts.filter(Boolean).join("-");
  return at > 0 && !parts[at] ? `${text}-` : text;
}

/** "14-03-1990" (or with / or spaces) -> "1990-03-14" when it is a real day, else undefined. */
export function dayFirstToIso(text: string) {
  const match = text.trim().match(/^(\d{2})[\s/.-](\d{2})[\s/.-](\d{4})$/);
  if (!match) return undefined;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = isoToDate(iso);
  return date && dateToIso(date) === iso ? iso : undefined;
}

/** "1990-03-14" -> "14-03-1990" (what the field shows); "" when empty or not a date. */
export const isoToDayFirst = (iso?: string | null) => (isoToDate(iso) ? (iso as string).split("-").reverse().join("-") : "");

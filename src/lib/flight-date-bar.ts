import { addDays } from "date-fns";

const startOfLocalDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Seven bookable dates: 3 before and 3 after the selected one. Past dates are never offered, so near today the
 *  seven start today. Shared by the website's results page and the admin's flight search. */
export function flightDateBarDays(selected: Date, today: Date = new Date()): { date: Date }[] {
  const todayStart = startOfLocalDay(today);
  const chosen = startOfLocalDay(selected);
  const daysFromToday = Math.max(0, Math.floor((chosen.getTime() - todayStart.getTime()) / 86400000));
  const start = chosen <= todayStart ? todayStart : addDays(chosen, -Math.min(3, daysFromToday));
  return Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i) }));
}

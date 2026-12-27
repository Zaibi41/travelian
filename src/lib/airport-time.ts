// An airport's clock time with its UTC offset, so a flight's length can be worked out across time zones.
// Zones come from the airport's country (src/data/airports.json). Only countries with one time zone are listed:
// for any other airport the offset is unknown and no duration is shown, rather than a wrong one.
import { airportByCode } from "@/data/airports";

const COUNTRY_ZONES: Record<string, string> = {
  PK: "Asia/Karachi", SA: "Asia/Riyadh", AE: "Asia/Dubai", OM: "Asia/Muscat", QA: "Asia/Qatar", BH: "Asia/Bahrain",
  KW: "Asia/Kuwait", IQ: "Asia/Baghdad", IR: "Asia/Tehran", JO: "Asia/Amman", LB: "Asia/Beirut", EG: "Africa/Cairo",
  TR: "Europe/Istanbul", AZ: "Asia/Baku", UZ: "Asia/Tashkent", TJ: "Asia/Dushanbe", KG: "Asia/Bishkek", KZ: "Asia/Almaty",
  AF: "Asia/Kabul", IN: "Asia/Kolkata", LK: "Asia/Colombo", NP: "Asia/Kathmandu", BD: "Asia/Dhaka", MV: "Indian/Maldives",
  TH: "Asia/Bangkok", MY: "Asia/Kuala_Lumpur", SG: "Asia/Singapore", CN: "Asia/Shanghai", GB: "Europe/London",
  FR: "Europe/Paris", DE: "Europe/Berlin", IT: "Europe/Rome", NL: "Europe/Amsterdam",
};

export type CountryLookup = (code: string) => string | undefined;
const countryOf: CountryLookup = (code) => airportByCode(code)?.country;

/** Minutes the zone is ahead of UTC at that moment. */
function offsetAt(zone: string, moment: number) {
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(moment).map(({ type, value }) => [type, Number(value)]));
  return (Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - moment) / 60000;
}

/** "2027-01-01 03:25" at LHE -> "2027-01-01T03:25+05:00"; undefined when the time or the airport's zone is unknown. */
export function airportTimestamp(local: string | undefined, airport: string | undefined, lookup: CountryLookup = countryOf) {
  const match = String(local ?? "").match(/^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})/);
  const zone = COUNTRY_ZONES[lookup(String(airport ?? "")) ?? ""];
  if (!match || !zone) return undefined;
  const [, y, mo, d, h, mi] = match.map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offset = offsetAt(zone, wall - offsetAt(zone, wall) * 60000);
  const two = (value: number) => String(Math.floor(value)).padStart(2, "0");
  const size = Math.abs(offset);
  return `${match[1]}-${match[2]}-${match[3]}T${two(h)}:${two(mi)}${offset < 0 ? "-" : "+"}${two(size / 60)}:${two(size % 60)}`;
}

/** The timestamp carries its offset, so it can be subtracted from another one. */
export const hasOffset = (value: string | null | undefined) => /T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(String(value ?? ""));

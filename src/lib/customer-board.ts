// Customer board (gateway /v1/customer-board, travelian#474). The gateway scopes the cards (an agency its own, back
// office Travelian's), checks the linked customer and quotation and sends the follow-up reminder.
import { gatewayDelete, gatewayGet, gatewayPatch, gatewayPost } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";
import { formatDateAndTime } from "@/lib/format-date";

export type Board = components["schemas"]["Board"];
export type BoardCard = components["schemas"]["BoardCard"];
export type BoardCardInput = components["schemas"]["BoardCardCreate"];
export type BoardStage = BoardCard["stage"];

export const BOARD_PATH = "/admin/customers/board";
export const BOARD_KEY = ["customer-board"] as const;
export const BOARD_STAGES: { value: BoardStage; label: string }[] = [
  { value: "enquiry", label: "Enquiry" },
  { value: "quoted", label: "Quoted" },
  { value: "accepted", label: "Accepted" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];
const unavailableMessage = "The customer board can't be reached right now. Try again in a minute.";
const saveMessage = "Nothing was saved: the server didn't answer. Try again in a minute.";

export const fetchBoard = (signal?: AbortSignal) => gatewayGet("/v1/customer-board", undefined, { signal, unavailableMessage });
export const createBoardCard = (body: BoardCardInput) => gatewayPost("/v1/customer-board", body, { unavailableMessage: saveMessage });
export const updateBoardCard = (id: string, body: components["schemas"]["BoardCardUpdate"]) =>
  gatewayPatch("/v1/customer-board/{card_id}", body, { pathParams: { card_id: id }, unavailableMessage: saveMessage });
export const deleteBoardCard = (id: string) =>
  gatewayDelete("/v1/customer-board/{card_id}", { pathParams: { card_id: id }, unavailableMessage: saveMessage });

/** A card is due on its follow-up date and overdue after it, while it is still open. */
export function followUpState(card: BoardCard, today: string): "due" | "overdue" | null {
  if (!card.follow_up_on || card.stage === "won" || card.stage === "lost") return null;
  if (card.follow_up_on === today) return "due";
  return card.follow_up_on < today ? "overdue" : null;
}

// Ticketing time limits are kept with their offset and always written in Pakistan time (no daylight saving).
const PKT = "Asia/Karachi";
export const REMIND_OPTIONS = [
  { value: "1", label: "1 hour before" },
  { value: "3", label: "3 hours before" },
  { value: "6", label: "6 hours before" },
  { value: "24", label: "24 hours before" },
  { value: "48", label: "48 hours before" },
];
export const toPakistanInstant = (date: string, time: string) => `${date}T${time}:00+05:00`;
export const formatTimeLimit = (instant: string) => formatDateAndTime(instant, PKT);
/** The instant as the Pakistan date (yyyy-mm-dd) and time (HH:MM) the form fields take. */
export function pakistanParts(instant: string) {
  const shifted = new Date(new Date(instant).getTime() + 5 * 3_600_000).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}
/** Open cards with a ticketing time limit, the nearest (or longest passed) first. */
export const openTimeLimits = (cards: BoardCard[]) => cards
  .filter((card): card is BoardCard & { ticket_by: string } => !!card.ticket_by && card.stage !== "won" && card.stage !== "lost")
  .sort((a, b) => Date.parse(a.ticket_by) - Date.parse(b.ticket_by));

/** wa.me wants the country code: a Pakistani number written 03… becomes 923…. */
export function whatsappDigits(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  return digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
}

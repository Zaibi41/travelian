// Customer board (gateway /v1/customer-board, travelian#474). The gateway scopes the cards (an agency its own, back
// office Travelian's), checks the linked customer and quotation and sends the follow-up reminder.
import { gatewayDelete, gatewayGet, gatewayPatch, gatewayPost } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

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

/** wa.me wants the country code: a Pakistani number written 03… becomes 923…. */
export function whatsappDigits(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  return digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
}

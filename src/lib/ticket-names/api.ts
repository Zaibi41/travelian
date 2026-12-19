// Ticket names for passengers with one name on the passport (issue 333). Data: travelian-api-gateway only.
// The gateway makes the ticket name from each airline's rule; the browser only shows it for staff to confirm.

import { gatewayDelete, gatewayGet, gatewayPost, gatewayPut, type GatewayOptions } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

type Schemas = components["schemas"];
export type TicketNameRule = Schemas["TicketNameRule"];
export type TicketNameRuleInput = Schemas["TicketNameRuleInput"];
export type TicketNamePreview = Schemas["TicketNamePreview"];
export type PassengerTicketName = Schemas["PassengerTicketName"];

export const listTicketNameRules = (options?: GatewayOptions) => gatewayGet("/v1/admin/airline-ticket-name-rules", undefined, options);

export const saveTicketNameRule = (airlineCode: string, body: TicketNameRuleInput) =>
  gatewayPut("/v1/admin/airline-ticket-name-rules/{airline_code}", body, { pathParams: { airline_code: airlineCode.trim().toUpperCase() } });

export const deleteTicketNameRule = (airlineCode: string) =>
  gatewayDelete("/v1/admin/airline-ticket-name-rules/{airline_code}", { pathParams: { airline_code: airlineCode.trim().toUpperCase() } });

/** The final ticket name per single-name passenger and airline, any stop (no rule) and the UAE warning. */
export const previewTicketNames = (body: Schemas["TicketNamePreviewRequest"]) => gatewayPost("/v1/live-ticketing/flights/ticket-names", body);

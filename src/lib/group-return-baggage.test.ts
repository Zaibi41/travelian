import { describe, expect, it } from "vitest";
import { groupReturnBaggage, groupTicketWhatsAppMessage, normalizeGroupTicket } from "./group-ticketing";
import { groupTicketToFlight } from "./provider-systems";

// Issue 441: SV 732 came with "23+23+07" on the way back (two checked bags and 7 kg hand carry) and showed as "23+23 kg".
const ticket = normalizeGroupTicket({
  id: "1", sector: "LHE-JED-LHE", baggage: "23+07",
  details: [
    { flight_no: "SV733", origin: "LHE", destination: "JED", baggage: "23+07" },
    { flight_no: "SV732", origin: "JED", destination: "LHE", baggage: "23+23+07" },
  ],
});
const withDirections = { ...ticket, itinerary: ticket.itinerary!.map((leg, index) => ({ ...leg, direction: index ? "return" as const : "outbound" as const })) };

describe("return group fare with another allowance on the way back", () => {
  it("reads two checked bags and hand carry, never one total", () => {
    expect(ticket.itinerary!.map(leg => leg.baggage)).toEqual(["7+23 kg", "7+23+23 kg"]);
  });

  it("shows outbound and return apart on the card, in its details and in the WhatsApp message", () => {
    expect(groupReturnBaggage(withDirections)?.map(way => `${way.label} ${way.baggage.short}`)).toEqual(["Outbound 7+23 kg", "Return 7+23+23 kg"]);
    expect(groupTicketToFlight(withDirections).fareOptions![0].legBags?.map(leg => leg.bags)).toEqual(["7+23 kg", "7+23+23 kg"]);
    const message = groupTicketWhatsAppMessage("Umrah", withDirections);
    expect(message).toContain("Outbound baggage: 7+23 kg");
    expect(message).toContain("Return baggage: 7+23+23 kg");
  });

  it("keeps one line when both directions are the same", () => {
    const same = { ...withDirections, itinerary: withDirections.itinerary.map(leg => ({ ...leg, baggage: "7+23 kg" })) };
    expect(groupReturnBaggage(same)).toBeNull();
    expect(groupTicketToFlight(same).fareOptions![0].legBags).toBeUndefined();
  });
});

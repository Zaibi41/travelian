import { describe, expect, it } from "vitest";
import { resultRows, type GroupInventory } from "./group-ticketing";
import { groupShareMessage, whatsappShareUrl } from "./share";

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });

describe("WhatsApp share link", () => {
  it("opens WhatsApp with the whole message encoded", () => {
    const url = whatsappShareUrl("A & B\nRs 1,000");
    expect(url).toBe("https://wa.me/?text=A%20%26%20B%0ARs%201%2C000");
  });
});

describe("Share a group fare (issue 331)", () => {
  const leg = (direction: string, flight_number: string, origin: string, destination: string, departure_date: string, departure_time: string, arrival_time: string) =>
    ({ direction, flight_number, origin, destination, departure_date, departure_time, arrival_time, arrival_date: departure_date });
  const group = { sector: "LHE - JED", airline: "Airblue", tickets: [{
    id: "t1", departure_date: "2027-01-05", departure_time: "06:40", sector: "LHE - JED", airline: "Airblue", flight_number: "PA1", remaining: 9,
    baggage: "30", hand_carry: "7", meal: "Yes", selling_price: rs(150_000), supplier_cost: rs(140_000), margin: rs(10_000),
    group_source: { provider_name: "Skypass", supplier_pnr: "I3LIL5", supplier_group_id: "77" },
    legs: [leg("outbound", "PA1", "LHE", "DXB", "2027-01-05", "06:40", "09:00"), leg("outbound", "PA2", "DXB", "JED", "2027-01-05", "11:00", "13:00"),
      leg("return", "PA9", "JED", "LHE", "2027-01-20", "20:00", "03:00")],
  }] } as unknown as GroupInventory;

  it("each leg with its own date, time and route; selling price per adult; no supplier, PNR, cost or margin", () => {
    const message = groupShareMessage(resultRows([group])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to DXB\nDeparts: Tue 5 Jan 2027, 06:40\nArrives: 09:00");
    expect(message).toContain("PA2: DXB to JED");
    expect(message).toContain("Return flight\nPA9: JED to LHE\nDeparts: Wed 20 Jan 2027, 20:00");
    expect(message).toContain("Non-refundable and non-changeable");
    expect(message).toContain("Price per adult: Rs 150,000");
    expect(message).toContain("subject to availability");
    expect(message).toContain("+92 324 4440014");
    expect(message).not.toMatch(/Skypass|I3LIL5|PNR|77|140,000|10,000|supplier/i);
  });

  const oneWay = (legs: unknown[]) => ({ ...group, tickets: [{ ...group.tickets[0], legs }] }) as unknown as GroupInventory;

  it("one-way direct: a single flight, no outbound/return headings", () => {
    const message = groupShareMessage(resultRows([oneWay([leg("outbound", "PA1", "LHE", "JED", "2027-01-05", "06:40", "09:00")])])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to JED\nDeparts: Tue 5 Jan 2027, 06:40\nArrives: 09:00");
    expect(message).not.toMatch(/Return flight|Outbound flight|Skypass|I3LIL5|140,000/);
  });

  it("connecting one-way: every leg listed with its own date, time and route", () => {
    const message = groupShareMessage(resultRows([oneWay([
      leg("outbound", "PA1", "LHE", "DXB", "2027-01-05", "06:40", "09:00"), leg("outbound", "PA2", "DXB", "JED", "2027-01-05", "11:00", "13:00")])])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to DXB");
    expect(message).toContain("PA2: DXB to JED\nDeparts: Tue 5 Jan 2027, 11:00\nArrives: 13:00");
    expect(message).not.toContain("Return flight");
  });
});

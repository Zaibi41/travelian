import { phoneCodes } from "@/data/phone-codes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookGroupFare, countryCode, getPublicBooking, searchPublicGroups, searchPublicGroupsWithExpiry, toGatewayPassenger, GATEWAY_GROUP_PROVIDER, isPayFastReturn, PublicBookingError } from "./public-booking";
import { groupTicketToFlight } from "@/lib/provider-systems";
import { renewSession } from "@/lib/session-renewal";

vi.mock("@/lib/session-renewal", () => ({ renewSession: vi.fn(async () => false) }));

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("VITE_TRAVELIAN_GATEWAY_BASE_URL", "https://api.example.test");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("public booking client", () => {
  it("turns the form's country names and titles into what the gateway needs", () => {
    expect(countryCode("Pakistan")).toBe("PAK");
    expect(countryCode("pak")).toBe("PAK");
    expect(countryCode("")).toBeUndefined();
    // Every name the country picker shows maps to a code (aliases: "UAE", "Turkey", "Vietnam", "South Korea").
    for (const { country } of phoneCodes) expect(countryCode(country), country).toMatch(/^[A-Z]{3}$/);
    const passenger = toGatewayPassenger({ title: "ms", firstName: " Sara ", lastName: "Khan", gender: "female", dob: "1990-01-01",
      docNumber: "ab 1234567", nationality: "Pakistan", expiryDate: "2030-01-01" });
    expect(passenger).toMatchObject({ type: "ADT", title: "MISS", first_name: "Sara", gender: "F", document_number: "AB1234567",
      nationality: "PAK", document_country: "PAK", id_type: "PSPT" });
    expect(passenger).not.toHaveProperty("document_issue_date");
    expect(toGatewayPassenger({ title: "mr", firstName: "Ali", lastName: "Khan", issueDate: "2021-05-04" }))
      .toMatchObject({ document_issue_date: "2021-05-04" });
  });

  it("passes on the gateway's flag that a group fare needs the passport issue date", async () => {
    fetchMock.mockReturnValueOnce(json({ data: [{ id: "g1", tickets: [
      { id: "t-issue", needs_passport_issue_date: true, selling_price: { amount_minor: 100000, currency: "PKR" } },
      { id: "t-plain", selling_price: { amount_minor: 100000, currency: "PKR" } },
    ] }] }));
    const [withIssue, plain] = await searchPublicGroups({});
    expect(withIssue.needsPassportIssueDate).toBe(true);
    expect(plain).not.toHaveProperty("needsPassportIssueDate");
  });

  it("maps the gateway's public group fares to the existing group ticket shape, prices from the gateway", async () => {
    fetchMock.mockReturnValueOnce(json({ data: [{ id: "g1", sector: "ISB - JED", airline: "Fly Jinnah", logo_url: "/v1/logos/abc", tickets: [{
      id: "t-1", sector: "ISB - JED", flight_number: "9P700", departure_date: "2026-12-02", baggage: "20", hand_carry: "10",
      legs: [{ direction: "outbound", flight_number: "9P700", origin: "ISB", destination: "JED", departure_date: "2026-12-02", departure_time: "06:40", arrival_time: "10:05" },
             { direction: "return", flight_number: "9P701", origin: "JED", destination: "ISB", departure_date: "2026-12-21", departure_time: "11:05", arrival_time: "18:05" }],
      selling_price: { amount_minor: 17800000, currency: "PKR" },
    }, { id: "t-unpriced", legs: [] }] }] }));
    const tickets = await searchPublicGroups({ origin: "ISB", adults: 2 });
    const [request] = fetchMock.mock.calls;
    expect(request[0]).toBe("https://api.example.test/v1/public/group-ticketing/search");
    expect(JSON.parse(request[1].body)).toEqual({ origin: "ISB", destination: null, departure_date: null, adults: 2 });
    expect(request[1].headers.Authorization).toBeUndefined(); // a guest: no token
    expect(tickets).toHaveLength(1); // a fare without a price is not offered
    expect(tickets[0]).toMatchObject({ id: "t-1", provider: GATEWAY_GROUP_PROVIDER, fare: 178000, tripType: "round-trip", returnDate: "2026-12-21",
      baggage: "10+20 kg", airlineLogo: "https://api.example.test/v1/logos/abc" });
  });

  it("passes on the gateway's validity of a group search (issue 395)", async () => {
    fetchMock.mockReturnValueOnce(json({ expires_in_seconds: 600, data: [] }));
    expect(await searchPublicGroupsWithExpiry({})).toEqual({ tickets: [], expiresInSeconds: 600 });
  });

  it("searches with children and infants and keeps the party total or the adults-only flag (gateway#105)", async () => {
    const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
    fetchMock.mockReturnValueOnce(json({ data: [{ id: "g1", tickets: [
      { id: "t-all", selling_price: money(100_000), party_total: money(280_000) },
      { id: "t-adult", selling_price: money(90_000), only_adult_fares: true },
    ] }] }));
    const [all, adultOnly] = await searchPublicGroups({ adults: 2, children: 1, infants: 1 });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ adults: 2, children: 1, infants: 1 });
    expect(all.partyTotal).toBe(280_000);
    expect(groupTicketToFlight(all).fareOptions?.[0]).toMatchObject({ allTravelersTotal: 280_000 });
    expect(adultOnly.onlyAdultFares).toBe(true);
    expect(groupTicketToFlight(adultOnly).fareOptions?.[0]).toMatchObject({ onlyAdultFares: true });
    expect(groupTicketToFlight(adultOnly).fareOptions?.[0].allTravelersTotal).toBeUndefined(); // never an adult price for a child
  });

  it("keeps the Test flight mark of the test group (travelian#432)", async () => {
    const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
    fetchMock.mockReturnValueOnce(json({ data: [{ id: "g1", tickets: [{ id: "t-test", selling_price: money(20), test: true }, { id: "t-real", selling_price: money(90_000) }] }] }));
    const [test, real] = await searchPublicGroups({ adults: 1 });
    expect(groupTicketToFlight(test)).toMatchObject({ testFlight: true });
    expect(groupTicketToFlight(real).testFlight).toBeUndefined();
  });

  it("books each traveler with their own type and the counts (a request when children or infants come)", async () => {
    fetchMock.mockReturnValueOnce(json({ reference: "TRV-G-1", access_token: "t", booking: { status: "requested" } }, 201));
    const person = { title: "mr", firstName: "Ali", lastName: "Khan", dob: "1990-01-01", docNumber: "AB1234567" };
    await bookGroupFare({ ticketId: "t-all", fareTermsAcknowledged: true, contact: { firstName: "Ali", lastName: "Khan", phone: "+923001234567" },
      passengers: [person, { ...person, type: "CHD", title: "master", firstName: "Omar" }, { ...person, type: "INF", title: "miss", firstName: "Sara" }] });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ adults: 1, children: 1, infants: 1 });
    expect(body.passengers.map((p: { type: string }) => p.type)).toEqual(["ADT", "CHD", "INF"]);
  });

  it("sends a signed-in user's token on the group search and booking only (the gateway adds the Rs 10 test fare for a Super Admin)", async () => {
    localStorage.setItem("travelian.session.v1", JSON.stringify({ email: "admin@example.invalid", name: "A", createdAt: "", accessToken: "tok-1", expiresAt: Date.now() + 60_000 }));
    try {
      fetchMock.mockReturnValueOnce(json({ data: [] }));
      await searchPublicGroups({});
      expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer tok-1");
      fetchMock.mockReturnValueOnce(json({ detail: "Booking not found.", code: "not_found" }, 404));
      await getPublicBooking("TRV-G-1", "secret-token").catch(() => undefined);
      expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
      localStorage.setItem("travelian.session.v1", JSON.stringify({ email: "admin@example.invalid", name: "A", createdAt: "", accessToken: "old", expiresAt: Date.now() - 1 }));
      fetchMock.mockReturnValueOnce(json({ data: [] }));
      await searchPublicGroups({});
      expect(renewSession).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[2][1].headers.Authorization).toBeUndefined(); // expired and not renewed: sent as a guest
      vi.mocked(renewSession).mockImplementationOnce(async () => {
        localStorage.setItem("travelian.session.v1", JSON.stringify({ email: "admin@example.invalid", name: "A", createdAt: "", accessToken: "renewed", expiresAt: Date.now() + 3_600_000 }));
        return true;
      });
      fetchMock.mockReturnValueOnce(json({ data: [] }));
      await searchPublicGroups({});
      expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe("Bearer renewed"); // expired: renewed first, as the admin does
    } finally {
      localStorage.removeItem("travelian.session.v1");
    }
  });

  it("opens a booking only with its private token and reports the gateway's message", async () => {
    fetchMock.mockReturnValueOnce(json({ detail: "Booking not found.", code: "not_found" }, 404));
    await expect(getPublicBooking("TRV-G-1", "secret-token")).rejects.toMatchObject({ status: 404, message: "Booking not found.", code: "not_found" });
    expect(fetchMock.mock.calls[0][1].headers["X-Booking-Token"]).toBe("secret-token");
    expect(new PublicBookingError("x", 0)).toBeInstanceOf(Error);
  });

  it("recognises PayFast's return parameters", () => {
    expect(isPayFastReturn(new URLSearchParams("ref=TRV-G-1&basket_id=B&err_code=000&validation_hash=h"))).toBe(true);
    expect(isPayFastReturn(new URLSearchParams("ref=TRV-G-1"))).toBe(false);
  });
});

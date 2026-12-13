import { beforeEach, describe, expect, it, vi } from "vitest";

const addDocument = vi.hoisted(() => vi.fn());
vi.mock("@/lib/saved-people/api", async importOriginal => ({ ...(await importOriginal<object>()), addDocument }));

import { GatewayError } from "@/lib/gateway/client";
import { initialTravelers, saveNewDocuments, type BookingCustomer } from "./BookingHoldForm";

// Made-up values.
const CNIC_ONLY = { id: "p-1", first_name: "Test", last_name: "Person", documents: [{ id: "d-1", id_type: "NATI", document_country: "PAK", document_number: "35202-1234567-1" }] };
const customer = (patch: Partial<BookingCustomer> = {}): BookingCustomer => ({
  first_name: "Test", last_name: "Person", phone: "", email: "", id_type: "PSPT", document_number: "", alsoAdult1: false, save: true, saved: null, ...patch,
});

beforeEach(() => addDocument.mockReset().mockResolvedValue({}));

describe("issue 316: a document typed on the booking is added to the picked customer", () => {
  it("a passport for a customer with only an ID card is added to their profile", async () => {
    const [traveler] = initialTravelers({ adults: 1, children: 0, infants: 0 });
    traveler.picked = CNIC_ONLY as never;
    traveler.details = { ...traveler.details, docType: "passport", docNumber: "ab1234567", issuanceCountry: "PAK", expiryDate: "2031-01-01" };
    await saveNewDocuments({ customer: customer(), travelers: [traveler] });
    expect(addDocument).toHaveBeenCalledWith("p-1", { id_type: "PSPT", document_country: "PAK", document_number: "AB1234567",
      document_expiry: "2031-01-01", document_issue_date: null });
  });

  it("nothing is added when the document is already saved, or nobody was picked", async () => {
    const [traveler] = initialTravelers({ adults: 1, children: 0, infants: 0 });
    traveler.picked = CNIC_ONLY as never;
    traveler.details = { ...traveler.details, docType: "cnic", docNumber: "3520212345671" };
    const [unpicked] = initialTravelers({ adults: 1, children: 0, infants: 0 });
    unpicked.details = { ...unpicked.details, docType: "passport", docNumber: "AB1234567", issuanceCountry: "PAK", expiryDate: "2031-01-01" };
    await saveNewDocuments({ customer: customer(), travelers: [traveler, unpicked] });
    expect(addDocument).not.toHaveBeenCalled();
  });

  it("a refused document never stops the booking", async () => {
    const refused = new GatewayError("unavailable", "raw", 409, "document_belongs_to_another_person");
    addDocument.mockRejectedValueOnce(refused);
    const [traveler] = initialTravelers({ adults: 1, children: 0, infants: 0 });
    traveler.picked = CNIC_ONLY as never;
    traveler.details = { ...traveler.details, docType: "passport", docNumber: "AB1234567", issuanceCountry: "PAK", expiryDate: "2031-01-01" };
    await expect(saveNewDocuments({ customer: customer(), travelers: [traveler] })).resolves.toBeUndefined();
    expect(addDocument).toHaveBeenCalledTimes(1);
  });
});

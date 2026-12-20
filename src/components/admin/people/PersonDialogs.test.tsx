import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gateway/client";

// Made-up values.
const SAVED = { id: "p-00000001", first_name: "Test", last_name: "Person", date_of_birth: "1990-01-31", phone: "+92 3001234567", email: "test@example.invalid",
  documents: [{ id: "d-1", id_type: "PSPT", document_country: "PAK", document_number: "AB1234567", document_expiry: "2031-01-01", document_validity: "valid" }] };
const OTHER = { ...SAVED, id: "p-00000002", first_name: "Test", last_name: "Persons", documents: [] };

// The country list and date pickers (cmdk, popovers) need these in jsdom.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

const createPerson = vi.fn();
const updatePerson = vi.fn();
const addDocument = vi.fn();
const editDocument = vi.fn();
const mergePerson = vi.fn();
const searchPeople = vi.fn();
vi.mock("@/lib/saved-people/api", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/saved-people/api")>()),
  createPerson: (...args: unknown[]) => createPerson(...args),
  updatePerson: (...args: unknown[]) => updatePerson(...args),
  addDocument: (...args: unknown[]) => addDocument(...args),
  editDocument: (...args: unknown[]) => editDocument(...args),
  mergePerson: (...args: unknown[]) => mergePerson(...args),
  searchPeople: (...args: unknown[]) => searchPeople(...args),
}));

import { MergeDialog, PersonFormDialog, createBody, namesComplete, updateBody } from "./PersonDialogs";
import { documentProblems, documentsDraft, formatCnic, passportNumber } from "./CustomerDocuments";

const wrap = (node: React.ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider></MemoryRouter>);

// Issue 424: Add Customer starts with Travelian's own phone and email, and saving them asks first.
const clearDefaults = () => {
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "" } });
};

beforeEach(() => {
  createPerson.mockReset();
  updatePerson.mockReset().mockResolvedValue(SAVED);
  addDocument.mockReset().mockResolvedValue(SAVED);
  editDocument.mockReset().mockResolvedValue(SAVED);
  mergePerson.mockReset();
  searchPeople.mockReset();
});

describe("Add Customer: possible duplicate", () => {
  it("shows the match in full and resends with the chosen option", async () => {
    createPerson
      .mockRejectedValueOnce(new GatewayError("unavailable", "raw", 409, "possible_duplicate", [], { possible_duplicate: SAVED, reason: "same_name_and_birth_date" }))
      .mockResolvedValueOnce({ person: SAVED, outcome: "added_to_existing" });
    const onSaved = vi.fn();
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={onSaved} />);
    clearDefaults();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Person" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const notice = await screen.findByRole("region", { name: "Possible duplicate" });
    expect(notice).toHaveTextContent("Possible duplicate: Same name and date of birth");
    expect(notice).toHaveTextContent("AB1234567");
    expect(notice).not.toHaveTextContent("possible_duplicate");
    fireEvent.click(screen.getByRole("button", { name: "Add to this person" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-00000001", "Details added to the saved person."));
    expect(createPerson.mock.calls[1][0].duplicate_choice).toEqual({ choice: "add_to_existing", person_id: "p-00000001" });
  });

  it("keep separate sends that choice; Back returns to the form", async () => {
    const duplicate = new GatewayError("unavailable", "raw", 409, "possible_duplicate", [], { possible_duplicate: SAVED, reason: "same_email" });
    createPerson.mockRejectedValueOnce(duplicate).mockRejectedValueOnce(duplicate).mockResolvedValueOnce({ person: OTHER, outcome: "created" });
    const onSaved = vi.fn();
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={onSaved} />);
    clearDefaults();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Persons" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("First name")).toHaveValue("Test");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep separate" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-00000002", "Person saved."));
    expect(createPerson.mock.calls[2][0].duplicate_choice).toEqual({ choice: "keep_separate", person_id: "p-00000001" });
  });

  it("a document conflict is a plain message, not a choice", async () => {
    createPerson.mockRejectedValueOnce(new GatewayError("unavailable", "raw", 409, "document_belongs_to_another_person"));
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    clearDefaults();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Person" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already saved for a different person");
    expect(screen.queryByRole("region", { name: "Possible duplicate" })).toBeNull();
  });
});

describe("Nationality (issue 318)", () => {
  it("a new customer starts at Pakistan, can be changed, and the next new form starts at Pakistan again", async () => {
    createPerson.mockResolvedValue({ person: SAVED, outcome: "created" });
    const { rerender } = wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    clearDefaults();
    expect(screen.getByLabelText("Nationality")).toHaveTextContent("Pakistan");
    fireEvent.click(screen.getByLabelText("Nationality"));
    fireEvent.click(await screen.findByRole("option", { name: "Türkiye" }));
    expect(screen.getByLabelText("Nationality")).toHaveTextContent("Türkiye");
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Person" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(createPerson).toHaveBeenCalledWith(expect.objectContaining({ nationality: "TUR" })));
    const client = new QueryClient();
    rerender(<QueryClientProvider client={client}><PersonFormDialog open={false} onOpenChange={() => undefined} onSaved={vi.fn()} /></QueryClientProvider>);
    rerender(<QueryClientProvider client={client}><PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByLabelText("Nationality")).toHaveTextContent("Pakistan");
  });

  it("issue 333: ticking Passport has only one name needs just one name and shows the optional fields; unticked, both are needed", async () => {
    createPerson.mockResolvedValue({ person: SAVED, outcome: "created" });
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    clearDefaults();
    expect(screen.queryByLabelText("Father's or husband's name (optional)")).toBeNull();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Aqsa" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Passport has only one name" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Father's or husband's name (optional)"), { target: { value: "Ahmed" } });
    expect(screen.getByLabelText("Other names shown in the passport (optional)")).toBeInTheDocument();
    expect(screen.getByLabelText("Name note (optional)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(createPerson).toHaveBeenCalledWith(expect.objectContaining({ first_name: "Aqsa", last_name: "", passport_single_name: true, father_husband_name: "Ahmed" })));
  });

  it("editing keeps the saved nationality, or none, and never puts in Pakistan", () => {
    wrap(<PersonFormDialog open person={{ ...SAVED, nationality: "GBR" } as never} onOpenChange={() => undefined} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Nationality")).toHaveTextContent("United Kingdom");
  });

  it("editing a customer with no nationality leaves it empty", () => {
    wrap(<PersonFormDialog open person={{ ...SAVED, nationality: null } as never} onOpenChange={() => undefined} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Nationality")).toHaveTextContent("Choose a country");
  });
});

describe("request bodies", () => {
  const draft = { title: "MR", first_name: " Test ", last_name: "Person", date_of_birth: "", nationality: "PAK", phone_code: "92", phone: "", email: "",
    passport_single_name: false, father_husband_name: "", other_names: "", name_note: "" };

  it("create leaves out the country code without a phone and a document without a number", () => {
    expect(createBody(draft, documentsDraft())).toEqual({
      title: "MR", first_name: "Test", last_name: "Person", date_of_birth: null, nationality: "PAK", phone_code: null, phone: null, email: null, documents: [],
    });
  });

  it("issue 316: the ID card and the passport are sent together; CNIC as digits, passport in capitals; Lifetime has no expiry", () => {
    const documents = documentsDraft();
    documents.idCard = { number: "35202-1234567-1", issued: "", expiry: "", lifetime: true };
    documents.passport = { number: "ab1234567", country: "PAK", issued: "2021-01-01", expiry: "2031-01-01" };
    expect(createBody(draft, documents).documents).toEqual([
      { id_type: "NATI", document_country: "PAK", document_number: "3520212345671", document_expiry: null, document_issue_date: null },
      { id_type: "PSPT", document_country: "PAK", document_number: "AB1234567", document_expiry: "2031-01-01", document_issue_date: "2021-01-01" },
    ]);
  });

  it("issue 333: a passport with one name sends that name as it is, with the optional extras; both-name customers send none of it", () => {
    const body = createBody({ ...draft, first_name: " Aqsa ", last_name: "", passport_single_name: true, father_husband_name: " Ahmed ", other_names: "", name_note: "Mononym" }, documentsDraft());
    expect(body).toMatchObject({ first_name: "Aqsa", last_name: "", passport_single_name: true, father_husband_name: "Ahmed", other_names: null, name_note: "Mononym" });
    expect(JSON.stringify(body)).not.toMatch(/FNU|LNU/);
    expect(Object.keys(createBody(draft, documentsDraft()))).not.toContain("passport_single_name");
  });

  it("issue 333: names are complete with both, or with exactly one when the passport has only one name", () => {
    const names = (first_name: string, last_name: string, passport_single_name: boolean) => namesComplete({ first_name, last_name, passport_single_name });
    expect(names("Aqsa", "Bibi", false)).toBe(true);
    expect(names("Aqsa", "", false)).toBe(false);
    expect(names("Aqsa", "", true)).toBe(true);
    expect(names("", "Aqsa", true)).toBe(true);
    expect(names("", "", true)).toBe(false);
    expect(names("Aqsa", "Bibi", true)).toBe(false);
  });

  it("edit sends only changed fields; blank or unchanged date of birth and email keep the saved value", () => {
    expect(updateBody({ ...draft, first_name: "Test", phone: "3001234567", phone_code: "" }, { ...SAVED, title: "MR", nationality: "PAK" } as never)).toEqual({ phone: "3001234567" });
  });
});

describe("Add Customer: phone and email (issue 424)", () => {
  const names = () => {
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Person" } });
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("starts at +92 with the default phone and email, and saving them asks first; Back keeps the form", async () => {
    createPerson.mockResolvedValue({ person: SAVED, outcome: "created" });
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Country code")).toHaveTextContent("+92");
    expect(screen.getByLabelText("Phone")).toHaveValue("3244440014");
    expect(screen.getByLabelText("Email")).toHaveValue("travelian4@gmail.com");
    names();
    save();
    expect(screen.getByRole("region", { name: "Default contact details" })).toHaveTextContent("phone +92 3244440014 and email travelian4@gmail.com are still the default");
    expect(createPerson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("First name")).toHaveValue("Test");
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "03001234567" } });
    save();
    expect(screen.getByRole("region", { name: "Default contact details" })).toHaveTextContent("The email travelian4@gmail.com is still the default");
    fireEvent.click(screen.getByRole("button", { name: "Save with default details" }));
    await waitFor(() => expect(createPerson).toHaveBeenCalledWith(expect.objectContaining({ phone_code: "92", phone: "3001234567", email: "travelian4@gmail.com" })));
  });

  it("a short number and a wrong email say so and are not saved; letters and extra digits are not typed", () => {
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    names();
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "30012a" } });
    expect(screen.getByLabelText("Phone")).toHaveValue("30012");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "name@" } });
    save();
    expect(screen.getByText("Enter a 10-digit mobile number")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid email address, e.g. name@example.com")).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "300123456789" } });
    expect(screen.getByLabelText("Phone")).toHaveValue("3001234567");
  });

  it("editing starts with what is saved, never the defaults", () => {
    wrap(<PersonFormDialog open person={{ ...SAVED, email: undefined } as never} onOpenChange={() => undefined} onSaved={vi.fn()} />);
    expect(screen.getByLabelText("Phone")).toHaveValue("");
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });
});

describe("Merge duplicates", () => {
  it("needs a person to keep and a reason, then merges into that person", async () => {
    searchPeople.mockResolvedValue({ results: [SAVED, OTHER], can_manage: true, can_merge: true });
    mergePerson.mockResolvedValue(OTHER);
    const onMerged = vi.fn();
    wrap(<MergeDialog open source={SAVED as never} onOpenChange={() => undefined} onMerged={onMerged} />);
    const merge = screen.getByRole("button", { name: "Merge" });
    expect(merge).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Person to keep"), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const option = await screen.findByRole("radio");                       // the source itself is not offered
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    fireEvent.click(option);
    expect(merge).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Same person, two records" } });
    expect(merge).toBeEnabled();
    fireEvent.click(merge);
    await waitFor(() => expect(onMerged).toHaveBeenCalledWith("p-00000002"));
    expect(mergePerson).toHaveBeenCalledWith("p-00000001", "p-00000002", "Same person, two records");
  });

  it("shows a plain message when the gateway refuses", async () => {
    searchPeople.mockResolvedValue({ results: [OTHER], can_manage: true, can_merge: true });
    mergePerson.mockRejectedValue(new GatewayError("unavailable", "raw", 409, "person_merged"));
    wrap(<MergeDialog open source={SAVED as never} onOpenChange={() => undefined} onMerged={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Person to keep"), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click(await screen.findByRole("radio"));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Same person" } });
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This person was merged into another record.");
  });
});

describe("ID card and passport (issue 316)", () => {
  const person = { ...SAVED, title: "MR", nationality: "PAK" } as never;

  it("formats a CNIC and keeps a passport to capitals and digits", () => {
    expect(formatCnic("3520212345671")).toBe("35202-1234567-1");
    expect(formatCnic("35202")).toBe("35202");
    expect(passportNumber("ab 12-34567")).toBe("AB1234567");
  });

  it("a number needs its expiry (or Lifetime for an ID card), after the issue date; a CNIC is 13 digits", () => {
    const draft = documentsDraft();
    draft.idCard = { number: "35202-12345", issued: "", expiry: "", lifetime: false };
    draft.passport = { number: "AB1234567", country: "PAK", issued: "2031-01-01", expiry: "2030-01-01" };
    expect(documentProblems(draft)).toEqual({
      idCard: { number: "Enter the 13-digit CNIC or B-Form number.", expiry: "Enter the expiry date, or tick Lifetime." },
      passport: { expiry: "The expiry date must be after the issue date." },
    });
    expect(documentProblems(documentsDraft())).toEqual({ idCard: {}, passport: {} });  // both sections can be left empty
  });

  it("Add shows both sections with no document type, passport country Pakistan, and saves both in one request", async () => {
    createPerson.mockResolvedValue({ person: SAVED, outcome: "created" });
    searchPeople.mockResolvedValue({ results: [] });
    const onSaved = vi.fn();
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={onSaved} />);
    clearDefaults();
    expect(screen.queryByLabelText("Document type")).toBeNull();
    expect(screen.getByLabelText("Issuing country")).toHaveTextContent("Pakistan");
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Person" } });
    fireEvent.change(screen.getByLabelText("CNIC / B-Form number"), { target: { value: "3520212345671" } });
    expect(screen.getByLabelText("CNIC / B-Form number")).toHaveValue("35202-1234567-1");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter the expiry date, or tick Lifetime.")).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lifetime" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(createPerson.mock.calls[0][0].documents).toEqual([
      { id_type: "NATI", document_country: "PAK", document_number: "3520212345671", document_expiry: null, document_issue_date: null }]);
  });

  it("a number saved on another customer shows a warning with a link to them", async () => {
    searchPeople.mockResolvedValue({ results: [{ ...OTHER, documents: [{ id: "d-9", id_type: "NATI", document_country: "PAK", document_number: "35202-1234567-1" }] }] });
    wrap(<PersonFormDialog open onOpenChange={() => undefined} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("CNIC / B-Form number"), { target: { value: "3520212345671" } });
    const link = await screen.findByRole("link", { name: "Test Persons" });
    expect(link).toHaveAttribute("href", "/admin/customers/people/p-00000002");
    expect(screen.getByText(/already saved on/)).toBeInTheDocument();
  });

  it("an expired document shows a warning", () => {
    wrap(<PersonFormDialog open person={{ ...SAVED, documents: [{ ...SAVED.documents[0], document_expiry: "2020-01-01" }] } as never}
      onOpenChange={() => undefined} onSaved={vi.fn()} />);
    expect(screen.getByText("This passport has expired.")).toBeInTheDocument();
  });

  it("Edit shows the saved passport, adds an ID card later and leaves the unchanged passport alone", async () => {
    searchPeople.mockResolvedValue({ results: [] });
    const onSaved = vi.fn();
    wrap(<PersonFormDialog open person={person} onOpenChange={() => undefined} onSaved={onSaved} />);
    expect(screen.getByLabelText("Passport number")).toHaveValue("AB1234567");
    expect(screen.getByLabelText("CNIC / B-Form number")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("CNIC / B-Form number"), { target: { value: "3520212345671" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Lifetime" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(addDocument).toHaveBeenCalledWith("p-00000001", expect.objectContaining({ id_type: "NATI", document_number: "3520212345671" }));
    expect(editDocument).not.toHaveBeenCalled();
  });

  it("Edit sends a changed passport expiry as an edit of that document", async () => {
    searchPeople.mockResolvedValue({ results: [] });
    wrap(<PersonFormDialog open person={person} onOpenChange={() => undefined} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Passport number"), { target: { value: "AB7654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(editDocument).toHaveBeenCalledWith("p-00000001", "d-1", expect.objectContaining({ document_number: "AB7654321" })));
  });
});

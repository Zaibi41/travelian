import { useEffect, useState } from "react";
import { formatDay } from "@/lib/admin-search/date-display";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/field";
import { CountrySelect } from "@/components/admin/search/CountrySelect";
import { DEFAULT_COUNTRY_CODE } from "@/data/countries";
import { cn } from "@/lib/utils";
import {
  MIN_SEARCH_LENGTH, addDocument, createPerson, editDocument, mergePerson, searchPeople, updatePerson,
  type DocumentInput, type PersonCreate, type PersonCreated, type PersonDetail, type PersonSummary, type PersonUpdate, type SavedDocument,
} from "@/lib/saved-people/api";
import { ID_TYPE_LABEL, TITLE_LABEL, fullName, mergeProblem, peopleErrorMessage, saveStateFrom, type SaveState } from "@/lib/saved-people/states";
import { SavedDocuments } from "./SavedDocuments";
import {
  CustomerDocumentFields, documentProblems, documentsDraft, hasProblems, idCardBody, passportBody, savedDocuments, type DocumentsDraft,
} from "./CustomerDocuments";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { todayIso } from "@/lib/date-iso";
import { CountryCodePicker } from "@/components/ui/country-code-picker";
import { mobileInput, mobileProblem, validEmail } from "@/lib/contact-validation";

// Dialogs for Customers & Travelers. Values shown are the gateway's, in full;
// the gateway checks every rule again (duplicates, document numbers, permissions).

const DIALOG = "flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg flex-col gap-3 overflow-hidden";
const BODY = "-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1";
// Issue 424: Add Customer is wide enough to show the whole form on a desktop or tablet without scrolling.
const ADD_DIALOG = cn(DIALOG, "max-w-3xl gap-2 sm:max-h-[92vh]");
const ADD_BODY = cn(BODY, "gap-2");
// Issue 424: the owner's defaults on Add Customer (Travelian's own details). Saving them asks staff to confirm.
export const DEFAULT_PHONE = "3244440014";
export const DEFAULT_EMAIL = "travelian4@gmail.com";
type Title = NonNullable<PersonCreate["title"]>;
const TITLES: Title[] = ["MR", "MRS", "MASTER", "MISS"];  // #11 order (Ms isn't stored separately yet)
const NONE = "none";

function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-label font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function ErrorText({ message }: { message: string | null }) {
  return message ? <p role="alert" className="text-body text-status-critical-text">{message}</p> : null;
}

const optional = (value: string) => value.trim() || undefined;

// ---------- document fields (shared by add person and attach document) ----------

interface DocumentDraft {
  id_type: DocumentInput["id_type"];
  document_country: string;
  document_number: string;
  document_expiry: string;
  document_issue_date: string;
}

const blankDocument = (): DocumentDraft => ({ id_type: "PSPT", document_country: DEFAULT_COUNTRY_CODE, document_number: "", document_expiry: "", document_issue_date: "" });

const documentBody = (draft: DocumentDraft): DocumentInput => ({
  id_type: draft.id_type, document_country: draft.document_country, document_number: draft.document_number.trim(),
  document_expiry: optional(draft.document_expiry) ?? null,
  document_issue_date: optional(draft.document_issue_date) ?? null,
});

function DocumentFields({ prefix, draft, onChange }: { prefix: string; draft: DocumentDraft; onChange: (next: DocumentDraft) => void }) {
  const set = (patch: Partial<DocumentDraft>) => onChange({ ...draft, ...patch });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field id={`${prefix}-type`} label="Document type">
        <Select value={draft.id_type} onValueChange={value => set({ id_type: value as DocumentDraft["id_type"] })}>
          <SelectTrigger id={`${prefix}-type`} className="h-control text-body"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(["PSPT", "NATI"] as const).map(type => <SelectItem key={type} value={type} className="text-body">{ID_TYPE_LABEL[type]}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field id={`${prefix}-country`} label="Document country">
        <CountrySelect id={`${prefix}-country`} value={draft.document_country} onChange={code => set({ document_country: code })} />
      </Field>
      <Field id={`${prefix}-number`} label="Document number">
        <Input id={`${prefix}-number`} value={draft.document_number} maxLength={20} autoComplete="off" className="h-control text-body"
          onChange={event => set({ document_number: event.target.value })} />
      </Field>
      <Field id={`${prefix}-issued`} label="Issue date (optional)">
        <DatePickerField id={`${prefix}-issued`} appearance="admin" value={draft.document_issue_date} placeholder="Select issue date"
          max={todayIso()} onChange={value => set({ document_issue_date: value ?? "" })} />
      </Field>
      <Field id={`${prefix}-expiry`} label={draft.id_type === "PSPT" ? "Document expiry" : "Document expiry (optional)"}>
        <DatePickerField id={`${prefix}-expiry`} appearance="admin" value={draft.document_expiry} placeholder="Select expiry date"
          onChange={value => set({ document_expiry: value ?? "" })} />
      </Field>
    </div>
  );
}

// ---------- possible duplicate ----------

export function DuplicateNotice({ state, busy, onChoose, onBack }: {
  state: Extract<SaveState, { kind: "duplicate" }>;
  busy: boolean;
  onChoose: (choice: "add_to_existing" | "keep_separate") => void;
  onBack: () => void;
}) {
  const person = state.person;
  return (
    <section aria-label="Possible duplicate" className="flex flex-col gap-3">
      <div role="status" className="flex flex-col gap-2 rounded-xl border border-border border-l-[length:var(--status-stripe)] border-l-status-action bg-card px-card py-3">
        <p className="text-body font-semibold text-foreground">Possible duplicate: {state.reason}</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-body">
          <dt className="text-muted-foreground">Name</dt><dd className="truncate text-foreground" title={fullName(person)}>{fullName(person)}</dd>
          <dt className="text-muted-foreground">Date of birth</dt><dd className="text-foreground">{formatDay(person.date_of_birth) || "—"}</dd>
          <dt className="text-muted-foreground">Phone</dt><dd className="truncate text-foreground">{person.phone ?? "—"}</dd>
          <dt className="text-muted-foreground">Email</dt><dd className="truncate text-foreground">{person.email ?? "—"}</dd>
        </dl>
        <SavedDocuments documents={person.documents ?? []} />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button size="control" type="button" variant="ghost" disabled={busy} onClick={onBack}>Back</Button>
        <Button size="control" type="button" variant="outline" disabled={busy} onClick={() => onChoose("keep_separate")}>Keep separate</Button>
        <Button size="control" type="button" disabled={busy} onClick={() => onChoose("add_to_existing")}>Add to this person</Button>
      </div>
    </section>
  );
}

// ---------- add or edit a person ----------

interface PersonDraft {
  title: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  nationality: string;
  phone_code: string;
  phone: string;
  email: string;
  /** Issue 333: "Passport has only one name": that name is required in one of the two fields, the other stays empty. */
  passport_single_name: boolean;
  father_husband_name: string;
  other_names: string;
  name_note: string;
}

function draftFrom(person?: PersonSummary): PersonDraft {
  return {
    title: person?.title ?? NONE, first_name: person?.first_name ?? "", last_name: person?.last_name ?? "", date_of_birth: person?.date_of_birth ?? "",
    // issue 318: a new customer starts as Pakistani; editing keeps what is saved (even none).
    nationality: person ? person.nationality ?? "" : "PAK", phone_code: person ? "" : "92", phone: person ? "" : DEFAULT_PHONE, email: person ? person.email ?? "" : DEFAULT_EMAIL,
    passport_single_name: person?.passport_single_name ?? false, father_husband_name: person?.father_husband_name ?? "",
    other_names: person?.other_names ?? "", name_note: person?.name_note ?? "",
  };
}

/** Both names, or (Passport has only one name) exactly one of them. */
export const namesComplete = (draft: Pick<PersonDraft, "first_name" | "last_name" | "passport_single_name">) =>
  draft.passport_single_name ? Boolean(draft.first_name.trim()) !== Boolean(draft.last_name.trim()) : Boolean(draft.first_name.trim() && draft.last_name.trim());

/** Issue 316: the ID card and the passport filled in (either, both or neither), saved with the person in one step. */
export function documentsToSave(documents: DocumentsDraft | null): DocumentInput[] {
  if (!documents) return [];
  return [
    ...(documents.idCard.number.replace(/\D/g, "") ? [idCardBody(documents.idCard)] : []),
    ...(documents.passport.number.trim() ? [passportBody(documents.passport)] : []),
  ];
}

export function createBody(draft: PersonDraft, documents: DocumentsDraft | null): PersonCreate {
  return {
    title: draft.title === NONE ? null : (draft.title as Title), first_name: draft.first_name.trim(), last_name: draft.last_name.trim(),
    date_of_birth: optional(draft.date_of_birth) ?? null, nationality: optional(draft.nationality) ?? null,
    phone_code: draft.phone.trim() ? optional(draft.phone_code) ?? null : null, phone: optional(draft.phone) ?? null,
    email: optional(draft.email) ?? null, documents: documentsToSave(documents),
    ...(draft.passport_single_name ? {
      passport_single_name: true, father_husband_name: optional(draft.father_husband_name) ?? null,
      other_names: optional(draft.other_names) ?? null, name_note: optional(draft.name_note) ?? null,
    } : {}),
  };
}

/** Edit sends only what changed; a blank date of birth, phone or email keeps the saved value. */
export function updateBody(draft: PersonDraft, person: PersonSummary): PersonUpdate {
  const body: PersonUpdate = {};
  const title = draft.title === NONE ? null : (draft.title as Title);
  if (title !== (person.title ?? null)) body.title = title;
  if (draft.first_name.trim() !== person.first_name) body.first_name = draft.first_name.trim();
  if (draft.last_name.trim() !== person.last_name) body.last_name = draft.last_name.trim();
  if (draft.passport_single_name !== Boolean(person.passport_single_name)) body.passport_single_name = draft.passport_single_name;
  if (draft.passport_single_name) {
    for (const key of ["father_husband_name", "other_names", "name_note"] as const) {
      if ((optional(draft[key]) ?? null) !== (person[key] ?? null)) body[key] = optional(draft[key]) ?? null;
    }
  }
  if ((optional(draft.nationality) ?? null) !== (person.nationality ?? null)) body.nationality = optional(draft.nationality) ?? null;
  if (optional(draft.date_of_birth) && draft.date_of_birth !== person.date_of_birth) body.date_of_birth = draft.date_of_birth;
  if (optional(draft.phone)) {
    body.phone = draft.phone.trim();
    if (optional(draft.phone_code)) body.phone_code = draft.phone_code.trim();
  }
  if (optional(draft.email) && draft.email.trim() !== person.email) body.email = draft.email.trim();
  return body;
}

const sameDocument = (saved: SavedDocument, body: DocumentInput) =>
  saved.document_number.replace(/[\s-]/g, "").toUpperCase() === body.document_number && saved.document_country === body.document_country
  && (saved.document_expiry ?? null) === (body.document_expiry ?? null) && (saved.document_issue_date ?? null) === (body.document_issue_date ?? null);

/** Edit (issue 316): a document filled in for the first time is added; a changed one is edited (a new number replaces it
 *  for new bookings; past bookings keep theirs). Unchanged ones are left alone. */
async function saveDocumentChanges(person: PersonSummary, documents: DocumentsDraft) {
  const saved = savedDocuments(person);
  for (const body of documentsToSave(documents)) {
    const current = body.id_type === "NATI" ? saved.idCard : saved.passport;
    if (!current) await addDocument(person.id, body);
    else if (!sameDocument(current, body)) await editDocument(person.id, current.id, body);
  }
}

/** Add Customer (issue 424): what is wrong with the phone and email. Both may be left empty. */
export function contactProblems(draft: Pick<PersonDraft, "phone_code" | "phone" | "email">) {
  return {
    phone: draft.phone ? mobileProblem(draft.phone, `+${draft.phone_code}`, { min: 5, max: 10, message: "Enter the mobile number in digits (5 to 10)" }) : "",
    email: draft.email.trim() && !validEmail(draft.email.trim()) ? "Enter a valid email address, e.g. name@example.com" : "",
  };
}

/** Which of Travelian's default contact details are still in the form. */
export function defaultsLeft(draft: Pick<PersonDraft, "phone_code" | "phone" | "email">): string[] {
  return [
    ...(draft.phone_code === "92" && draft.phone === DEFAULT_PHONE ? [`phone +92 ${DEFAULT_PHONE}`] : []),
    ...(draft.email.trim().toLowerCase() === DEFAULT_EMAIL ? [`email ${DEFAULT_EMAIL}`] : []),
  ];
}

export const CREATED_MESSAGE: Record<PersonCreated["outcome"], string> = {
  created: "Person saved.",
  existing: "This person is already saved with that document.",
  added_to_existing: "Details added to the saved person.",
};

export function PersonFormDialog({ open, onOpenChange, person, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this person; omit to add a new one. */
  person?: PersonSummary;
  onSaved: (personId: string, message: string) => void;
}) {
  const editing = Boolean(person);
  const [draft, setDraft] = useState<PersonDraft>(() => draftFrom(person));
  const [documents, setDocuments] = useState<DocumentsDraft>(() => documentsDraft(person));
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<SaveState | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (open) {
      setConfirming(false);
      setDraft(draftFrom(person));
      setDocuments(documentsDraft(person));
      setTouched(false);
      setState(null);
    }
  }, [open, person]);
  const problems = documentProblems(documents, person);

  const set = (patch: Partial<PersonDraft>) => setDraft(current => ({ ...current, ...patch }));
  const id = (name: string) => `person-${name}`;

  async function save(choice?: "add_to_existing" | "keep_separate") {
    setBusy(true);
    try {
      if (person) {
        await updatePerson(person.id, updateBody(draft, person));
        await saveDocumentChanges(person, documents);
        onSaved(person.id, "Changes saved.");
      } else {
        const body = createBody(draft, documents);
        if (choice && state?.kind === "duplicate") body.duplicate_choice = { choice, person_id: state.person.id };
        const created = await createPerson(body);
        onSaved(created.person.id, CREATED_MESSAGE[created.outcome]);
      }
    } catch (error) {
      setState(person ? { kind: "error", message: peopleErrorMessage(error, "The changes couldn't be saved. Try again in a moment.") } : saveStateFrom(error));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const contact = editing ? { phone: "", email: "" } : contactProblems(draft);
  const missing = !namesComplete(draft);
  const single = draft.passport_single_name;
  return (
    <Dialog open={open} onOpenChange={next => !busy && onOpenChange(next)}>
      <DialogContent className={editing ? DIALOG : ADD_DIALOG}>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit person" : "Add Customer"}</DialogTitle>
          {editing && person && <DialogDescription className="truncate">{fullName(person)}</DialogDescription>}
        </DialogHeader>
        {state?.kind === "duplicate" ? (
          <DuplicateNotice state={state} busy={busy} onChoose={choice => void save(choice)} onBack={() => setState(null)} />
        ) : confirming ? (
          <section aria-label="Default contact details" className="flex flex-col gap-3">
            <p role="status" className="rounded-xl border border-border border-l-[length:var(--status-stripe)] border-l-status-action bg-card px-card py-3 text-body text-foreground">
              The {defaultsLeft(draft).join(" and ")} {defaultsLeft(draft).length > 1 ? "are" : "is"} still the default Travelian details, not this customer's. Go back to replace {defaultsLeft(draft).length > 1 ? "them" : "it"}, or save as shown.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button size="control" type="button" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Back</Button>
              <Button size="control" type="button" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save with default details"}</Button>
            </div>
          </section>
        ) : (
          <form
            className="flex min-h-0 flex-col gap-3"
            noValidate={!editing}
            onSubmit={event => {
              event.preventDefault();
              setTouched(true);
              if (missing || hasProblems(problems) || contact.phone || contact.email) return;
              if (!editing && defaultsLeft(draft).length) setConfirming(true);
              else void save();
            }}
          >
            <div className={editing ? BODY : ADD_BODY}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
                <Field id={id("title")} label="Title">
                  <Select value={draft.title} onValueChange={value => set({ title: value })}>
                    <SelectTrigger id={id("title")} className="h-control text-body"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE} className="text-body">Not set</SelectItem>
                      {TITLES.map(title => <SelectItem key={title} value={title} className="text-body">{TITLE_LABEL[title]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
                <Field id={id("first")} label="First name">
                  <Input id={id("first")} value={draft.first_name} maxLength={25} required={!single} className="h-control text-body" onChange={event => set({ first_name: event.target.value })} />
                </Field>
                <Field id={id("last")} label="Last name">
                  <Input id={id("last")} value={draft.last_name} maxLength={25} required={!single} className="h-control text-body" onChange={event => set({ last_name: event.target.value })} />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-body text-foreground">
                <Checkbox checked={single} onCheckedChange={checked => set({ passport_single_name: checked === true })} />
                Passport has only one name
              </label>
              {single && (
                <>
                  <p className="text-helper text-muted-foreground">Enter that name in one of the two fields and leave the other empty. It is saved as it is on the passport.</p>
                  <Field id={id("father-husband")} label="Father's or husband's name (optional)">
                    <Input id={id("father-husband")} value={draft.father_husband_name} maxLength={64} className="h-control text-body" onChange={event => set({ father_husband_name: event.target.value })} />
                  </Field>
                  <Field id={id("other-names")} label="Other names shown in the passport (optional)">
                    <Input id={id("other-names")} value={draft.other_names} maxLength={128} className="h-control text-body" onChange={event => set({ other_names: event.target.value })} />
                  </Field>
                  <Field id={id("name-note")} label="Name note (optional)">
                    <Input id={id("name-note")} value={draft.name_note} maxLength={200} className="h-control text-body" onChange={event => set({ name_note: event.target.value })} />
                  </Field>
                </>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field id={id("dob")} label="Date of birth">
                  <DatePickerField id={id("dob")} appearance="admin" value={draft.date_of_birth} max={todayIso()} placeholder="Select date of birth" narrowListsOnPhone onChange={value => set({ date_of_birth: value ?? "" })} />
                </Field>
                <Field id={id("nationality")} label="Nationality">
                  <CountrySelect id={id("nationality")} value={draft.nationality} onChange={code => set({ nationality: code })} />
                </Field>
              </div>
              {editing ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
                    <Field id={id("phone-code")} label="Country code">
                      <Input id={id("phone-code")} inputMode="numeric" value={draft.phone_code} maxLength={4} className="h-control text-body"
                        onChange={event => set({ phone_code: event.target.value.replace(/\D/g, "") })} />
                    </Field>
                    <Field id={id("phone")} label="Phone">
                      <Input id={id("phone")} inputMode="numeric" value={draft.phone} maxLength={10} placeholder={person?.phone ?? undefined}
                        className="h-control text-body" onChange={event => set({ phone: event.target.value.replace(/\D/g, "") })} />
                    </Field>
                  </div>
                  <Field id={id("email")} label="Email">
                    <Input id={id("email")} type="email" value={draft.email} maxLength={50} placeholder={person?.email ?? undefined}
                      className="h-control text-body" onChange={event => set({ email: event.target.value })} />
                  </Field>
                </>
              ) : (
                <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1.5fr)]">
                  <Field id={id("phone-code")} label="Country code">
                    <CountryCodePicker id={id("phone-code")} value={`+${draft.phone_code}`} modal contentClassName="z-[1120]" className="h-control w-full rounded-md text-body"
                      onChange={code => set({ phone_code: code.slice(1), phone: mobileInput(draft.phone, code).slice(0, 10) })} />
                  </Field>
                  <Field id={id("phone")} label="Phone">
                    <Input id={id("phone")} inputMode="numeric" value={draft.phone} className="h-control text-body"
                      aria-invalid={Boolean(touched && contact.phone)} aria-describedby={touched && contact.phone ? id("phone-error") : undefined}
                      onChange={event => set({ phone: mobileInput(event.target.value, `+${draft.phone_code}`).slice(0, 10) })} />
                    {touched && contact.phone && <p id={id("phone-error")} className="text-label text-status-critical-text">{contact.phone}</p>}
                  </Field>
                  <Field id={id("email")} label="Email" className="col-span-2 sm:col-span-1">
                    <Input id={id("email")} type="email" value={draft.email} maxLength={50} className="h-control text-body"
                      aria-invalid={Boolean(touched && contact.email)} aria-describedby={touched && contact.email ? id("email-error") : undefined}
                      onChange={event => set({ email: event.target.value })} />
                    {touched && contact.email && <p id={id("email-error")} className="text-label text-status-critical-text">{contact.email}</p>}
                  </Field>
                </div>
              )}
              <CustomerDocumentFields draft={documents} onChange={setDocuments} problems={problems} showProblems={touched} personId={person?.id} sideBySide={!editing} />
              <ErrorText message={state?.kind === "error" ? state.message : null} />
            </div>
            {missing && <p className="text-label text-muted-foreground sm:hidden">Enter the name to save.</p>}
            <DialogFooter className="gap-2">
              <Button size="control" type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button size="control" variant="primary" type="submit" disabled={busy || missing}>{busy ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- attach a document ----------

/** Attach a document, or (with `document`, issue #12) edit a saved one: number, country of issue, issue date, expiry. */
export function DocumentDialog({ open, onOpenChange, person, onSaved, document }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  person: PersonSummary;
  onSaved: (detail: PersonDetail) => void;
  document?: SavedDocument | null;
}) {
  const fromDocument = (): DocumentDraft => document
    ? { id_type: document.id_type, document_country: document.document_country, document_number: document.document_number, document_expiry: document.document_expiry ?? "",
        document_issue_date: document.document_issue_date ?? "" }
    : blankDocument();
  const [draft, setDraft] = useState<DocumentDraft>(fromDocument);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(fromDocument());
      setError(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(document ? await editDocument(person.id, document.id, documentBody(draft)) : await addDocument(person.id, documentBody(draft)));
    } catch (failure) {
      setError(peopleErrorMessage(failure, "The document couldn't be saved. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => !busy && onOpenChange(next)}>
      <DialogContent className={DIALOG}>
        <DialogHeader>
          <DialogTitle>{document ? "Edit document" : "Attach document"}</DialogTitle>
          <DialogDescription>{document
            ? `${fullName(person)}. A new number (for example a renewed passport) replaces this document for new bookings; past bookings keep the old one.`
            : fullName(person)}</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-col gap-3" onSubmit={event => { event.preventDefault(); void save(); }}>
          <div className={BODY}>
            <DocumentFields prefix="attach-document" draft={draft} onChange={setDraft} />
            <ErrorText message={error} />
          </div>
          <DialogFooter className="gap-2">
            <Button size="control" type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button size="control" type="submit" disabled={busy || !draft.document_number.trim()}>{busy ? "Saving…" : "Save document"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- merge ----------

export function MergeDialog({ open, onOpenChange, source, onMerged }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The duplicate record; it is merged into the person chosen here. */
  source: PersonSummary;
  onMerged: (keptPersonId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setQuery("");
      setSubmitted("");
      setTarget(null);
      setReason("");
      setError(null);
    }
  }, [open]);

  const results = useQuery({
    queryKey: ["saved-people", "merge-search", submitted],
    queryFn: ({ signal }) => searchPeople(submitted, { signal }),
    enabled: open && submitted.length >= MIN_SEARCH_LENGTH,
    retry: false,
  });
  const candidates = (results.data?.results ?? []).filter(person => person.id !== source.id);

  async function merge() {
    const problem = mergeProblem(source.id, target, reason);
    if (problem || !target) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mergePerson(source.id, target, reason);
      onMerged(target);
    } catch (failure) {
      setError(peopleErrorMessage(failure, "The merge didn't go through. Nothing was changed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => !busy && onOpenChange(next)}>
      <DialogContent className={DIALOG}>
        <DialogHeader>
          <DialogTitle>Merge duplicates</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{fullName(source)}</span> is merged into the person you keep. Its documents and bookings move to that person.
          </DialogDescription>
        </DialogHeader>
        <div className={BODY}>
          <form
            role="search"
            className="flex min-w-0 flex-col gap-1"
            onSubmit={event => {
              event.preventDefault();
              setSubmitted(query.trim());
              setTarget(null);
            }}
          >
            <label htmlFor="merge-search" className="text-label font-medium text-muted-foreground">Person to keep</label>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input id="merge-search" value={query} maxLength={64} onChange={event => setQuery(event.target.value)}
                  placeholder="CNIC, passport, phone, email or name" className="h-control pl-8 text-body" />
              </div>
              <Button size="control" type="submit" variant="outline" disabled={query.trim().length < MIN_SEARCH_LENGTH}>Search</Button>
            </div>
          </form>
          {results.isFetching && <p className="text-body text-muted-foreground">Searching…</p>}
          {results.error && <ErrorText message={peopleErrorMessage(results.error, "Search didn't work. Try again in a moment.")} />}
          {results.data && candidates.length === 0 && <p className="text-body text-muted-foreground">No other saved person matches.</p>}
          {candidates.length > 0 && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="sr-only">Person to keep</legend>
              {candidates.map(person => (
                <label key={person.id} className={cn("flex min-w-0 cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2",
                  target === person.id && "border-brand-navy bg-accent/40")}>
                  <input type="radio" name="merge-target" value={person.id} checked={target === person.id} onChange={() => setTarget(person.id)} className="mt-1" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-medium text-foreground" title={fullName(person)}>{fullName(person)}</span>
                    <span className="truncate text-label text-muted-foreground">
                      {[formatDay(person.date_of_birth), person.phone, person.email].filter(Boolean).join(" · ") || "No contact details"}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor="merge-reason" className="text-label font-medium text-muted-foreground">Reason</label>
            <Textarea id="merge-reason" value={reason} maxLength={500} rows={3} className="text-body" onChange={event => setReason(event.target.value)} />
          </div>
          <ErrorText message={error} />
        </div>
        <DialogFooter className="gap-2">
          <Button size="control" type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="control" type="button" disabled={busy || Boolean(mergeProblem(source.id, target, reason))} onClick={() => void merge()}>
            {busy ? "Merging…" : "Merge"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

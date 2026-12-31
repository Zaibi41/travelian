import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/field";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { CountrySelect } from "@/components/admin/search/CountrySelect";
import { DEFAULT_COUNTRY_CODE } from "@/data/countries";
import { todayIso } from "@/lib/date-iso";
import { searchPeople, type DocumentInput, type PersonSummary, type SavedDocument } from "@/lib/saved-people/api";
import { personPath } from "@/lib/saved-people/routes";
import { fullName } from "@/lib/saved-people/states";

// Issue 316: a customer's ID card and passport, side by side on Add and Edit Customer. Name and date of birth are the
// person's (entered once); each document is optional. The gateway checks every rule again.

export interface IdCardDraft { number: string; issued: string; expiry: string; lifetime: boolean }
export interface PassportDraft { number: string; country: string; issued: string; expiry: string }
export interface DocumentsDraft { idCard: IdCardDraft; passport: PassportDraft }

/** The saved ID card and passport in use (the first of each type), if any. */
export function savedDocuments(person?: PersonSummary | null): { idCard?: SavedDocument; passport?: SavedDocument } {
  const documents = person?.documents ?? [];
  return { idCard: documents.find(d => d.id_type === "NATI"), passport: documents.find(d => d.id_type === "PSPT") };
}

const digits = (value: string) => value.replace(/\D/g, "");

/** CNIC / B-Form as 12345-1234567-1 (any digits typed so far). */
export function formatCnic(value: string) {
  const d = digits(value).slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join("-");
}

/** Passport number: letters and numbers only, in capitals. */
export const passportNumber = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

export function documentsDraft(person?: PersonSummary | null): DocumentsDraft {
  const { idCard, passport } = savedDocuments(person);
  return {
    idCard: idCard
      ? { number: formatCnic(idCard.document_number), issued: idCard.document_issue_date ?? "", expiry: idCard.document_expiry ?? "", lifetime: !idCard.document_expiry }
      : { number: "", issued: "", expiry: "", lifetime: false },
    passport: passport
      ? { number: passportNumber(passport.document_number), country: passport.document_country, issued: passport.document_issue_date ?? "", expiry: passport.document_expiry ?? "" }
      : { number: "", country: DEFAULT_COUNTRY_CODE, issued: "", expiry: "" },
  };
}

export const idCardBody = (card: IdCardDraft): DocumentInput => ({
  id_type: "NATI", document_country: "PAK", document_number: digits(card.number),
  document_expiry: card.lifetime ? null : card.expiry || null, document_issue_date: card.issued || null,
});

export const passportBody = (passport: PassportDraft): DocumentInput => ({
  id_type: "PSPT", document_country: passport.country, document_number: passportNumber(passport.number),
  document_expiry: passport.expiry || null, document_issue_date: passport.issued || null,
});

export interface DocumentProblems { idCard: Partial<Record<"number" | "expiry", string>>; passport: Partial<Record<"number" | "country" | "expiry", string>> }

/** What stops saving. A section left empty is fine; a saved document can't be emptied here (it is removed on the customer's page). */
export function documentProblems(draft: DocumentsDraft, person?: PersonSummary | null): DocumentProblems {
  const saved = savedDocuments(person);
  const problems: DocumentProblems = { idCard: {}, passport: {} };
  const card = draft.idCard;
  if (digits(card.number)) {
    if (digits(card.number).length !== 13) problems.idCard.number = "Enter the 13-digit CNIC or B-Form number.";
    if (!card.lifetime && !card.expiry) problems.idCard.expiry = "Enter the expiry date, or tick Lifetime.";
    else if (!card.lifetime && card.issued && card.expiry <= card.issued) problems.idCard.expiry = "The expiry date must be after the issue date.";
  } else if (saved.idCard) {
    problems.idCard.number = "Enter the number. To remove this ID card, use Remove on the customer's page.";
  }
  const passport = draft.passport;
  if (passportNumber(passport.number)) {
    if (passportNumber(passport.number).length < 5) problems.passport.number = "Enter the full passport number.";
    if (!passport.country) problems.passport.country = "Choose the issuing country.";
    if (!passport.expiry) problems.passport.expiry = "Enter the expiry date.";
    else if (passport.issued && passport.expiry <= passport.issued) problems.passport.expiry = "The expiry date must be after the issue date.";
  } else if (saved.passport) {
    problems.passport.number = "Enter the number. To remove this passport, use Remove on the customer's page.";
  }
  return problems;
}

export const hasProblems = (problems: DocumentProblems) => Object.keys(problems.idCard).length + Object.keys(problems.passport).length > 0;

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-label font-medium text-muted-foreground">{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="text-label text-status-critical-text">{error}</p>}
    </div>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-1.5 text-label text-status-action-text">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** A number already saved on another customer: a warning with a link to them (the gateway refuses the save). */
function useHolder(number: string, idType: "NATI" | "PSPT", ownId?: string) {
  const ready = idType === "NATI" ? number.length === 13 : number.length >= 5;
  const found = useQuery({
    queryKey: ["saved-people", "document-holder", idType, number],
    queryFn: ({ signal }) => searchPeople(number, { signal }),
    enabled: ready,
    retry: false,
    staleTime: 30_000,
  });
  if (!ready) return null;
  return (found.data?.results ?? []).find(person => person.id !== ownId
    && (person.documents ?? []).some(d => d.id_type === idType && (idType === "NATI" ? digits(d.document_number) : passportNumber(d.document_number)) === number)) ?? null;
}

function HolderWarning({ holder, what }: { holder: PersonSummary | null; what: string }) {
  if (!holder) return null;
  return (
    <Warning>
      This {what} number is already saved on{" "}
      <Link to={personPath(holder.id)} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">{fullName(holder)}</Link>.
    </Warning>
  );
}

const expired = (expiry: string) => Boolean(expiry) && expiry < todayIso();

export function CustomerDocumentFields({ draft, onChange, problems, showProblems, personId, sideBySide }: {
  draft: DocumentsDraft;
  onChange: (next: DocumentsDraft) => void;
  problems: DocumentProblems;
  showProblems: boolean;
  /** Editing: this customer's own documents are not "already saved on" someone else. */
  personId?: string;
  /** Add Customer (issue 424): the ID card and passport columns next to each other from tablet width. */
  sideBySide?: boolean;
}) {
  const card = draft.idCard;
  const passport = draft.passport;
  const setCard = (patch: Partial<IdCardDraft>) => onChange({ ...draft, idCard: { ...card, ...patch } });
  const setPassport = (patch: Partial<PassportDraft>) => onChange({ ...draft, passport: { ...passport, ...patch } });
  const cardHolder = useHolder(digits(card.number), "NATI", personId);
  const passportHolder = useHolder(passportNumber(passport.number), "PSPT", personId);
  const shown = (message?: string) => (showProblems ? message : undefined);
  return (
    <div className={sideBySide ? "grid grid-cols-1 items-start gap-3 md:grid-cols-2 md:gap-4" : "contents"}>
      <fieldset className="flex min-w-0 flex-col gap-3 border-t border-border pt-3">
        <legend className="text-body font-semibold text-foreground">ID card (optional)</legend>
        <Field id="person-cnic" label="CNIC / B-Form number" error={shown(problems.idCard.number)}>
          <Input id="person-cnic" inputMode="numeric" autoComplete="off" value={card.number} maxLength={15} placeholder="12345-1234567-1"
            className="h-control text-body" aria-invalid={Boolean(shown(problems.idCard.number))}
            onChange={event => setCard({ number: formatCnic(event.target.value) })} />
        </Field>
        <HolderWarning holder={cardHolder} what="CNIC / B-Form" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="person-cnic-issued" label="Issue date (optional)">
            <DatePickerField id="person-cnic-issued" appearance="admin" value={card.issued} placeholder="Select issue date" max={todayIso()}
              onChange={value => setCard({ issued: value ?? "" })} />
          </Field>
          <div className="flex min-w-0 flex-col gap-1">
            <Field id="person-cnic-expiry" label="Expiry date" error={shown(problems.idCard.expiry)}>
              <DatePickerField id="person-cnic-expiry" appearance="admin" value={card.lifetime ? "" : card.expiry} placeholder={card.lifetime ? "Lifetime" : "Select expiry date"} emptyText={card.lifetime ? "Lifetime" : undefined}
                disabled={card.lifetime} onChange={value => setCard({ expiry: value ?? "" })} />
            </Field>
            <label className="flex min-h-control items-center gap-2 text-body text-foreground">
              <Checkbox checked={card.lifetime} onCheckedChange={checked => setCard({ lifetime: checked === true, expiry: checked === true ? "" : card.expiry })} />
              Lifetime
            </label>
          </div>
        </div>
        {!card.lifetime && expired(card.expiry) && <Warning>This ID card has expired.</Warning>}
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-3 border-t border-border pt-3">
        <legend className="text-body font-semibold text-foreground">Passport (optional)</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="person-passport" label="Passport number" error={shown(problems.passport.number)}>
            <Input id="person-passport" autoComplete="off" value={passport.number} maxLength={20} placeholder="AB1234567"
              className="h-control text-body uppercase" aria-invalid={Boolean(shown(problems.passport.number))}
              onChange={event => setPassport({ number: passportNumber(event.target.value) })} />
          </Field>
          <Field id="person-passport-country" label="Issuing country" error={shown(problems.passport.country)}>
            <CountrySelect id="person-passport-country" value={passport.country} onChange={country => setPassport({ country })} />
          </Field>
        </div>
        <HolderWarning holder={passportHolder} what="passport" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="person-passport-issued" label="Issue date (optional)">
            <DatePickerField id="person-passport-issued" appearance="admin" value={passport.issued} placeholder="Select issue date" max={todayIso()}
              onChange={value => setPassport({ issued: value ?? "" })} />
          </Field>
          <Field id="person-passport-expiry" label="Expiry date" error={shown(problems.passport.expiry)}>
            <DatePickerField id="person-passport-expiry" appearance="admin" value={passport.expiry} placeholder="Select expiry date"
              onChange={value => setPassport({ expiry: value ?? "" })} />
          </Field>
        </div>
        {expired(passport.expiry) && <Warning>This passport has expired.</Warning>}
      </fieldset>
    </div>
  );
}

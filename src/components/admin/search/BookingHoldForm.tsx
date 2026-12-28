import { useIsAgencyPhone, useIsAgencyUser } from "@/hooks/use-agency-user";
import { createPortal } from "react-dom";
import { useState, type ReactNode, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronLeft, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel, Input } from "@/components/ui/field";
import { Tag } from "@/components/ui/status-badge";
import { Notice } from "@/components/ui/feedback";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PersonTypeahead } from "@/components/admin/people/PersonTypeahead";
import { SavedTravelersDialog } from "@/components/admin/people/SavedTravelersDialog";
import { PassengerFields } from "@/components/booking/PassengerFields";
import { GroupBookingSteps } from "./GroupBookingSteps";
import { DEFAULT_COUNTRY_CODE } from "@/data/countries";
import { gatewayGet, type GatewayFieldError } from "@/lib/gateway/client";
import { useSiteContact } from "@/lib/site-switches";
import { addDocument, type DocumentInput, type PersonSummary } from "@/lib/saved-people/api";
import { fullName } from "@/lib/saved-people/states";
import { formatMoney } from "@/lib/admin-bookings/format";
import { countryCode } from "@/lib/public-booking";
import {
  AGE_TEXT, FORM_TITLE, GATEWAY_TITLE, createPassengerDetails, passengerErrors, requiredDocuments, usesPassport, type DocType, type PassengerDetails,
  type PassengerKind, type RequiredDocument,
} from "@/lib/passenger-details";
import { cn } from "@/lib/utils";

// One booking form for every admin hold (Search > Flights and Search > Group Ticketing; the Group
// "Hold group seats" page is the standard). The two flows differ only by the props they pass:
// passenger types and counts, the right-hand fare panel (Flights: fare-confirmed timer; Group:
// confirmed at hold), the selling price card (Group) and what the page does with the values.
// Each traveler card is the website checkout's passenger form (PassengerFields: same fields, order, labels and
// checks). The gateway checks every value and decides every amount; nothing here computes money.

export type PassengerType = "ADT" | "CHD" | "INF";
type IdType = "PSPT" | "NATI";
export interface Money { amount_minor: number; currency: string }

export const CARD = "flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card px-card py-4 shadow-card";
const TYPE_LABEL: Record<PassengerType, string> = { ADT: "Adult", CHD: "Child", INF: "Infant" };
const KIND: Record<PassengerType, PassengerKind> = { ADT: "adult", CHD: "child", INF: "infant" };

export interface BookingCustomer {
  /** Given name(s) and surname, as on the document (airlines need both). */
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  id_type: IdType;
  document_number: string;
  alsoAdult1: boolean;
  save: boolean;
  /** The existing customer picked with Search existing customer: the form is filled from it and stays editable; the
   *  gateway updates that record (never a second one). */
  saved: PersonSummary | null;
}

export interface BookingTraveler {
  type: PassengerType;
  /** The website's passenger fields (names, title, gender, date of birth, document, countries, expiry). */
  details: PassengerDetails;
  /** Infants: the adult it travels with, counted among adults from 0. */
  travels_with: number;
  save: boolean;
  /** The saved traveler the card was filled from (the gateway links the details to them by document number). */
  picked: PersonSummary | null;
}

export interface PassengerCounts { adults: number; children: number; infants: number }

export const blankCustomer = (): BookingCustomer => ({
  first_name: "", last_name: "", phone: "", email: "", id_type: "PSPT", document_number: "", alsoAdult1: true, save: true, saved: null,
});

export const blankTraveler = (type: PassengerType = "ADT", travelsWith = 0, label = TYPE_LABEL[type]): BookingTraveler => ({
  // Countries as ISO alpha-3 codes: the admin's country list (PassengerFields "admin").
  type, details: { ...createPassengerDetails(KIND[type], label), nationality: DEFAULT_COUNTRY_CODE, issuanceCountry: DEFAULT_COUNTRY_CODE },
  travels_with: travelsWith, save: true, picked: null,
});

/** One card per traveler from the search counts: adults, then children, then infants (infant n with adult n). */
export function initialTravelers({ adults, children, infants }: PassengerCounts): BookingTraveler[] {
  return [
    ...Array.from({ length: adults }, (_, index) => blankTraveler("ADT", 0, `Adult ${index + 1}`)),
    ...Array.from({ length: children }, (_, index) => blankTraveler("CHD", 0, `Child ${index + 1}`)),
    ...Array.from({ length: infants }, (_, index) => blankTraveler("INF", Math.min(index, Math.max(adults - 1, 0)), `Infant ${index + 1}`)),
  ];
}

/** The saved document to fill from: the one the airline asks for on this fare (a saved CNIC when it needs a CNIC),
 *  else a passport still valid, else any passport, else the first document. */
function bestDocument(person: PersonSummary, prefer?: DocType) {
  if (prefer === "cnic") {
    const cnic = person.documents.find(document => document.id_type === "NATI");
    if (cnic) return cnic;
  }
  const passports = person.documents.filter(document => document.id_type === "PSPT");
  return passports.find(document => document.document_validity !== "expired") ?? passports[0] ?? person.documents[0];
}

/** A saved person into the card's fields (everything stays editable). `prefer`: the document this fare needs. */
export function detailsFromPerson(person: PersonSummary, current: PassengerDetails, prefer?: DocType): PassengerDetails {
  const document = bestDocument(person, prefer);
  const title = person.title ? FORM_TITLE[person.title] ?? current.title : current.title;
  const gender = title === "mr" || title === "master" ? "male" : title === "mrs" || title === "miss" || title === "ms" ? "female" : current.gender;
  return {
    ...current, title, gender, firstName: person.first_name, lastName: person.last_name, dob: person.date_of_birth ?? current.dob,
    nationality: person.nationality ?? current.nationality,
    docType: document ? (document.id_type === "NATI" ? "cnic" : "passport") : current.docType,
    docNumber: document?.document_number ?? current.docNumber,
    issuanceCountry: document?.id_type === "PSPT" ? document.document_country : current.issuanceCountry,
    expiryDate: document?.id_type === "PSPT" ? document.document_expiry ?? undefined : undefined,
    issueDate: document?.id_type === "PSPT" ? document.document_issue_date ?? undefined : undefined,
  };
}

/** Adult 1 shows the customer's name and document while "The customer is also Adult 1" is ticked. */
export const shownDetails = (index: number, traveler: BookingTraveler, customer: BookingCustomer): PassengerDetails =>
  index === 0 && customer.alsoAdult1
    ? { ...traveler.details, firstName: customer.first_name, lastName: customer.last_name,
      docType: customer.id_type === "NATI" ? "cnic" : "passport", docNumber: customer.document_number }
    : traveler.details;

/** Issue 316: a document typed on the booking for a picked saved customer who didn't have one of that type (a passport for
 *  an international trip, a CNIC for a domestic one) is added to their profile once the booking is made. Never blocks the
 *  booking: a document the gateway refuses (e.g. saved on someone else) is left unsaved. */
export async function saveNewDocuments({ customer, travelers }: Pick<BookingValues, "customer" | "travelers">) {
  const keyOf = (idType: string, number: string) => `${idType}:${number.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}`;
  const adds: Promise<unknown>[] = [];
  travelers.forEach((traveler, index) => {
    const person = traveler.picked ?? (index === 0 && customer.alsoAdult1 ? customer.saved : null);
    if (!person) return;
    const details = shownDetails(index, traveler, customer);
    const passport = usesPassport(details);
    const number = details.docNumber.replace(passport ? /[^A-Za-z0-9]/g : /\D/g, "").toUpperCase();
    const idType = passport ? "PSPT" : "NATI";
    if (!number || (person.documents ?? []).some(d => keyOf(d.id_type, d.document_number) === keyOf(idType, number))) return;
    if ((person.documents ?? []).some(d => d.id_type === idType)) return;  // a different number of a type they have: edited on their page
    const country = passport ? countryCode(details.issuanceCountry) : "PAK";
    if (!country || (passport && !details.expiryDate)) return;
    const body: DocumentInput = { id_type: idType, document_country: country, document_number: number,
      document_expiry: passport ? details.expiryDate || null : null, document_issue_date: passport ? details.issueDate || null : null };
    adds.push(Promise.resolve().then(() => addDocument(person.id, body)).catch(() => null));
  });
  await Promise.all(adds);
}

/** The form's labels for the gateway's field names (the website's words), so messages say "Last Name is required". */
const FIELD_LABELS: Record<string, string> = {
  first_name: "First Name", last_name: "Last Name", full_name: "First and last name", phone: "Mobile Number", phone_code: "Mobile Number", email: "Email",
  title: "Title", gender: "Gender", date_of_birth: "Date of Birth", nationality: "Nationality", id_type: "Document",
  document_number: "Document number", document_expiry: "Date of Expiry", document_issue_date: "Date of Issue", document_country: "Country of Issuance", travels_with: "Travels with",
  selling_price_per_adult: "Selling price per adult",
};

/** Gateway field names <-> the shared passenger fields. */
const TO_FIELD: Record<string, string> = {
  first_name: "firstName", last_name: "lastName", date_of_birth: "dob", document_number: "docNumber", document_expiry: "expiryDate", document_issue_date: "issueDate",
  document_country: "issuanceCountry", id_type: "docType", title: "title", gender: "gender", nationality: "nationality",
};
const TO_GATEWAY = Object.fromEntries(Object.entries(TO_FIELD).map(([gateway, field]) => [field, gateway]));

/** A field error in the form's words: "Last Name is required" for a missing value, "Email isn't valid" for a pattern
 *  the gateway rejects; the gateway's own sentence otherwise. */
function fieldMessage(key: string, message: string) {
  const label = FIELD_LABELS[key.split(".").pop() ?? ""];
  if (!label) return message;
  if (/^(field )?required\b|^required[.:]|missing|is required/i.test(message)) return `${label} is required`;
  if (/should match pattern|string_pattern|not a valid/i.test(message)) return `${label} isn't valid`;
  return message;
}

const optional = (value: string) => value.trim() || null;

/** The customer card both hold endpoints take. Typed values always go; with an existing customer its id goes too, so
 *  the gateway updates that record (newer phone, email, document) instead of creating another. */
export function customerCard(customer: BookingCustomer) {
  return {
    ...(customer.saved ? { customer_id: customer.saved.id } : {}),
    first_name: customer.first_name.trim(), last_name: customer.last_name.trim(), phone: customer.phone.trim(), email: customer.email.trim(),
    id_type: customer.id_type, document_number: optional(customer.document_number),
    save_for_next_time: customer.saved ? true : customer.save,
  };
}

/** One passenger for the hold request: the typed details (a picked saved traveler is matched by the gateway on the
 *  document number, so no duplicate is made). `withGender`: the Group hold checks the gender against the title. */
export function passengerRequest(traveler: BookingTraveler, index: number, customer: BookingCustomer, withGender: boolean) {
  const details = shownDetails(index, traveler, customer);
  const passport = usesPassport(details);
  const infant = traveler.type === "INF" ? { travels_with: traveler.travels_with } : {};
  const gender = withGender ? { gender: details.gender === "female" ? "F" : "M" } : {};
  const single = singleNamePerson(traveler, index, customer);
  // Adult 1 as the customer has no box of its own: it follows "Save this customer for next time" (issue 470).
  const save = index === 0 && customer.alsoAdult1 ? (customer.saved ? true : customer.save) : traveler.save;
  if (single) {
    const number = details.docNumber.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const document = single.documents.find(saved => saved.document_number.replace(/[^A-Za-z0-9]/g, "").toUpperCase() === number);
    return {
      type: traveler.type, title: GATEWAY_TITLE[details.title] ?? "MR", ...gender, traveler_id: single.id,
      ...(document ? { document_id: document.id } : {}), ...infant, save_for_next_time: save,
    };
  }
  return {
    type: traveler.type, title: GATEWAY_TITLE[details.title] ?? "MR", ...gender,
    first_name: details.firstName.trim() || null, last_name: details.lastName.trim() || null, date_of_birth: details.dob || null,
    id_type: passport ? "PSPT" : "NATI", document_number: optional(details.docNumber.replace(/[\s-]/g, "").toUpperCase()),
    document_country: passport ? countryCode(details.issuanceCountry) ?? null : "PAK", nationality: countryCode(details.nationality) ?? null,
    document_expiry: passport ? details.expiryDate || null : null,
    ...(passport && details.issueDate ? { document_issue_date: details.issueDate } : {}), ...infant, save_for_next_time: save,
  };
}

/** Issue 333: the saved person behind a traveler card whose passport has only one name (a picked saved traveler, or the
 *  customer shown as Adult 1). Such a card is sent as the saved person; the gateway makes the ticket name from the airline's rule. */
export function singleNamePerson(traveler: BookingTraveler, index: number, customer: BookingCustomer): PersonSummary | null {
  const person = traveler.picked ?? (index === 0 && customer.alsoAdult1 ? customer.saved : null);
  return person?.passport_single_name ? person : null;
}

/** The single-name passengers of a hold, for the ticket-name preview (position, saved person, title). */
export function singleNamePassengers({ customer, travelers }: Pick<BookingValues, "customer" | "travelers">) {
  return travelers.flatMap((traveler, index) => {
    const person = singleNamePerson(traveler, index, customer);
    return person ? [{ position: index, traveler_id: person.id, title: GATEWAY_TITLE[shownDetails(index, traveler, customer).title] ?? person.title ?? null }] : [];
  }) as { position: number; traveler_id: string; title: "MR" | "MRS" | "MISS" | "MASTER" | null }[];
}

export interface FormErrors { fields: Record<string, string[]>; message: string | null }
export const NO_ERRORS: FormErrors = { fields: {}, message: null };

/** Gateway field errors by key: "contact.email", "passengers.0.first_name", "passengers.0" (whole card). */
export function fieldErrorMap(errors: GatewayFieldError[]) {
  const map: Record<string, string[]> = {};
  for (const error of errors) (map[error.path.join(".")] ??= []).push(error.message);
  return map;
}

export interface BookingValues {
  customer: BookingCustomer;
  travelers: BookingTraveler[];
  /** Group: the selling price per adult typed on the form (whole rupees); null when the flow has none. */
  sellingPerAdult: Money | null;
}

function Field({ id, label, error, hint, children, className }: { id: string; label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint && <p className="text-helper text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-helper text-status-critical-text">{error}</p>}
    </div>
  );
}

/** "Filled from <name>" above a card filled from a saved record, with a way to clear it. */
function FilledFrom({ person, what, onClear }: { person: PersonSummary; what: string; onClear: () => void }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
      <p className="min-w-0 truncate text-body text-foreground" title={fullName(person)}>
        <span className="text-muted-foreground">Filled from {what}: </span><span className="font-semibold">{fullName(person)}</span>
      </p>
      <Button type="button" variant="ghost" size="control-sm" onClick={onClear} aria-label={`Clear ${what}`}><X className="h-4 w-4" aria-hidden="true" />Clear</Button>
    </div>
  );
}

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "2 adults · 1 child · 1 infant". */
export function passengerText({ adults, children, infants }: PassengerCounts) {
  return [counted(adults, "adult", "adults"), children ? counted(children, "child", "children") : null, infants ? counted(infants, "infant", "infants") : null]
    .filter(Boolean).join(" · ");
}

/** The signed-in account's own number and email (issue 538): the agency's registered ones for agency users, Travelian's
 *  (Website > Branding) for Travelian users. */
function useAccountContact(enabled: boolean): { phone: string; email: string } {
  const agencyUser = useIsAgencyUser();
  const site = useSiteContact();
  const agency = useQuery({ queryKey: ["agency-me"], queryFn: () => gatewayGet("/v1/agencies/me"), enabled: enabled && agencyUser, staleTime: 60_000 });
  return agencyUser ? { phone: agency.data?.contact_phone ?? "", email: agency.data?.contact_email ?? "" } : { phone: site.phone, email: site.email };
}

// Customer (Group), then one card per traveler, then (Group) the selling price. Flights (onePassenger, issue 538): the
// customer is Adult 1 and their number and email sit in Contact information. The Hold seats button sits
// in the fare panel and submits this form by its id.
const AGE_LABEL = { adult: "Adult", child: "Child", infant: "Infant" } as const;

export function BookingHoldForm({ formId, counts, canSubmit, onSubmit, errors, defaultSelling, travelDate, documents, needsIssueDate = false, onePassenger = false }: {
  formId: string;
  counts: PassengerCounts;
  canSubmit: boolean;
  /** Called with the typed values; the page builds its request, calls the gateway and reports errors back through `errors`. */
  onSubmit: (values: BookingValues) => void;
  errors: FormErrors;
  /** Group: the fare's selling price per adult (supplier price + markup), the selling price field's starting value. */
  defaultSelling?: Money | null;
  /** The last travel date (ISO): passports must be valid after it. */
  travelDate?: string;
  /** This fare needs every traveler's passport issue date. */
  needsIssueDate?: boolean;
  /** From the fare check: travelers whose airline needs a CNIC (or a passport) on this fare, asked for before the hold. */
  documents?: RequiredDocument[] | null;
  /** Flights (issue 538): no separate customer card. Adult 1 is the customer and is always saved. */
  onePassenger?: boolean;
}) {
  // An agency saves a customer only on purpose (issue 470).
  const agency = useIsAgencyUser();
  const agencyPhone = useIsAgencyPhone();
  const emptyCustomer = () => ({ ...blankCustomer(), save: onePassenger || !agency });
  const [customer, setCustomer] = useState<BookingCustomer>(emptyCustomer);
  const [travelers, setTravelers] = useState<BookingTraveler[]>(() => initialTravelers(counts));
  /** Issue 167: which traveler's "Saved Travelers" popup is open. */
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const [selling, setSelling] = useState<string | null>(null);
  const [localErrors, setLocalErrors] = useState<FormErrors | null>(null);
  /** Contact information as typed or filled from a saved customer; null follows the account's. */
  const [contact, setContact] = useState<{ phone: string | null; email: string | null }>({ phone: null, email: null });
  const account = useAccountContact(onePassenger);
  const ownContact = () => setContact({ phone: null, email: null });
  const booking: BookingCustomer = onePassenger ? { ...customer, phone: contact.phone ?? account.phone, email: contact.email ?? account.email } : customer;
  const shown = localErrors ?? errors;
  // The form's own checks are already in the website's words; only the gateway's technical ones are reworded.
  const fieldError = (key: string) => shown.fields[key]?.map(message => (localErrors ? message : fieldMessage(key, message))).join(" ");
  const sellingText = selling ?? (defaultSelling ? String(Math.round(defaultSelling.amount_minor / 100)) : "");
  const adults = travelers.filter(traveler => traveler.type === "ADT").length;
  const requiredDocs = requiredDocuments(travelers.map(traveler => traveler.details), documents);
  const setTraveler = (index: number, change: Partial<BookingTraveler>) =>
    setTravelers(current => current.map((traveler, i) => (i === index ? { ...traveler, ...change } : traveler)));
  const setDetails = (index: number, patch: Partial<PassengerDetails>) =>
    setTravelers(current => current.map((traveler, i) => (i === index ? { ...traveler, details: { ...traveler.details, ...patch } } : traveler)));
  /** Adult 1's name and document are the customer's while "The customer is also Adult 1" is ticked (one value, editable on both). */
  const changeTraveler = (index: number, patch: Partial<PassengerDetails>) => {
    if (index === 0 && customer.alsoAdult1) {
      const { firstName, lastName, docType, docNumber, ...rest } = patch;
      setCustomer(current => ({
        ...current,
        ...(firstName !== undefined ? { first_name: firstName } : {}),
        ...(lastName !== undefined ? { last_name: lastName } : {}),
        ...(docType !== undefined ? { id_type: docType === "cnic" ? "NATI" as const : "PSPT" as const } : {}),
        ...(docNumber !== undefined ? { document_number: docNumber } : {}),
      }));
      if (Object.keys(rest).length) setDetails(0, rest);
      return;
    }
    setDetails(index, patch);
  };
  const setAlsoAdult1 = (alsoAdult1: boolean) => {
    // Unticking keeps what Adult 1 showed, so nothing typed is lost.
    if (!alsoAdult1 && travelers[0]) setDetails(0, shownDetails(0, travelers[0], customer));
    setCustomer(current => ({ ...current, alsoAdult1 }));
  };

  const cardLabel = (index: number) => travelers[index]?.details.label ?? `Traveler ${index + 1}`;

  /** Search existing customer: fill the customer card (and Adult 1 when the customer travels), all still editable. */
  const pickCustomer = (person: PersonSummary) => {
    const document = bestDocument(person, customer.alsoAdult1 ? requiredDocs[0] : undefined);
    setCustomer(current => ({
      ...current, saved: person, first_name: person.first_name, last_name: person.last_name, phone: person.phone ?? "", email: person.email ?? "",
      id_type: document?.id_type === "NATI" ? "NATI" : "PSPT", document_number: document?.document_number ?? "",
    }));
    setContact({ phone: person.phone || null, email: person.email || null });
    if (customer.alsoAdult1 && travelers[0]) {
      const { firstName: _first, lastName: _last, docType: _type, docNumber: _number, ...rest } = detailsFromPerson(person, travelers[0].details, requiredDocs[0]);
      setDetails(0, rest);
    }
    setLocalErrors(null);
  };

  /** Required before calling the gateway: the customer's name, phone and email; each traveler as on the website
   *  (lib/passenger-details). Each problem shows under its field; the banner lists them. */
  const missingFields = () => {
    const fields: Record<string, string[]> = {};
    // Issue 333: a customer or traveler whose passport has only one name has the other name empty.
    const oneName = Boolean(customer.saved?.passport_single_name);
    // One passenger card (Flights): the names are checked on Adult 1's own fields.
    for (const name of onePassenger ? ["phone", "email"] as const : ["first_name", "last_name", "phone", "email"] as const) {
      if (!booking[name].trim() && !(oneName && (name === "first_name" || name === "last_name"))) fields[`contact.${name}`] = [`${FIELD_LABELS[name]} is required`];
    }
    travelers.forEach((traveler, index) => {
      const oneNameCard = singleNamePerson(traveler, index, customer) !== null;
      for (const [field, message] of Object.entries(passengerErrors(shownDetails(index, traveler, customer), travelDate, requiredDocs[index], needsIssueDate))) {
        if (oneNameCard && (field === "firstName" || field === "lastName")) continue;
        fields[`passengers.${index}.${TO_GATEWAY[field] ?? field}`] = [message as string];
      }
    });
    return fields;
  };

  const submit = () => {
    if (!canSubmit) return;
    const missing = missingFields();
    if (Object.keys(missing).length) {
      setLocalErrors({ fields: missing, message: null });
      return;
    }
    const rupees = sellingText.trim();
    if (defaultSelling && !/^[1-9]\d*$/.test(rupees)) {
      setLocalErrors({ fields: { selling_price_per_adult: ["Enter the selling price in whole rupees."] }, message: "Check the selling price." });
      return;
    }
    setLocalErrors(null);
    onSubmit({ customer: booking, travelers, sellingPerAdult: defaultSelling ? { amount_minor: Number(rupees) * 100, currency: defaultSelling.currency } : null });
  };

  /** One traveler's errors for the shared fields: "passengers.0.first_name" -> firstName. */
  const travelerErrors = (index: number) => Object.fromEntries(Object.keys(shown.fields)
    // One passenger card: what the gateway says about the customer's name or document is about Adult 1.
    .filter(key => key.startsWith(`passengers.${index}.`) || (onePassenger && index === 0 && /^contact\.(first_name|last_name|id_type|document_number)$/.test(key)))
    // Adult 1's own message wins when both are about the same field.
    .sort(key => (key.startsWith("contact.") ? -1 : 1))
    .map(key => { const name = key.split(".").pop()!; return [TO_FIELD[name] ?? name, fieldError(key)]; }));

  const customerInput = (name: "first_name" | "last_name" | "phone" | "email" | "document_number", label: string, placeholder: string, type = "text") => (
    <Field id={`customer-${name}`} label={label} error={fieldError(`contact.${name}`)}>
      <Input id={`customer-${name}`} type={type} value={booking[name]} placeholder={placeholder} autoComplete="off"
        maxLength={name === "email" ? 50 : name === "document_number" ? 20 : name === "phone" ? 24 : 30}
        aria-invalid={Boolean(fieldError(`contact.${name}`))} aria-describedby={fieldError(`contact.${name}`) ? `customer-${name}-error` : undefined}
        onChange={event => {
          if (onePassenger && (name === "phone" || name === "email")) { setContact(current => ({ ...current, [name]: event.target.value })); return; }
          setCustomer({ ...customer, [name]: name === "document_number" && customer.id_type === "NATI" ? event.target.value.replace(/[^\d]/g, "") : event.target.value });
        }} />
    </Field>
  );

  const customerSearch = (
    <>
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor="customer-find">Search existing customer</FieldLabel>
        <PersonTypeahead id="customer-find" label="Search existing customer" kind="customer" placeholder="Name, phone, email, or passport or CNIC number"
          emptyText={agency && !onePassenger ? "No customer matches. Type the details below." : "No customer matches. Type the details below: a new customer is saved with the booking."}
          onPick={pickCustomer} />
      </div>
      {customer.saved && (
        <FilledFrom person={customer.saved} what="existing customer" onClear={() => {
          setCustomer(current => ({ ...emptyCustomer(), alsoAdult1: current.alsoAdult1 }));
          // One passenger card: clearing empties all of Adult 1 and puts the account's contact back.
          if (onePassenger) { ownContact(); setTravelers(current => current.map((entry, i) => (i === 0 ? blankTraveler(entry.type, entry.travels_with, entry.details.label) : entry))); }
        }} />
      )}
    </>
  );

  return (
    <>
      <form id={formId} noValidate aria-label="Traveler details"
        className={cn("flex min-w-0 flex-col gap-section-gap", agencyPhone && "[&_[class*=h-control]]:h-11 [&_label:has([role=checkbox])]:min-h-11")} onSubmit={event => { event.preventDefault(); submit(); }}>
        {!onePassenger && <section aria-labelledby="customer-title" className={CARD}>
          <div>
            <h2 id="customer-title" className="font-display text-section font-semibold text-brand-navy">Customer</h2>
            <p className="text-body text-muted-foreground">The person who pays for this booking. Search for an existing customer, or type the details to add one.</p>
          </div>
          {customerSearch}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {customerInput("first_name", "First Name *", "Given Name")}
            {customerInput("last_name", "Last Name *", "Surnames")}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {customerInput("phone", "Mobile Number *", "+92 300 1234567", "tel")}
            {customerInput("email", "Email *", "name@example.com", "email")}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="customer-id_type" label="Document">
              <Select value={customer.id_type} onValueChange={id_type => setCustomer({ ...customer, id_type: id_type as IdType, document_number: "" })}>
                <SelectTrigger id="customer-id_type" className="h-control text-body"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PSPT" className="text-body">Passport</SelectItem>
                  <SelectItem value="NATI" className="text-body">CNIC / B-form (Pakistan)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {customerInput("document_number", customer.id_type === "NATI" ? "CNIC / B-form Number" : "Passport Number",
              customer.id_type === "NATI" ? "e.g. 3520112345671" : "e.g. AB1234567")}
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-body text-foreground">
              <Checkbox checked={customer.alsoAdult1} onCheckedChange={checked => setAlsoAdult1(checked === true)} />
              The customer is also Adult 1
            </label>
            {customer.saved ? (
              <p className="text-helper text-muted-foreground">Changes to the phone, email or document are saved to this customer's record.</p>
            ) : (
              <label className="flex items-center gap-2 text-body text-foreground">
                <Checkbox checked={customer.save} onCheckedChange={checked => setCustomer({ ...customer, save: checked === true })} />
                Save this customer for next time
              </label>
            )}
          </div>
        </section>}

        {travelers.map((traveler, index) => {
          const label = traveler.details.label;
          const id = (field: string) => `traveler-${index}-${field}`;
          const customerIsAdult1 = index === 0 && customer.alsoAdult1;
          return (
            <section key={index} aria-label={label} className={CARD}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-section font-semibold text-brand-navy">{label}</h2>
                  <p className="text-label text-muted-foreground">{AGE_TEXT[traveler.details.passengerType]}</p>
                </div>
                {customerIsAdult1 ? (!onePassenger && <Tag tone="teal">The customer</Tag>) : (
                  // Issue 167: the website's Traveler Details form plus one button that opens the saved travelers in a popup.
                  <Button size="control" type="button" variant="outline" onClick={() => setPickerFor(index)} aria-label={`Saved Travelers, ${label}`}>
                    <Users className="h-4 w-4" aria-hidden="true" /> Saved Travelers
                  </Button>
                )}
              </div>
              {onePassenger && index === 0 && customerSearch}
              {onePassenger && index === 0 && customer.saved && (
                <p className="text-helper text-muted-foreground">Changes to the phone, email or document are saved to this customer's record.</p>
              )}
              {!customerIsAdult1 && traveler.picked && (
                <FilledFrom person={traveler.picked} what="saved traveler" onClear={() => setTravelers(current => current.map((entry, i) => (
                  i === index ? { ...blankTraveler(entry.type, entry.travels_with, entry.details.label), save: entry.save } : entry)))} />
              )}
              {singleNamePerson(traveler, index, customer) && (
                <p className="text-helper text-muted-foreground">Passport has only one name. The ticket name is made from the airline's rule, and you confirm it before the seats are held.</p>
              )}
              {fieldError(`passengers.${index}`) && <p role="alert" className="text-body text-status-critical-text">{fieldError(`passengers.${index}`)}</p>}
              <PassengerFields idPrefix={`traveler-${index}`} appearance="admin" agencyPhone={agencyPhone} travelDate={travelDate} requiredDoc={requiredDocs[index]} needsIssueDate={needsIssueDate}
                value={shownDetails(index, traveler, customer)} onChange={patch => changeTraveler(index, patch)} errors={travelerErrors(index)} />
              {traveler.type === "INF" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field id={id("travels_with")} label="Travels with" error={fieldError(`passengers.${index}.travels_with`)} hint="Each infant needs its own adult">
                    <Select value={String(traveler.travels_with)} onValueChange={value => setTraveler(index, { travels_with: Number(value) })}>
                      <SelectTrigger id={id("travels_with")} className="h-control text-body"><SelectValue /></SelectTrigger>
                      <SelectContent>{Array.from({ length: adults }, (_, adult) => <SelectItem key={adult} value={String(adult)} className="text-body">Adult {adult + 1}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                </div>
              )}
              {!customerIsAdult1 && (
                <label className="flex items-center gap-2 text-body text-foreground">
                  <Checkbox checked={traveler.save} onCheckedChange={checked => setTraveler(index, { save: checked === true })} aria-label={`Save this traveler for next time, ${label}`} />
                  Save this traveler for next time
                </label>
              )}
            </section>
          );
        })}

        {onePassenger && (
          <section aria-labelledby="contact-title" className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="contact-title" className="font-display text-section font-semibold text-brand-navy">Contact information</h2>
              <Button type="button" variant="outline" size="control" onClick={ownContact}
                disabled={booking.phone === account.phone && booking.email === account.email}>Use my account details</Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {customerInput("phone", "Mobile Number *", "+92 300 1234567", "tel")}
              {customerInput("email", "Email *", "name@example.com", "email")}
            </div>
          </section>
        )}

        {defaultSelling && (
          <section aria-labelledby="selling-title" className={CARD}>
            <div>
              <h2 id="selling-title" className="font-display text-section font-semibold text-brand-navy">Selling price</h2>
              <p className="text-body text-muted-foreground">What the customer pays. It can't be below the supplier price.</p>
            </div>
            <div className="w-full max-w-[16rem]">
              <Field id="selling_price_per_adult" label="Selling price per adult (Rs)" error={fieldError("selling_price_per_adult")}>
                <Input id="selling_price_per_adult" inputMode="numeric" value={sellingText} autoComplete="off" maxLength={9}
                  aria-invalid={Boolean(fieldError("selling_price_per_adult"))}
                  aria-describedby={fieldError("selling_price_per_adult") ? "selling_price_per_adult-error" : undefined}
                  onChange={event => setSelling(event.target.value.replace(/[^\d]/g, ""))} />
              </Field>
            </div>
          </section>
        )}

        {(() => {
          // The banner names the fields to fix, in the form's words ("Last Name (Adult 1)"), else the gateway's sentence.
          // A field whose message says more than "is required" / "isn't valid" (e.g. the airline needs a CNIC) carries it.
          const fields = Object.keys(shown.fields).filter(key => FIELD_LABELS[key.split(".").pop() ?? ""]).map(key => {
            const [scope, position] = key.split(".");
            const contactPlace = !onePassenger ? "Customer" : /^(phone|email)/.test(position) ? "Contact information" : cardLabel(0);
            const where = scope === "contact" ? contactPlace : scope === "passengers" ? cardLabel(Number(position)) : null;
            const label = `${FIELD_LABELS[key.split(".").pop()!]}${where ? ` (${where})` : ""}`;
            const said = fieldError(key) ?? "";
            const plain = !said || /\b(is required|isn't valid)$/.test(said);
            return plain ? label : `${label}: ${said.replace(/\.$/, "")}`;
          });
          const unique = [...new Set(fields)];
          const list = unique.length ? `Check ${unique.length === 1 ? "this field" : "these fields"}: ${unique.join(unique.some(item => item.includes(": ")) ? "; " : ", ")}.` : null;
          // A specific sentence from the gateway ("Sana is under 12 ...") stays; a generic one gives way to the list.
          const generic = !shown.message || /^(some details need correcting|check the customer's details)/i.test(shown.message);
          const text = [generic && list ? null : shown.message, list].filter(Boolean).join(" ");
          return text ? <Notice tone="critical">{text}</Notice> : null;
        })()}
      </form>
      {pickerFor !== null && travelers[pickerFor] && (
        <SavedTravelersDialog open onOpenChange={open => { if (!open) setPickerFor(null); }}
          travelerLabel={travelers[pickerFor].details.label} typeLabel={AGE_LABEL[travelers[pickerFor].details.passengerType]}
          onPick={person => setTraveler(pickerFor, { picked: person, details: detailsFromPerson(person, travelers[pickerFor].details, requiredDocs[pickerFor]) })} />
      )}

    </>
  );
}

/** The admin-only cost block in the fare panel. The gateway sends these only with the cost and margin
 *  permission (provider names only with the supplier names permission); nothing shows otherwise. */
export function AdminOnlyCost({ provider, source, supplierCost, margin }: {
  provider?: string | null; source?: string | null; supplierCost?: string | null; margin?: string | null;
}) {
  if (!provider && !source && !supplierCost && !margin) return null;
  return (
    <div aria-label="Admin only" className="flex flex-col gap-0.5 rounded-md border border-dashed border-border px-2.5 py-2 text-label text-muted-foreground">
      <p className="font-semibold text-foreground">Admin only</p>
      {provider && <p className="truncate" title={provider}>Provider: {provider}</p>}
      {source && <p className="truncate" title={source}>Source: {source}</p>}
      {(supplierCost || margin) && <p>{[supplierCost && `Supplier cost ${supplierCost}`, margin && `Margin ${margin}`].filter(Boolean).join(" · ")}</p>}
      <p>(only with the cost and margin permission)</p>
    </div>
  );
}

export const money = (value?: Money | null) => (value ? formatMoney(value) : null);

/** The right-hand panel: the selected fare, how its price is confirmed, the admin-only block and Hold seats. */
export function FarePanel({ title, children, pricing, adminOnly, notice, formId, canHold, pending, footnote, submitLabel, total }: {
  title: string;
  /** Replaces "Hold seats" (restricted airlines: "Send request to book"). */
  submitLabel?: string;
  /** The booking total: phones then keep it and the button in a bar at the bottom of the screen (issue 470). */
  total?: string;
  children: ReactNode;
  /** Flights: the fare-confirmed badge and timer. Group: "The price is confirmed when the seats are held." */
  pricing: ReactNode;
  adminOnly?: ReactNode;
  /** Why the fare can't be held (seats, provider), shown above the button. */
  notice?: ReactNode;
  formId: string;
  canHold: boolean;
  pending: boolean;
  footnote: string;
}) {
  const isPhone = useIsAgencyPhone();
  const action = pending ? (submitLabel ? "Sending…" : "Holding seats…") : (submitLabel ?? "Hold seats");
  const bar = isPhone && Boolean(total);
  return (
    <aside aria-labelledby="selected-fare-title" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card px-card py-4 shadow-card lg:sticky lg:top-4">
      <h2 id="selected-fare-title" className="font-display text-section font-semibold text-brand-navy">{title}</h2>
      {children}
      {pricing}
      {adminOnly}
      {notice}
      {bar ? <HoldBar total={total!} formId={formId} label={action} disabled={!canHold || pending} /> : (
        <Button size="control" type="submit" form={formId} variant="primary" className="w-full" disabled={!canHold || pending}>{action}</Button>
      )}
      <p className="text-helper text-muted-foreground">{footnote}</p>
    </aside>
  );
}

const TYPING = "input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true]";

/** Phones: the total and the Hold seats button stay at the bottom of the screen. The bar steps aside while a text field
 *  has focus (the keyboard is up), and the page gets room at its end so nothing stays under it. */
function HoldBar({ total, formId, label, disabled }: { total: string; formId: string; label: string; disabled: boolean }) {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const update = () => setTyping(Boolean(document.activeElement?.matches(TYPING)));
    const later = () => window.setTimeout(update, 0);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    document.body.classList.add("has-checkout-action-bar");
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
      document.body.classList.remove("has-checkout-action-bar");
    };
  }, []);
  return createPortal(
    <div role="region" aria-label="Total and hold" data-testid="hold-bar" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      className={cn("fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-border bg-card px-4 pt-3 shadow-lg", typing && "hidden")}>
      <p className="min-w-0 flex-1 text-label text-muted-foreground">Total<span className="block truncate text-section font-bold tabular-nums text-foreground">{total}</span></p>
      <Button size="control" type="submit" form={formId} variant="primary" className="h-11 shrink-0" disabled={disabled}>{label}</Button>
    </div>,
    document.body,
  );
}

/** The page frame: Back to results, title and subtitle, the 4-step stepper, then form and panel side by side. */
export function BookingHoldLayout({ backTo, title, subtitle, children }: { backTo: string; title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-col gap-3">
        <Link to={backTo} className="inline-flex items-center gap-1 self-start text-label font-medium text-teal hover:underline">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />Back to results
        </Link>
        <div>
          <h1 className="font-display text-page-title font-bold text-brand-navy">{title}</h1>
          <p className="text-body text-muted-foreground">{subtitle}</p>
        </div>
        <GroupBookingSteps current={2} />
      </div>
      {children}
    </div>
  );
}

/** Form on the left, fare panel on the right (stacked on small screens). */
export function BookingHoldColumns({ form, panel }: { form: ReactNode; panel: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-section-gap lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]">
      <div className="min-w-0 lg:order-1">{form}</div>
      <div className="min-w-0 lg:order-2">{panel}</div>
    </div>
  );
}

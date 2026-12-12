import { useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CountryPicker } from "@/components/ui/country-picker";
import { CountrySelect } from "@/components/admin/search/CountrySelect";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { addDaysIso, todayIso } from "@/lib/date-iso";
import { AlertTriangle } from "lucide-react";
import {
  LONG_NAME_WARNING, NAME_LETTERS_ONLY, cnicText, NAME_PATTERN, REQUIRED_DOC_TEXT, TITLE_OPTIONS, cleanPassportNumber, dobCalendarStart, dobFareNote, genderForTitle,
  nameIsLong, usesPassport, type DocType, type PassengerDetails, type PassengerField,
} from "@/lib/passenger-details";
import { cn } from "@/lib/utils";

// One passenger's fields, shared by the website checkout and the admin hold form so both ask for the same things in
// the same order with the same labels and checks (lib/passenger-details). Only the control sizing follows each
// surface ("public": the website's 44px rounded fields; "admin": the admin control scale).

const STYLES = {
  public: {
    // Phones: Title | Gender and Nationality | Country of Issuance share a row; the other fields take the full width.
    grid: "grid grid-cols-2 gap-x-3 gap-y-4 md:gap-4",
    span: "col-span-2",
    full: "col-span-2 md:col-span-1",
    label: "text-sm font-medium",
    // #155: every field in error gets the same red border (aria-invalid), not only the date fields.
    control: "mt-1.5 h-11 rounded-xl aria-[invalid=true]:border-destructive",
    gap: "mt-1.5",
    helper: "text-xs text-muted-foreground",
    error: "mt-1 text-xs text-destructive",
  },
  admin: {
    grid: "grid grid-cols-1 gap-3 sm:grid-cols-2",
    span: "sm:col-span-2",
    full: "",
    label: "text-label font-medium text-muted-foreground",
    control: "mt-1 h-control rounded-md text-body aria-[invalid=true]:border-destructive",
    gap: "mt-1",
    helper: "text-helper text-muted-foreground",
    error: "mt-1 text-helper text-status-critical-text",
  },
} as const;

export function PassengerFields({ idPrefix, value, onChange, errors = {}, appearance = "public", travelDate, requiredDoc, needsIssueDate = false, airlineName }: {
  /** Unique per passenger, e.g. "passenger-0": field ids and the data-error-key of each field ("passenger-0-firstName"). */
  idPrefix: string;
  value: PassengerDetails;
  onChange: (patch: Partial<PassengerDetails>) => void;
  /** Messages to show now, per field (the page decides when: after Continue, or the gateway's answer). */
  errors?: Partial<Record<PassengerField | string, string>>;
  appearance?: "public" | "admin";
  /** The last travel date (ISO): passport expiry must be after it, so earlier days can't be picked. */
  travelDate?: string;
  /** The document the airline asks for on this fare (the gateway's fare check): only that one can be chosen. */
  requiredDoc?: DocType;
  /** This fare needs the passport's issue date too. */
  needsIssueDate?: boolean;
  /** Website: the airline's name, for "PIA needs this for this flight." under the CNIC number. */
  airlineName?: string;
}) {
  const s = STYLES[appearance];
  const site = appearance === "public";
  const passport = usesPassport(value);
  // Website (checkout redesign, owner 12 Dec 2026): sentence-case labels without asterisks, as in the approved mockups.
  const label = (adminText: string, siteText: string) => (site ? siteText : adminText);
  const asOn = passport ? "As on passport" : "As on CNIC";
  const gender = genderForTitle(value.title);
  // The airline's document for this fare is chosen for the traveler as soon as it is known (CNIC up front).
  useEffect(() => {
    if (requiredDoc && (value.docType ?? "passport") !== requiredDoc) onChange({ docType: requiredDoc, docNumber: "", expiryDate: undefined });
  }, [requiredDoc, value.docType]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = (field: string) => `${idPrefix}-${field}`;
  const describedBy = (field: string, helper?: boolean) =>
    [helper ? `${id(field)}-helper` : null, errors[field] ? `${id(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  // #155: a name with digits or symbols is flagged as it is typed, not only after Continue.
  const typedNameError = (field: "firstName" | "lastName") => {
    const name = value[field].trim();
    return name && !NAME_PATTERN.test(name) ? NAME_LETTERS_ONLY : undefined;
  };
  errors = { ...errors, firstName: errors.firstName ?? typedNameError("firstName"), lastName: errors.lastName ?? typedNameError("lastName") };
  const error = (field: string) => errors[field] && <p id={`${id(field)}-error`} className={s.error}>{errors[field]}</p>;
  const nameHelperId = `${idPrefix}-name-helper`;
  const today = todayIso();
  // Passport expiry: after the travel date (or today, without one).
  const expiryMin = addDaysIso(travelDate && travelDate > today ? travelDate : today, 1);
  const thisYear = new Date().getFullYear();
  // Issue #52: the age on the last travel date and its fare type, as soon as the date of birth is picked (a mismatch
  // shows as an error at once, not only after Continue).
  const dobNote = dobFareNote(value, travelDate);
  const dobNoteId = `${id("dob")}-note`;
  // Countries: the website's picker (names, the common countries with flags); the admin's full searchable list (all
  // countries, ISO alpha-3 codes). Same field, label and place; countryCode() reads either when the request is built.
  const country = (field: "nationality" | "issuanceCountry", current: string, set: (value: string) => void) => appearance === "admin"
    ? <CountrySelect id={id(field)} value={current} onChange={set} invalid={Boolean(errors[field])} describedBy={describedBy(field)} />
    : <CountryPicker id={id(field)} value={current} onChange={set} />;

  return (
    <div className={s.grid}>
      <div className={site ? s.full : "min-w-0"}>
        <label htmlFor={id("title")} className={s.label}>{label("Title *", "Title")}</label>
        {/* #155: the title sets the gender (Mr, Mstr: Male; Mrs, Ms, Miss: Female); the gender can still be changed. */}
        <Select value={value.title} onValueChange={title => onChange({ title, gender: genderForTitle(title) || value.gender })}>
          <SelectTrigger id={id("title")} className={s.control} aria-describedby={site && gender ? `${id("title")}-gender` : undefined}>
            <SelectValue placeholder="Select title" />
          </SelectTrigger>
          <SelectContent>
            {TITLE_OPTIONS.map(([option, text]) => <SelectItem key={option} value={option}>{text}</SelectItem>)}
          </SelectContent>
        </Select>
        {/* Website: no Gender field; it follows the title (owner, 12 Dec 2026). */}
        {site && gender && <p id={`${id("title")}-gender`} className={cn("mt-1", s.helper)}>Gender set to {gender === "male" ? "Male" : "Female"} from title</p>}
        {error("title")}
        {site && !gender && error("gender")}
      </div>
      {!site && (
      <div data-error-key={id("gender")} className="min-w-0">
        <label htmlFor={id("gender")} className={s.label}>Gender *</label>
        <Select value={value.gender} onValueChange={gender => onChange({ gender })}>
          <SelectTrigger id={id("gender")} className={s.control} aria-invalid={Boolean(errors.gender) || undefined} aria-describedby={describedBy("gender")}>
            <SelectValue placeholder="Select gender" />
          </SelectTrigger>
          <SelectContent position="popper" side="bottom" align="start" sideOffset={4}>
            <SelectItem value="male">Male</SelectItem>
            <SelectItem value="female">Female</SelectItem>
          </SelectContent>
        </Select>
        {error("gender")}
      </div>
      )}
      <div data-error-key={id("firstName")} className={s.full || undefined}>
        <label htmlFor={id("firstName")} className={s.label}>{label("First Name *", "First name")}</label>
        <Input id={id("firstName")} placeholder={site ? asOn : "Given Name"} className={s.control} value={value.firstName} autoComplete="off" maxLength={30}
          aria-invalid={Boolean(errors.firstName) || undefined} aria-describedby={[nameIsLong(value) ? nameHelperId : null, errors.firstName ? `${id("firstName")}-error` : null].filter(Boolean).join(" ") || undefined}
          onChange={event => onChange({ firstName: event.target.value })} />
        {error("firstName")}
      </div>
      <div data-error-key={id("lastName")} className={s.full || undefined}>
        <label htmlFor={id("lastName")} className={s.label}>{label("Last Name *", "Surname")}</label>
        <Input id={id("lastName")} placeholder={site ? asOn : "Surnames"} className={s.control} value={value.lastName} autoComplete="off" maxLength={30}
          aria-invalid={Boolean(errors.lastName) || undefined} aria-describedby={[nameIsLong(value) ? nameHelperId : null, errors.lastName ? `${id("lastName")}-error` : null].filter(Boolean).join(" ") || undefined}
          onChange={event => onChange({ lastName: event.target.value })} />
        {error("lastName")}
      </div>
      {/* #167: no "Name must match exactly…" helper under the names (the Review step asks for that check). */}
      {nameIsLong(value) && (
        <p id={nameHelperId} role="status" className={cn(s.span, "-mt-2 flex items-center gap-1.5", s.helper)}>
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" /> {LONG_NAME_WARNING}.
        </p>
      )}

      <div data-error-key={id("dob")} className={s.full || undefined}>
        <label htmlFor={id("dob")} className={s.label}>{label("Date of Birth *", "Date of birth")}</label>
        <div className={s.gap}>
          <DatePickerField id={id("dob")} value={value.dob} onChange={dob => onChange({ dob })} placeholder="Select date of birth"
            min={`${thisYear - 120}-01-01`} max={today} appearance={appearance} invalid={Boolean(errors.dob) || dobNote?.matches === false}
            defaultMonth={dobCalendarStart(value.passengerType)} typeable={appearance === "public"}
            describedBy={errors.dob ? describedBy("dob") : dobNote ? dobNoteId : undefined} />
        </div>
        {errors.dob ? error("dob") : dobNote && (
          <p id={dobNoteId} role={dobNote.matches ? undefined : "alert"} className={dobNote.matches ? cn("mt-1", s.helper) : s.error}>{dobNote.text}</p>
        )}
      </div>
      {!(site && requiredDoc) && (
      <div className={site ? s.span : s.full || undefined}>
        {appearance === "public" ? (
          /* Website: Passport / CNIC as two buttons (one tap), only when the airline accepts both (owner, 12 Dec 2026);
             a fare that needs one document shows only that one's fields. */
          <>
            <p id={id("docType")} className={s.label}>Document</p>
            <div role="radiogroup" aria-label={`Document for ${value.label}`}
              aria-describedby={requiredDoc === "cnic" ? `${id("docType")}-required` : undefined} className={cn("grid grid-cols-2 gap-2", s.gap)}>
              {([["passport", "Passport"], ["cnic", "CNIC / B-form"]] as const).map(([option, text]) => {
                const on = (value.docType ?? "passport") === option;
                const disabled = requiredDoc !== undefined && requiredDoc !== option;
                return (
                  <button key={option} type="button" role="radio" aria-checked={on} disabled={disabled}
                    onClick={() => { if (!on) onChange({ docType: option, docNumber: "", expiryDate: undefined }); }}
                    className={cn("h-11 rounded-xl border px-3 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                      on ? "border-2 border-primary bg-primary/5 font-bold text-primary" : "border-input bg-background text-foreground hover:border-primary/50 active:bg-primary/5")}>
                    {text}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
          <label htmlFor={id("docType")} className={s.label}>Document *</label>
          <Select value={value.docType ?? "passport"}
            onValueChange={docType => onChange({ docType: docType as PassengerDetails["docType"], docNumber: "", expiryDate: undefined })}>
            <SelectTrigger id={id("docType")} className={s.control} aria-label={`Document for ${value.label}`}
              aria-describedby={requiredDoc === "cnic" ? `${id("docType")}-required` : undefined}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" side="bottom" align="start" sideOffset={4}>
              <SelectItem value="passport" disabled={requiredDoc === "cnic"}>Passport</SelectItem>
              <SelectItem value="cnic" disabled={requiredDoc === "passport"}>CNIC / B-form (Pakistan)</SelectItem>
            </SelectContent>
          </Select>
          </>
        )}

        {/* #167: no "This airline needs the traveler's passport…" helper (Passport is the default); the CNIC one stays, as only CNIC can then be chosen. */}
        {requiredDoc === "cnic" && <p id={`${id("docType")}-required`} className={cn("mt-1", s.helper)}>{REQUIRED_DOC_TEXT.cnic}</p>}
        {error("docType")}
      </div>
      )}
      <div data-error-key={id("docNumber")} className={s.full || undefined}>
        <label htmlFor={id("docNumber")} className={s.label}>{passport ? label("Passport Number *", "Passport number") : label("CNIC / B-form Number *", "CNIC / B-form number")}</label>
        <Input id={id("docNumber")} placeholder={passport ? "e.g. AB1234567" : site ? "35201-1234567-1" : "e.g. 3520112345671"} className={s.control}
          value={site && !passport ? cnicText(value.docNumber) : value.docNumber} inputMode={site && !passport ? "numeric" : undefined}
          autoComplete="off" maxLength={passport ? 12 : site ? 15 : 13} aria-invalid={Boolean(errors.docNumber) || undefined} aria-describedby={describedBy("docNumber", !passport)}
          onChange={event => onChange({ docNumber: passport ? cleanPassportNumber(event.target.value) : event.target.value.replace(/[^\d]/g, "") })}
          onBlur={() => { if (passport && value.docNumber !== cleanPassportNumber(value.docNumber)) onChange({ docNumber: cleanPassportNumber(value.docNumber) }); }} />
        {/* #167: no "Use the passport number without spaces." (spaces are removed as it's typed). */}
        {!passport && (
          <p id={`${id("docNumber")}-helper`} className={cn("mt-1", s.helper)}>
            {site ? <>Dashes are added for you.{requiredDoc === "cnic" && ` ${airlineName ? `${airlineName} needs this for this flight.` : REQUIRED_DOC_TEXT.cnic}`}</> : "Use 13 digits without dashes."}
          </p>
        )}
        {error("docNumber")}
      </div>
      <div className={site ? s.full : "min-w-0"}>
        <label htmlFor={id("nationality")} className={s.label}>{label("Nationality *", "Nationality")}</label>
        <div className={s.gap}>
          {country("nationality", value.nationality, nationality => onChange({ nationality }))}
        </div>
        {error("nationality")}
      </div>
      {passport && (
        <>
          <div className="min-w-0">
            <label htmlFor={id("issuanceCountry")} className={s.label}>{label("Country of Issuance *", "Country of issuance")}</label>
            <div className={s.gap}>
              {country("issuanceCountry", value.issuanceCountry, issuanceCountry => onChange({ issuanceCountry }))}
            </div>
            {error("issuanceCountry")}
          </div>
          {/* #167: Date of Expiry sits to the right of Country of Issuance. */}
          <div data-error-key={id("expiryDate")} className={s.full || undefined}>
            <label htmlFor={id("expiryDate")} className={s.label}>{label("Date of Expiry *", "Date of expiry")}</label>
            <div className={s.gap}>
              <DatePickerField id={id("expiryDate")} value={value.expiryDate} onChange={expiryDate => onChange({ expiryDate })} placeholder="Select expiry date"
                min={expiryMin} max={`${thisYear + 25}-12-31`} appearance={appearance} invalid={Boolean(errors.expiryDate)} describedBy={describedBy("expiryDate")} />
            </div>
            {error("expiryDate")}
          </div>
          {needsIssueDate && (
            <div data-error-key={id("issueDate")} className={s.full || undefined}>
              <label htmlFor={id("issueDate")} className={s.label}>{label("Date of Issue *", "Date of issue")}</label>
              <div className={s.gap}>
                <DatePickerField id={id("issueDate")} value={value.issueDate} onChange={issueDate => onChange({ issueDate })} placeholder="Select issue date"
                  min={`${thisYear - 25}-01-01`} max={today} appearance={appearance} invalid={Boolean(errors.issueDate)} describedBy={describedBy("issueDate")} />
              </div>
              {error("issueDate")}
            </div>
          )}
        </>
      )}
    </div>
  );
}

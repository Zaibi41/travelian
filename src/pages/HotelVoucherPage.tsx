import { useEffect, useRef, useState } from "react";
import { hasTypedDateError } from "@/components/ui/date-text-input";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download } from "lucide-react";
import { toast } from "sonner";
import { VoucherSheet, SHEET_WIDTH, type VoucherBrand, type VoucherDraft } from "@/components/admin/agent-tools/VoucherSheet";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldLabel, FieldShell, Input, Textarea } from "@/components/ui/field";
import { useRole } from "@/contexts/RoleContext";
import { isAgencyRole } from "@/lib/admin-navigation";
import { useAgencyLogo } from "@/lib/agency-logo";
import { gatewayGet } from "@/lib/gateway/client";
import { downloadSheet } from "@/lib/sheet-pdf";
import { SITE_DISPLAY, SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from "@/lib/site-config";

const EMPTY: VoucherDraft = {
  hotel: "", address: "", hotelPhone: "", confirmation: "", guests: "", checkIn: "", checkOut: "", rooms: "1", roomType: "", board: "", notes: "",
};
type Errors = Partial<Record<"hotel" | "guests" | "checkIn" | "checkOut", string>>;

/** The agency's own name, contacts and logo; Travelian's own for Travelian staff. */
function useBrand(): { brand: VoucherBrand | null; failed: boolean } {
  const { currentRole } = useRole();
  const agencyUser = isAgencyRole(currentRole);
  const agency = useQuery({ queryKey: ["agency-me"], queryFn: () => gatewayGet("/v1/agencies/me"), enabled: agencyUser, staleTime: 60_000 });
  const logoQuery = useAgencyLogo(agencyUser);
  const logo = agencyUser ? logoQuery.data : null;
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!logo) { setLogoUrl(null); return; }
    // A data URL, so the picture is part of the sheet when it is drawn into the PDF.
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(String(reader.result));
    reader.readAsDataURL(logo);
  }, [logo]);
  if (!agencyUser) return { brand: { name: "Travelian", contacts: [SUPPORT_PHONE_DISPLAY, SUPPORT_EMAIL, SITE_DISPLAY], logo: "/travelian-logo-navbar.png" }, failed: false };
  if (!agency.data) return { brand: null, failed: agency.isError };
  const contacts = [agency.data.contact_phone, agency.data.contact_email, agency.data.website].filter((value): value is string => !!value);
  return { brand: { name: agency.data.agency_name, contacts, logo: logoUrl }, failed: false };
}

/** The A4 sheet, scaled to the width it has. */
function Preview({ draft, brand, sheet }: { draft: VoucherDraft; brand: VoucherBrand; sheet: React.RefObject<HTMLDivElement> }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const fit = () => {
      if (!box.current || !sheet.current) return;
      const next = Math.min(1, box.current.clientWidth / SHEET_WIDTH) || 1;
      setScale(next);
      setHeight(sheet.current.offsetHeight * next || undefined);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    if (box.current) observer.observe(box.current);
    if (sheet.current) observer.observe(sheet.current);
    return () => observer.disconnect();
  }, [sheet]);
  return (
    <div ref={box} className="min-w-0 overflow-hidden rounded-lg border border-border shadow-card" style={{ height }}>
      <div style={{ width: SHEET_WIDTH, transform: `scale(${scale})`, transformOrigin: "top left" }}>
        <VoucherSheet ref={sheet} draft={draft} brand={brand} />
      </div>
    </div>
  );
}

/** Quotations > Hotel voucher (travelian#474): a voucher typed by hand, previewed as it is typed and downloaded as a PDF.
 *  Nothing is stored or sent, and it carries no price. */
export default function HotelVoucherPage() {
  const { brand, failed } = useBrand();
  const [draft, setDraft] = useState<VoucherDraft>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [making, setMaking] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const change = (patch: Partial<VoucherDraft>) => { setDraft(current => ({ ...current, ...patch })); setErrors({}); };

  const download = async () => {
    if (hasTypedDateError()) return;
    const next: Errors = {
      hotel: draft.hotel.trim() ? undefined : "Enter the hotel's name.",
      guests: draft.guests.trim() ? undefined : "Enter at least one guest name.",
      checkIn: draft.checkIn ? undefined : "Choose the check-in date.",
      checkOut: !draft.checkOut ? "Choose the check-out date." : draft.checkIn && draft.checkOut <= draft.checkIn ? "Check-out must be after check-in." : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) { toast.error("Complete the marked fields first."); return; }
    if (!sheet.current) return;
    setMaking(true);
    try {
      await downloadSheet(sheet.current, "hotel-voucher.pdf");
    } catch {
      toast.error("The PDF couldn't be made. Try again.");
    } finally {
      setMaking(false);
    }
  };

  const text = (id: keyof VoucherDraft, label: string, max: number, error?: string) => (
    <FieldShell id={`voucher-${id}`} label={label} error={error}>
      <Input id={`voucher-${id}`} className="h-11" value={draft[id]} maxLength={max} aria-invalid={error ? true : undefined}
        onChange={event => change({ [id]: event.target.value })} />
    </FieldShell>
  );
  const date = (id: "checkIn" | "checkOut", label: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel htmlFor={`voucher-${id}`}>{label}</FieldLabel>
      <DatePickerField id={`voucher-${id}`} appearance="admin" keepOnScreen className="h-11" value={draft[id]} invalid={!!errors[id]}
        min={id === "checkOut" ? draft.checkIn || undefined : undefined} onChange={iso => change({ [id]: iso ?? "" })} />
      {errors[id] && <p role="alert" className="text-label text-destructive">{errors[id]}</p>}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link to="/admin/bookings" className="inline-flex min-h-11 items-center gap-1 text-label font-medium text-teal hover:underline">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Bookings
          </Link>
          <h1 className="font-display text-page-title font-bold text-foreground">Hotel voucher</h1>
        </div>
        <Button size="control" variant="primary" className="min-h-11" disabled={making || !brand} onClick={() => void download()}>
          <Download aria-hidden="true" className="h-4 w-4" /> {making ? "Making PDF…" : "Download PDF"}
        </Button>
      </div>
      {failed && <Notice tone="critical" title="Your agency's details couldn't be loaded">Reload the page to try again.</Notice>}
      <div className="grid min-w-0 items-start gap-card-gap xl:grid-cols-2">
        <Panel as="section" aria-labelledby="voucher-details" className="flex flex-col gap-3">
          <PanelHeader id="voucher-details" title="Details" />
          {text("hotel", "Hotel name", 120, errors.hotel)}
          {text("address", "Hotel address", 200)}
          <div className="grid gap-3 sm:grid-cols-2">
            {text("hotelPhone", "Hotel phone", 30)}
            {text("confirmation", "Confirmation number", 40)}
            {date("checkIn", "Check-in")}
            {date("checkOut", "Check-out")}
            {text("rooms", "Rooms", 3)}
            {text("roomType", "Room type", 80)}
            {text("board", "Meals", 60)}
          </div>
          <FieldShell id="voucher-guests" label="Guest names, one per line" error={errors.guests}>
            <Textarea id="voucher-guests" rows={3} value={draft.guests} maxLength={600} aria-invalid={errors.guests ? true : undefined}
              onChange={event => change({ guests: event.target.value })} />
          </FieldShell>
          <FieldShell id="voucher-notes" label="Notes">
            <Textarea id="voucher-notes" rows={3} value={draft.notes} maxLength={600} onChange={event => change({ notes: event.target.value })} />
          </FieldShell>
        </Panel>
        <section aria-label="Voucher preview" className="min-w-0 xl:sticky xl:top-4">
          {brand && <Preview draft={draft} brand={brand} sheet={sheet} />}
        </section>
      </div>
    </div>
  );
}

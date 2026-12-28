import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { downloadPnrInvoice, nextInvoiceNumber } from "@/lib/pnr-converter";
import { HotelStayFields } from "../quotations/ManualFields";
import { blankStay, hotelStay, type HotelStayDraft } from "../quotations/manualQuoteForm";

const NUMBER = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,39}$/;
const MAX_LINES = 20;
/** A typed amount in paisa; 0 is allowed here (nothing left to pay). null when it isn't an amount. */
const amount = (input: string) => (/^\s*0+(\.0{1,2})?\s*$/.test(input) ? 0 : rupeesToPaisa(input));

/** An invoice PDF from a converted PNR, with the amounts the agent types. It stays filled in while the result is shown. */
export function PnrInvoiceDialog({ open, onOpenChange, text, billTo }: {
  open: boolean; onOpenChange: (open: boolean) => void; text: string; billTo: string;
}) {
  const [number, setNumber] = useState("");
  const [name, setName] = useState(billTo);
  const [details, setDetails] = useState("");
  const [lines, setLines] = useState([{ id: 0, description: "", quantity: "1", amount: "" }]);
  const [hotels, setHotels] = useState<(HotelStayDraft & { id: number })[]>([]);
  const [discount, setDiscount] = useState("");
  const [tax, setTax] = useState("");
  const [due, setDue] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changeLine = (id: number, patch: { description?: string; quantity?: string; amount?: string }) =>
    setLines(current => current.map(line => (line.id === id ? { ...line, ...patch } : line)));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (number.trim() && !NUMBER.test(number.trim())) next.number = "Use letters, numbers and - / . _ only, without spaces.";
    if (!name.trim()) next.name = "Enter who the invoice is billed to.";
    for (const line of lines) {
      if (!line.description.trim()) next[`description-${line.id}`] = "Enter what this amount is for.";
      if (!/^\s*[1-9]\d{0,2}\s*$/.test(line.quantity)) next[`quantity-${line.id}`] = "Enter 1 to 999.";
      if (amount(line.amount) === null) next[`amount-${line.id}`] = "Enter an amount, for example 25000.";
    }
    const stays = hotels.map(({ id, ...row }) => hotelStay(row, `invoice-hotel-${id}`, next));
    if (discount.trim() && amount(discount) === null) next.discount = "Enter an amount, for example 500.";
    if (tax.trim() && amount(tax) === null) next.tax = "Enter an amount, for example 500.";
    if (due.trim() && amount(due) === null) next.due = "Enter an amount, for example 25000.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    setError(null);
    try {
      const invoiceNumber = number.trim() || await nextInvoiceNumber();
      setNumber(invoiceNumber);
      await downloadPnrInvoice({
        text, invoice_number: invoiceNumber, bill_to_name: name.trim(), bill_to_details: details.trim() || null,
        lines: lines.map(line => ({ description: line.description.trim(), quantity: Number(line.quantity), amount_minor: amount(line.amount)! })),
        hotels: stays,
        discount_minor: discount.trim() ? amount(discount)! : 0, tax_minor: tax.trim() ? amount(tax)! : 0, amount_due_minor: due.trim() ? amount(due) : null,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The invoice couldn't be made. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const field = (id: string, key = id) => ({ id, "aria-invalid": errors[key] ? true : undefined });

  return (
    <Dialog open={open} onOpenChange={value => { if (value || !saving) onOpenChange(value); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invoice</DialogTitle>
          <DialogDescription>A PDF with the passengers and flights. Nothing is recorded in accounts, wallets or bookings.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <FieldShell id="invoice-number" label="Invoice number" error={errors.number} hint="Leave blank for the next number.">
            <Input {...field("invoice-number", "number")} value={number} maxLength={40} autoComplete="off" onChange={event => setNumber(event.target.value)} />
          </FieldShell>
          <FieldShell id="invoice-name" label="Bill to" error={errors.name}>
            <Input {...field("invoice-name", "name")} value={name} maxLength={120} autoComplete="off" onChange={event => setName(event.target.value)} />
          </FieldShell>
          <FieldShell id="invoice-details" label="Bill to details (optional)" hint="Phone, email or address.">
            <Textarea id="invoice-details" value={details} maxLength={200} rows={2} onChange={event => setDetails(event.target.value)} />
          </FieldShell>
          <ul aria-label="Items" className="flex flex-col gap-3">
            {lines.map((line, index) => (
              <li key={line.id} className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_8rem_auto]">
                <FieldShell id={`invoice-description-${line.id}`} label={`Item ${index + 1}`} error={errors[`description-${line.id}`]}
                  className="col-span-3 sm:col-span-1">
                  <Input {...field(`invoice-description-${line.id}`, `description-${line.id}`)} value={line.description} maxLength={160}
                    onChange={event => changeLine(line.id, { description: event.target.value })} />
                </FieldShell>
                <FieldShell id={`invoice-quantity-${line.id}`} label="Qty" error={errors[`quantity-${line.id}`]}>
                  <Input {...field(`invoice-quantity-${line.id}`, `quantity-${line.id}`)} value={line.quantity} inputMode="numeric" maxLength={3}
                    onChange={event => changeLine(line.id, { quantity: event.target.value })} />
                </FieldShell>
                <FieldShell id={`invoice-amount-${line.id}`} label="Rate (Rs)" error={errors[`amount-${line.id}`]}>
                  <Input {...field(`invoice-amount-${line.id}`, `amount-${line.id}`)} value={line.amount} inputMode="decimal" maxLength={20}
                    onChange={event => changeLine(line.id, { amount: event.target.value })} />
                </FieldShell>
                <Button type="button" size="control" variant="outline" className="mt-5 h-11 w-11 p-0" disabled={lines.length === 1}
                  aria-label={`Remove item ${index + 1}`} title="Remove item" onClick={() => setLines(current => current.filter(other => other.id !== line.id))}>
                  <Trash2 aria-hidden="true" className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" size="control" variant="outline" className="self-start" disabled={lines.length >= MAX_LINES}
            onClick={() => setLines(current => [...current, { id: current[current.length - 1].id + 1, description: "", quantity: "1", amount: "" }])}>
            <Plus aria-hidden="true" /> Add item
          </Button>
          {hotels.map((hotel, index) => (
            <div key={hotel.id} role="group" aria-label={`Hotel ${index + 1}`} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-body font-semibold">Hotel {index + 1}</p>
                <Button type="button" size="control" variant="outline" className="h-11 w-11 p-0" aria-label={`Remove hotel ${index + 1}`} title="Remove hotel"
                  onClick={() => setHotels(current => current.filter(other => other.id !== hotel.id))}><Trash2 aria-hidden="true" className="h-4 w-4" /></Button>
              </div>
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <HotelStayFields prefix={`invoice-hotel-${hotel.id}`} value={hotel} errors={errors}
                  onChange={patch => setHotels(current => current.map(other => (other.id === hotel.id ? { ...other, ...patch } : other)))} />
              </div>
            </div>
          ))}
          <Button type="button" size="control" variant="outline" className="self-start" disabled={hotels.length >= 10}
            onClick={() => setHotels(current => [...current, { id: (current[current.length - 1]?.id ?? 0) + 1, ...blankStay() }])}>
            <Plus aria-hidden="true" /> Add hotel
          </Button>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell id="invoice-discount" label="Discount (Rs, optional)" error={errors.discount}>
              <Input {...field("invoice-discount", "discount")} value={discount} inputMode="decimal" maxLength={20} onChange={event => setDiscount(event.target.value)} />
            </FieldShell>
            <FieldShell id="invoice-tax" label="Tax (Rs, optional)" error={errors.tax}>
              <Input {...field("invoice-tax", "tax")} value={tax} inputMode="decimal" maxLength={20} onChange={event => setTax(event.target.value)} />
            </FieldShell>
            <FieldShell id="invoice-due" label="Amount due (Rs, optional)" error={errors.due} hint="Blank: items less discount, plus tax.">
              <Input {...field("invoice-due", "due")} value={due} inputMode="decimal" maxLength={20} onChange={event => setDue(event.target.value)} />
            </FieldShell>
          </div>
          {error && <Notice tone="critical" title="Invoice not made" role="alert">{error}</Notice>}
          <DialogFooter className="gap-2">
            <Button type="button" size="control" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Close</Button>
            <Button type="submit" size="control" variant="primary" disabled={saving}>{saving ? "Making PDF…" : "Download PDF"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

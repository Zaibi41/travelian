import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input } from "@/components/ui/field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import {
  COPY_NOTE, copyQuotationImage, copyQuotationMessage, createQuotation, downloadQuotationImage, downloadQuotationPdf, markupToMinor, MESSAGE_COPIED, MESSAGE_COPY_FAILED, prepareImageShare, quotationImages, QUOTATIONS_PATH, quotationError, SHARE_NOTE, shareImageOnWhatsApp,
  type PreparedShare, type Quotation, type QuotationCreate,
} from "@/lib/quotations";

/** Create quote: the selected fare(s) of a flight search, priced by the gateway for this role, plus the sender's markup.
 *  After it is saved, the quotation can be shared on WhatsApp or downloaded as an image (or a PDF) from here.
 *  Group fares use it; flight fares use ShareQuoteDialog. */
export type QuoteSource =
  | { searchId: string; fareIds: string[]; groupTicketId?: undefined; party?: undefined }
  | { groupTicketId: string; party: { adults: number; children: number; infants: number }; searchId?: undefined; fareIds?: undefined };

export function QuoteDialog({ searchId, fareIds, groupTicketId, party, label, onClose }: QuoteSource & { label: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [customer, setCustomer] = useState("");
  const [markup, setMarkup] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [errors, setErrors] = useState<{ markup?: string; validUntil?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<Quotation | null>(null);
  const [action, setAction] = useState<"share" | "copy" | "message" | "image" | "pdf" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const prepared = useRef<PreparedShare | null>(null);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    const markupMinor = markupToMinor(markup);
    const until = validUntil ? new Date(validUntil) : null;
    const next = {
      markup: markupMinor === null ? "Enter the markup as an amount in Rs, 0 or more." : undefined,
      validUntil: until && !Number.isFinite(until.getTime()) ? "Choose a valid date and time." : undefined,
    };
    setErrors(next);
    if (next.markup || next.validUntil) return;
    setPending(true);
    setError(null);
    try {
      const quotation = await createQuotation({
        ...(groupTicketId ? { group_ticket_id: groupTicketId, ...party } : { search_id: searchId, fare_ids: fareIds }), markup_minor: markupMinor ?? 0,
        ...(customer.trim() ? { customer_name: customer.trim() } : {}), ...(until ? { valid_until: until.toISOString() } : {}),
      } as QuotationCreate);  // the gateway defaults the traveler counts, which only group fares use
      setCreated(quotation);
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
    } catch (cause) {
      setError(quotationError(cause, "The quotation couldn't be saved. Check your connection and try again."));
    } finally {
      setPending(false);
    }
  };

  const preparedShare = async () => prepared.current ??= await prepareImageShare(created!.id);

  const run = async (kind: "share" | "copy" | "message" | "image" | "pdf") => {
    if (!created) return;
    setAction(kind);
    setError(null);
    setNote(null);
    try {
      if (kind === "share") {
        const outcome = await shareImageOnWhatsApp(preparedShare);
        setNote(SHARE_NOTE[outcome] ?? null);
      } else if (kind === "copy") {
        setNote(COPY_NOTE[await copyQuotationImage(async () => prepared.current?.files ?? await quotationImages(created.id))]);
      } else if (kind === "message") {
        if (await copyQuotationMessage(async () => (await preparedShare()).text)) setNote(MESSAGE_COPIED);
        else setError(MESSAGE_COPY_FAILED);
      } else {
        await (kind === "image" ? downloadQuotationImage : downloadQuotationPdf)(created.id);
      }
    } catch (cause) {
      setError(quotationError(cause, "That didn't work. Try again."));
    } finally {
      setAction(null);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Quotation created</DialogTitle>
              <DialogDescription className="break-words">{label}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-body">
              {created.customer_name && <><dt className="text-muted-foreground">Customer</dt><dd className="min-w-0 break-words">{created.customer_name}</dd></>}
              <dt className="text-muted-foreground">Total</dt><dd className="font-semibold tabular-nums">{formatMoney(created.total)}</dd>
              <dt className="text-muted-foreground">Valid until</dt><dd className="tabular-nums">{formatDateTime(created.valid_until)}</dd>
            </dl>
            {error && <p role="alert" className="text-body text-destructive">{error}</p>}
            {note && <p role="status" className="text-body text-muted-foreground">{note}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="control" variant="primary" disabled={action !== null} onClick={() => void run("share")}>
                <Share2 className="h-4 w-4" aria-hidden="true" />{action === "share" ? "Opening…" : "Share on WhatsApp"}
              </Button>
              <Button type="button" size="control" variant="outline" disabled={action !== null} onClick={() => void run("copy")}>
                <Copy className="h-4 w-4" aria-hidden="true" />{action === "copy" ? "Copying…" : "Copy image"}
              </Button>
              <Button type="button" size="control" variant="outline" disabled={action !== null} onClick={() => void run("message")}>
                <Copy className="h-4 w-4" aria-hidden="true" />{action === "message" ? "Copying…" : "Copy message"}
              </Button>
              <Button type="button" size="control" variant="outline" disabled={action !== null} onClick={() => void run("image")}>
                <Download className="h-4 w-4" aria-hidden="true" />{action === "image" ? "Preparing…" : "Download image"}
              </Button>
              <Button type="button" size="control" variant="outline" disabled={action !== null} onClick={() => void run("pdf")}>
                <Download className="h-4 w-4" aria-hidden="true" />{action === "pdf" ? "Preparing…" : "Download PDF"}
              </Button>
            </div>
            <DialogFooter className="gap-2 sm:items-center sm:justify-between">
              <Link to={QUOTATIONS_PATH} className="text-body font-semibold text-primary hover:underline">Open Quotations</Link>
              <Button type="button" size="control" variant="outline" onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={event => void create(event)} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Create quote</DialogTitle>
              <DialogDescription className="break-words">{label}</DialogDescription>
            </DialogHeader>
            <FieldShell id="quote-customer" label="Customer name (optional)">
              <Input id="quote-customer" value={customer} maxLength={120} autoComplete="off" onChange={event => setCustomer(event.target.value)} />
            </FieldShell>
            <FieldShell id="quote-markup" label="Markup (Rs)" hint="Added to the fare for the whole quotation. Leave empty for none." error={errors.markup}>
              <Input id="quote-markup" inputMode="decimal" value={markup} placeholder="0" onChange={event => setMarkup(event.target.value)}
                aria-invalid={errors.markup ? true : undefined} aria-describedby={errors.markup ? "quote-markup-error" : "quote-markup-hint"} />
            </FieldShell>
            <FieldShell id="quote-valid-until" label="Valid until" hint="Leave empty for 24 hours. At most 30 days." error={errors.validUntil}>
              <DateTimeField id="quote-valid-until" timeLabel="Valid until time" value={validUntil} onChange={setValidUntil}
                invalid={!!errors.validUntil} describedBy={errors.validUntil ? "quote-valid-until-error" : "quote-valid-until-hint"} />
            </FieldShell>
            {error && <p role="alert" className="text-body text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
              <Button type="submit" size="control" variant="primary" disabled={pending}>{pending ? "Creating…" : "Create quote"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

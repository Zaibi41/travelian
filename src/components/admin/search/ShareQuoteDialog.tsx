import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, Maximize2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/admin-bookings/format";
import { saveFile } from "@/lib/admin-bookings/api";
import { DocumentFrame } from "@/components/DocumentFrame";
import { GatewayError } from "@/lib/gateway/client";
import { cn } from "@/lib/utils";
import {
  COPY_NOTE, copyQuotationImage, copyQuotationMessage, createQuotation, markupToMinor, MESSAGE_COPIED, MESSAGE_COPY_FAILED, prepareImageShare, previewQuotation, QUOTATIONS_PATH, quotationError, quotationImages, SHARE_NOTE, shareImageOnWhatsApp,
  type PreparedShare, type Quotation, type QuotationCreate, type QuotationPreview, type QuotationPreviewView,
} from "@/lib/quotations";

type Mode = "amount" | "percent";
const MODES: { value: Mode; label: string; name: string }[] = [
  { value: "amount", label: "Rs", name: "Margin in Rs" },
  { value: "percent", label: "%", name: "Margin in percent" },
];

/** The margin typed, as the gateway takes it; null when it isn't one. */
function marginBody(mode: Mode, text: string): { markup_minor: number } | { markup_percent: number } | null {
  if (mode === "amount") {
    const minor = markupToMinor(text);
    return minor === null ? null : { markup_minor: minor };
  }
  const percent = text.trim() === "" ? 0 : Number(text.trim());
  return Number.isFinite(percent) && percent >= 0 && percent <= 100 ? { markup_percent: percent } : null;
}

export function useSettled<T>(value: T, delay = 500): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** Share quote (issue 376): the margin, the quotation the customer will get, and Share on WhatsApp Copy image, Copy message or
 *  Download image. The gateway works out the price and draws the document; sharing, copying or downloading saves it as a quotation (Bookings > Quotations). Until the
 *  margin is typed, the gateway starts at the one last used. */
export function ShareQuoteDialog({ searchId, fareIds, label, onClose }: { searchId: string; fareIds: string[]; label: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState<{ mode: Mode; value: string } | null>(null);
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fullSize, setFullSize] = useState(false);
  const [busy, setBusy] = useState<"share" | "copy" | "message" | "image" | null>(null);
  // What was saved (and prepared) for the preview on screen, so a second press doesn't save it again.
  const saved = useRef<{ preview: QuotationPreviewView; quotation: Quotation; share?: PreparedShare } | null>(null);

  const margin = typed ? marginBody(typed.mode, typed.value) : {};
  const marginError = margin ? undefined : typed?.mode === "percent" ? "Enter a percentage from 0 to 100." : "Enter the margin as an amount in Rs, 0 or more.";
  const who = { ...(customer.trim() ? { customer_name: customer.trim() } : {}), ...(phone.trim() ? { customer_phone: phone.trim() } : {}) };
  const wanted = margin ? JSON.stringify({ ...margin, ...who }) : null;
  const [first] = useState(wanted);
  const later = useSettled(wanted);
  const settled = wanted === first ? first : later;

  const preview = useQuery({
    queryKey: ["quotation-preview", searchId, fareIds, settled],
    queryFn: ({ signal }) => previewQuotation({ search_id: searchId, fare_ids: fareIds, ...JSON.parse(settled!) } as QuotationPreview, signal),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = preview.data;
  const current = Boolean(data) && wanted !== null && wanted === settled && !preview.isFetching && !preview.isError && !preview.isPlaceholderData;

  const mode: Mode = typed?.mode ?? (data?.markup_percent != null ? "percent" : "amount");
  const value = typed ? typed.value
    : !data ? "" : data.markup_percent != null ? String(data.markup_percent) : data.markup.amount_minor ? String(data.markup.amount_minor / 100) : "";

  const save = async (shown: QuotationPreviewView) => {
    if (saved.current?.preview === shown) return saved.current;
    const quotation = await createQuotation({
      search_id: searchId, fare_ids: fareIds, valid_until: shown.valid_until, expected_total_minor: shown.total.amount_minor,
      ...(shown.markup_percent != null ? { markup_percent: shown.markup_percent } : { markup_minor: shown.markup.amount_minor }),
      ...who,
    } as QuotationCreate);  // the gateway defaults the traveler counts, which only group fares use
    void queryClient.invalidateQueries({ queryKey: ["quotations"] });
    saved.current = { preview: shown, quotation };
    return saved.current;
  };

  const preparedShare = async (shown: QuotationPreviewView) => {
    const entry = await save(shown);
    return entry.share ??= await prepareImageShare(entry.quotation.id);
  };

  const run = async (kind: "share" | "copy" | "message" | "image") => {
    if (!data) return;
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      if (kind === "share") {
        const outcome = await shareImageOnWhatsApp(() => preparedShare(data));
        setNote(SHARE_NOTE[outcome] ?? null);
      } else if (kind === "copy") {
        setNote(COPY_NOTE[await copyQuotationImage(async () => quotationImages((await save(data)).quotation.id))]);
      } else if (kind === "message") {
        if (await copyQuotationMessage(async () => (await preparedShare(data)).text)) setNote(MESSAGE_COPIED);
        else setError(MESSAGE_COPY_FAILED);
      } else {
        const files = await quotationImages((await save(data)).quotation.id);
        for (const file of files) saveFile(file, file.name);
        setNote("Image downloaded.");
      }
    } catch (cause) {
      if (cause instanceof GatewayError && cause.code === "price_changed") void preview.refetch();
      setError(quotationError(cause, "That didn't work. Try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md"
        // On a phone the keyboard would cover the dialog, so the Margin field isn't focused when it opens.
        onOpenAutoFocus={event => { if (window.innerWidth < 768) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>Share quote</DialogTitle>
          <DialogDescription className="break-words">{label}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={event => event.preventDefault()} className="flex min-w-0 flex-col gap-3">
          <FieldShell id="share-margin" label="Margin" error={marginError}>
            <div className="flex min-w-0 gap-2">
              <Input id="share-margin" inputMode="decimal" value={value} placeholder="0" className="min-w-0 flex-1"
                onChange={event => setTyped({ mode, value: event.target.value })}
                aria-invalid={marginError ? true : undefined} aria-describedby={marginError ? "share-margin-error" : undefined} />
              <div role="group" aria-label="Margin type" className="flex shrink-0 gap-1">
                {MODES.map(option => (
                  <Button key={option.value} type="button" size="control" variant="outline" aria-label={option.name} aria-pressed={mode === option.value}
                    className={cn("min-w-11", mode === option.value && "border-primary bg-primary/10 text-primary")}
                    onClick={() => mode !== option.value && setTyped({ mode: option.value, value: "" })}>
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
          </FieldShell>
          <FieldShell id="share-customer" label="Customer name (optional)">
            <Input id="share-customer" value={customer} maxLength={120} autoComplete="off" onChange={event => setCustomer(event.target.value)} />
          </FieldShell>
          <FieldShell id="share-phone" label="Contact number (optional)">
            <Input id="share-phone" type="tel" value={phone} maxLength={30} autoComplete="off" onChange={event => setPhone(event.target.value)} />
          </FieldShell>
        </form>
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-body" aria-live="polite">
          <span className="text-muted-foreground">Customer price</span>
          <span className="text-section font-semibold tabular-nums text-foreground">{current && data ? formatMoney(data.total) : "…"}</span>
        </p>
        {preview.isError ? (
          <div role="alert" className="flex flex-col items-start gap-2 text-body text-destructive">
            <p>{quotationError(preview.error, "The preview couldn't be made. Try again.")}</p>
            <Button type="button" size="control" variant="outline" onClick={() => void preview.refetch()}>Try again</Button>
          </div>
        ) : !data ? (
          <Skeleton className="h-64 shrink-0 rounded-md" aria-label="Making the preview" aria-busy="true" />
        ) : (
          <>
            <div role="region" aria-label="Preview" tabIndex={0}
              className="max-h-[26vh] sm:max-h-[36vh] shrink-0 overflow-y-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <DocumentFrame html={data.html} title="The quotation the customer will get" className={cn(!current && "opacity-50")} />
            </div>
            {/* Phones only: the preview is too small to read, so it can be opened larger. */}
            <Button type="button" size="control" variant="outline" className="md:hidden" onClick={() => setFullSize(true)}>
              <Maximize2 className="h-4 w-4" aria-hidden="true" />View full size
            </Button>
          </>
        )}
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        {note && <p role="status" className="text-body text-muted-foreground">{note}</p>}
        {/* Phones: Share on WhatsApp stays at the bottom of the dialog; the other actions sit two to a row. */}
        <div className="flex flex-wrap items-center gap-2 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-1 max-md:flex-col max-md:items-stretch max-md:bg-card max-md:px-1 max-md:pb-1 max-md:pt-2 max-md:border-t max-md:border-border">
          <Button type="button" size="control" variant="primary" disabled={!current || busy !== null} onClick={() => void run("share")}>
            <Share2 className="h-4 w-4" aria-hidden="true" />{busy === "share" ? "Opening…" : "Share on WhatsApp"}
          </Button>
          {/* Icons are left out on narrow phones so each label fits inside its half-width button. */}
          <div className="contents max-md:grid max-md:grid-cols-2 max-md:gap-2 max-[399px]:[&_svg]:hidden">
            <Button type="button" size="control" variant="outline" disabled={!current || busy !== null} onClick={() => void run("copy")}>
              <Copy className="h-4 w-4" aria-hidden="true" />{busy === "copy" ? "Copying…" : "Copy image"}
            </Button>
            <Button type="button" size="control" variant="outline" disabled={!current || busy !== null} onClick={() => void run("message")}>
              <Copy className="h-4 w-4" aria-hidden="true" />{busy === "message" ? "Copying…" : "Copy message"}
            </Button>
            <Button type="button" size="control" variant="outline" disabled={!current || busy !== null} onClick={() => void run("image")}>
              <Download className="h-4 w-4" aria-hidden="true" />{busy === "image" ? "Saving…" : "Download image"}
            </Button>
            <Link to={QUOTATIONS_PATH} className="inline-flex min-h-11 items-center text-body font-semibold text-primary hover:underline max-md:justify-center md:ml-auto">Open Quotations</Link>
          </div>
        </div>
      </DialogContent>
      {fullSize && data && (
        <Dialog open onOpenChange={open => { if (!open) setFullSize(false); }}>
          <DialogContent className="h-[90vh] max-h-[90vh] gap-2 sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Quotation</DialogTitle>
              <DialogDescription>Scroll sideways and down to read it all.</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
              <div className="w-[680px]"><DocumentFrame html={data.html} title="The quotation the customer will get, full size" /></div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}

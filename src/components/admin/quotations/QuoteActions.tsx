import { useRef, useState } from "react";
import { Copy, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  COPY_NOTE, copyQuotationImage, copyQuotationMessage, downloadQuotationImage, downloadQuotationPdf, MESSAGE_COPIED, MESSAGE_COPY_FAILED, prepareImageShare,
  quotationError, quotationImages, SHARE_NOTE, shareImageOnWhatsApp, type PreparedShare,
} from "@/lib/quotations";

type Kind = "share" | "copy" | "message" | "image" | "pdf";
const ACTIONS: { kind: Kind; label: string; busy: string; Icon: typeof Copy }[] = [
  { kind: "share", label: "Share on WhatsApp", busy: "Opening…", Icon: Share2 },
  { kind: "copy", label: "Copy image", busy: "Copying…", Icon: Copy },
  { kind: "message", label: "Copy message", busy: "Copying…", Icon: Copy },
  { kind: "image", label: "Download image", busy: "Preparing…", Icon: Download },
  { kind: "pdf", label: "Download PDF", busy: "Preparing…", Icon: Download },
];

/** Share, copy and download a saved quotation. */
export function QuoteActions({ id }: { id: string }) {
  const [busy, setBusy] = useState<Kind | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prepared = useRef<PreparedShare | null>(null);
  const share = async () => prepared.current ??= await prepareImageShare(id);

  const run = async (kind: Kind) => {
    setBusy(kind);
    setNote(null);
    setError(null);
    try {
      if (kind === "share") setNote(SHARE_NOTE[await shareImageOnWhatsApp(share)] ?? null);
      else if (kind === "copy") setNote(COPY_NOTE[await copyQuotationImage(async () => prepared.current?.files ?? await quotationImages(id))]);
      else if (kind === "message") {
        if (await copyQuotationMessage(async () => (await share()).text)) setNote(MESSAGE_COPIED);
        else setError(MESSAGE_COPY_FAILED);
      } else await (kind === "image" ? downloadQuotationImage : downloadQuotationPdf)(id);
    } catch (cause) {
      setError(quotationError(cause, "That didn't work. Try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {error && <p role="alert" className="text-body text-destructive">{error}</p>}
      {note && <p role="status" className="text-body text-muted-foreground">{note}</p>}
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(({ kind, label, busy: working, Icon }) => (
          <Button key={kind} type="button" size="control" variant={kind === "share" ? "primary" : "outline"} disabled={busy !== null} onClick={() => void run(kind)}>
            <Icon className="h-4 w-4" aria-hidden="true" />{busy === kind ? working : label}
          </Button>
        ))}
      </div>
    </div>
  );
}

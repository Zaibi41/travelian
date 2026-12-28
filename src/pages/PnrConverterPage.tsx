import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Bell, Download, FilePlus, FileText, Share2, Ticket } from "lucide-react";
import { toast } from "sonner";
import { PnrInvoiceDialog } from "@/components/admin/agent-tools/PnrInvoiceDialog";
import { TimeLimitDialog } from "@/components/admin/agent-tools/TimeLimitDialog";
import { ManualQuoteDialog } from "@/components/admin/quotations/ManualQuoteDialog";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Textarea } from "@/components/ui/field";
import { useRole } from "@/contexts/RoleContext";
import { canAccessAdminPath, isAgencyRole, isInternalRole } from "@/lib/admin-navigation";
import { todayIso } from "@/lib/admin-search/date-display";
import { BOARD_PATH } from "@/lib/customer-board";
import { formatDate, formatDateAndTime } from "@/lib/format-date";
import {
  convertPnr, downloadPnrItinerary, PASSENGER_LABEL, PNR_TEXT_LIMIT, quoteSearch, sampleText, ticketPrefill, timeLimitZoneNote, TRIP_LABEL,
  type PnrConversion, type PnrFlight,
} from "@/lib/pnr-converter";

const TICKET_SALES_PATH = "/admin/finance/ticket-sales";

const span = (minutes: number) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

/** Agent tools > PNR to itinerary (issue 475), for Travelian staff and agency users. */
export default function PnrConverterPage() {
  const { currentRole, modules } = useRole();
  const [text, setText] = useState("");
  const conversion = useMutation({ mutationFn: async (pasted: string) => ({ pasted, result: await convertPnr(pasted) }), gcTime: 0 });
  if (!isInternalRole(currentRole) && !isAgencyRole(currentRole)) return <Navigate to="/admin" replace />;
  const tooLong = text.length > PNR_TEXT_LIMIT;
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-section-gap animate-fade-in">
      <div className="min-w-0 space-y-1">
        <h1 className="font-display text-page-title font-bold text-foreground">PNR to itinerary</h1>
        <p className="max-w-[70ch] text-body text-muted-foreground">Paste the booking text and press Convert. Nothing is saved or sent.</p>
      </div>
      <Panel as="section" aria-label="Booking text">
        <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); conversion.mutate(text); }}>
          <FieldShell id="pnr-text" label="Booking text"
            error={tooLong ? `This is too long. Paste only the flight and passenger lines (up to ${PNR_TEXT_LIMIT.toLocaleString("en-GB")} characters).` : undefined}>
            <Textarea id="pnr-text" value={text} rows={10} spellCheck={false} autoComplete="off" className="font-mono"
              aria-invalid={tooLong || undefined} aria-describedby={tooLong ? "pnr-text-error" : undefined}
              onChange={event => setText(event.target.value)} />
          </FieldShell>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="control" variant="primary" disabled={!text.trim() || tooLong || conversion.isPending}>
              {conversion.isPending ? "Converting…" : "Convert"}
            </Button>
            <Button type="button" size="control" variant="outline" disabled={conversion.isPending}
              onClick={() => { setText(sampleText()); conversion.reset(); }}>Sample</Button>
          </div>
        </form>
      </Panel>
      {conversion.isPending && <LoadingCards count={2} label="Converting" itemClassName="h-32" />}
      {conversion.error && <Notice tone="critical" title="The text couldn't be converted">{conversion.error.message}</Notice>}
      {conversion.data && !conversion.isPending && (
        <Result key={conversion.submittedAt} pasted={conversion.data.pasted} result={conversion.data.result}
          canRemind={canAccessAdminPath(currentRole, BOARD_PATH, modules)}
          canQuote={canAccessAdminPath(currentRole, "/admin/bookings/new", modules)}
          canEnterSale={canAccessAdminPath(currentRole, TICKET_SALES_PATH, modules)}
          canMakeQuote={canAccessAdminPath(currentRole, "/admin/bookings/quotations", modules)} />
      )}
    </div>
  );
}

function Result({ pasted, result, canQuote, canEnterSale, canRemind, canMakeQuote }: {
  pasted: string; result: PnrConversion; canQuote: boolean; canEnterSale: boolean; canRemind: boolean; canMakeQuote: boolean;
}) {
  const [invoicing, setInvoicing] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const navigate = useNavigate();
  const file = useMutation({ mutationFn: (format: "pdf" | "png") => downloadPnrItinerary(pasted, format, result.pnr) });
  const warnings = result.warnings ?? [];
  const quote = quoteSearch(result, todayIso());
  return (
    <section aria-label="Itinerary" className="flex min-w-0 flex-col gap-card-gap">
      {warnings.length > 0 && (
        <Notice tone="action" title="Check these">
          <ul className="list-disc pl-4">{warnings.map(warning => <li key={warning} className="break-words">{warning}</li>)}</ul>
        </Notice>
      )}
      {result.ticketing_limit && <TimeLimit result={result} canRemind={canRemind} />}
      {result.flights.length === 0 ? <EmptyState title="No flights to show." /> : (
        <>
          <Panel className="flex flex-col gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-body">
              <h2 className="text-section font-semibold text-foreground">{result.trip_type ? TRIP_LABEL[result.trip_type] : "Itinerary"}</h2>
              <span className="min-w-0 break-words text-muted-foreground">{result.route}</span>
              {result.pnr && <span className="text-muted-foreground">PNR <strong className="text-foreground">{result.pnr}</strong></span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {canQuote && (
                <Button type="button" size="control" variant="outline" disabled={"reason" in quote}
                  onClick={() => "search" in quote && navigate(`/admin/bookings/new${quote.search}`)}>
                  <Share2 aria-hidden="true" /> Share quote
                </Button>
              )}
              {canMakeQuote && (
                <Button type="button" size="control" variant="outline" onClick={() => setQuoting(true)}>
                  <FilePlus aria-hidden="true" /> Make quote
                </Button>
              )}
              <Button type="button" size="control" variant="outline" disabled={file.isPending} onClick={() => file.mutate("pdf")}>
                <Download aria-hidden="true" /> {file.isPending && file.variables === "pdf" ? "Making PDF…" : "Itinerary PDF"}
              </Button>
              <Button type="button" size="control" variant="outline" disabled={file.isPending} onClick={() => file.mutate("png")}>
                <Download aria-hidden="true" /> {file.isPending && file.variables === "png" ? "Making PNG…" : "Itinerary PNG"}
              </Button>
              <Button type="button" size="control" variant="outline" onClick={() => setInvoicing(true)}>
                <FileText aria-hidden="true" /> Invoice
              </Button>
              {canEnterSale && (
                <Button asChild size="control" variant="outline">
                  <Link to={TICKET_SALES_PATH} state={{ prefill: ticketPrefill(result) }}><Ticket aria-hidden="true" /> Ticket Sale Entry</Link>
                </Button>
              )}
            </div>
            {canQuote && (
              <p className="text-helper text-muted-foreground">
                {"reason" in quote ? quote.reason : "Share quote opens the flight search for this trip: pick a fare, then press Share quote on it."}
              </p>
            )}
            {file.error && <p role="alert" className="text-body text-destructive">{file.error.message}</p>}
          </Panel>
          <ol aria-label="Flights" className="flex min-w-0 flex-col gap-2">
            {result.flights.map((flight, index) => <Flight key={index} flight={flight} />)}
          </ol>
        </>
      )}
      <Panel as="section" aria-labelledby="pnr-passengers" className="flex flex-col gap-2">
        <PanelHeader id="pnr-passengers" title="Passengers" />
        {result.passengers.length === 0 ? <p className="text-body text-muted-foreground">No passenger names found.</p> : (
          <ul className="flex flex-col divide-y divide-border">
            {result.passengers.map((person, index) => (
              <li key={index} className="flex min-w-0 items-center justify-between gap-3 py-2 text-body">
                <span className="min-w-0 break-words">{[person.title, person.name].filter(Boolean).join(" ")}</span>
                <span className="shrink-0 text-muted-foreground">{PASSENGER_LABEL[person.type]}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {result.flights.length > 0 && (
        <PnrInvoiceDialog open={invoicing} onOpenChange={setInvoicing} text={pasted} billTo={result.passengers[0]?.name ?? ""} />
      )}
      {quoting && <ManualQuoteDialog pnr={result} onClose={() => setQuoting(false)} />}
    </section>
  );
}

function TimeLimit({ result, canRemind }: { result: PnrConversion; canRemind: boolean }) {
  const limit = result.ticketing_limit!;
  const [setting, setSetting] = useState(false);
  const [saved, setSaved] = useState(false);
  const note = timeLimitZoneNote(limit);
  return (
    <Panel as="section" aria-labelledby="pnr-limit" className="flex flex-col gap-2">
      <PanelHeader id="pnr-limit" title="Ticketing time limit" />
      <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-status-action-text">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {formatDateAndTime(limit.time ? `${limit.date}T${limit.time}` : limit.date)}
        {limit.time ? " Pakistan time" : " (no time in the text)"}
      </p>
      <p className="text-helper text-muted-foreground">{note}</p>
      {canRemind && (saved ? (
        <p className="text-body text-foreground">Reminder set. <Link to={BOARD_PATH} className="inline-flex min-h-11 items-center font-medium text-teal hover:underline">Open the customer board</Link></p>
      ) : (
        <Button type="button" size="control" variant="outline" className="self-start" onClick={() => setSetting(true)}>
          <Bell aria-hidden="true" /> Set reminder
        </Button>
      ))}
      {setting && (
        <TimeLimitDialog zoneNote={note} onClose={() => setSetting(false)}
          initial={{ name: result.passengers[0]?.name ?? "", pnr: result.pnr ?? "", date: limit.date, time: limit.time ?? "" }}
          onSaved={() => { setSetting(false); setSaved(true); toast.success("Reminder set."); }} />
      )}
    </Panel>
  );
}

function Flight({ flight }: { flight: PnrFlight }) {
  const offset = flight.day_offset ?? 0;
  const warnings = flight.warnings ?? [];
  const end = (place: PnrFlight["origin"], local: string | null | undefined, right?: boolean) => (
    <div className={right ? "min-w-0 text-right" : "min-w-0"}>
      <p className="font-display text-section font-bold tabular-nums text-foreground">
        {local ? local.slice(11, 16) : "--:--"}
        {right && offset !== 0 && <span className="ml-1 text-label font-semibold text-status-action-text">{offset > 0 ? `+${offset}` : offset} day</span>}
      </p>
      <p className="break-words text-body font-semibold text-foreground">{place.code}{place.city ? ` · ${place.city}` : ""}</p>
      {place.airport && <p className="break-words text-label text-muted-foreground">{place.airport}</p>}
      {local && <p className="text-label text-muted-foreground">{formatDate(local)}</p>}
    </div>
  );
  return (
    <li className="flex min-w-0 flex-col gap-2">
      {flight.layover && (
        <p className="text-center text-body text-muted-foreground">
          Layover {span(flight.layover.minutes)} in {flight.layover.airport}
          {flight.layover.changes_airport ? `, change of airport to ${flight.origin.code}` : ""}
        </p>
      )}
      <Panel className="flex flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-body font-semibold text-foreground">
            {flight.airline_name ?? "Unknown airline"} · {flight.airline_code} {flight.flight_number}
          </p>
          {flight.duration_minutes != null && <span className="text-body tabular-nums text-muted-foreground">Duration {span(flight.duration_minutes)}</span>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {end(flight.origin, flight.departure_local)}
          {end(flight.destination, flight.arrival_local, true)}
        </div>
        {warnings.map(warning => (
          <p key={warning} role="alert" className="flex items-start gap-2 text-body text-status-action-text">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{warning}</span>
          </p>
        ))}
      </Panel>
    </li>
  );
}

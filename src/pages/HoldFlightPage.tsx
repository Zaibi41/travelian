import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { NotAvailableNotice } from "@/components/admin/bookings/NotAvailable";
import {
  saveNewDocuments,
  singleNamePassengers,
  AdminOnlyCost, BookingHoldColumns, BookingHoldForm, BookingHoldLayout, FarePanel, NO_ERRORS, customerCard, fieldErrorMap, money, passengerRequest,
  type BookingValues, type FormErrors,
} from "@/components/admin/search/BookingHoldForm";
import { FareCheckDialog } from "@/components/admin/search/FareCheckDialog";
import { TicketNamesDialog } from "@/components/admin/search/TicketNamesDialog";
import { previewTicketNames, type TicketNamePreview } from "@/lib/ticket-names/api";
import { FareConfirmedTimer, FlightFareDetails, fareProviders } from "@/components/admin/search/SelectedFareSummary";
import { useCountdown } from "@/components/admin/search/FlightsSearch";
import { GatewayError } from "@/lib/gateway/client";
import { quotationError, recordQuotationBooking } from "@/lib/quotations";
import { holdFlight, repriceFlights, requestFlight, writeFlightSearch } from "@/lib/admin-search/flights";
import { HOLD_RESULT_PATH, fareCheckFailure, type FareCheckState, type HoldDraft, type HoldMode, type HoldRequest } from "@/lib/admin-search/hold";

const FORM_ID = "flight-hold-form";
const RESULT_CODES = new Set(["booking_off", "not_confirmed_hold", "not_saved", "total_unverified"]);
const RECHECK_CODES = new Set(["price_changed", "price_not_accepted", "confirm_total", "quote_expired"]);

/** The Flights hold request from the shared form: the gateway's quote and confirmed total, the customer card, every traveler. */
export function flightHoldRequest(draft: HoldDraft, { customer, travelers }: BookingValues, ticketNamesConfirmed = false): HoldRequest {
  return {
    ...(ticketNamesConfirmed ? { ticket_names_confirmed: true } : {}),
    quote_id: draft.quote.quote_id,
    confirmed_total: draft.quote.new_total,
    accept_price_change: draft.acceptPriceChange,
    customer: customerCard(customer),
    passengers: travelers.map((traveler, index) => passengerRequest(traveler, index, customer, false)),
  } as HoldRequest;
}

// Hold flight / Book flight on the shared booking form. Opened by the fare check with the gateway's
// quote in the router state; without it (reload, direct link) the fare must be checked again.
export default function HoldFlightPage() {
  const location = useLocation();
  const [params] = useSearchParams();
  // The draft changes when the fare is checked again (new quote, accepted price change).
  const [draft, setDraft] = useState<HoldDraft | null>(() => (location.state as HoldDraft | null) ?? null);
  const asked = params.get("mode");
  const mode: HoldMode = asked === "book" || asked === "request" ? asked : "hold";
  const title = mode === "request" ? "Request to book" : mode === "book" ? "Book flight" : "Hold flight";
  const results = useMemo(() => (draft ? `/admin/bookings/new?${writeFlightSearch(new URLSearchParams("tab=flights"), draft.request).toString()}` : "/admin/bookings/new?tab=flights"), [draft]);
  return (
    <BookingHoldLayout backTo={results} title={title} subtitle="Enter the customer and traveler details, then hold the seats.">
      {draft?.quote ? <FlightHold draft={draft} mode={mode} results={results} onDraft={setDraft} /> : (
        <NotAvailableNotice title="This fare check has ended">
          Choose the fare again from the search results: the fare is checked with the supplier before booking.{" "}
          <Link to="/admin/bookings/new?tab=flights" className="font-medium text-teal hover:underline">Back to search</Link>
        </NotAvailableNotice>
      )}
    </BookingHoldLayout>
  );
}

function FlightHold({ draft, mode, results, onDraft }: { draft: HoldDraft; mode: HoldDraft["mode"]; results: string; onDraft: (next: HoldDraft) => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [pending, setPending] = useState(false);
  const [check, setCheck] = useState<FareCheckState | null>(null);
  /** Issue 333: the ticket names of one-name passengers, shown for staff to confirm before the hold is sent. */
  const [names, setNames] = useState<{ values: BookingValues; preview: TicketNamePreview } | null>(null);
  const countdown = useCountdown(draft.quote.expires_at);
  const rechecked = useRef<string | null>(null);
  const { quote } = draft;

  /** Fare check again (timer ran out, or the hold found the price or quote changed). */
  const recheck = async (alwaysAsk: boolean) => {
    rechecked.current = draft.quote.quote_id;
    try {
      const next = await repriceFlights(draft.searchId, draft.picks.map(pick => pick.fare.id));
      const moved = next.new_total.amount_minor !== draft.quote.new_total.amount_minor || next.new_total.currency !== draft.quote.new_total.currency;
      if (moved || (alwaysAsk && next.price_changed)) setCheck({ kind: "changed", quote: next });
      else onDraft({ ...draft, quote: next, confirmedAt: new Date().toISOString() });
    } catch (error) {
      setCheck(fareCheckFailure(error));
    }
  };

  useEffect(() => {
    if (countdown && countdown.seconds === 0 && rechecked.current !== draft.quote.quote_id) void recheck(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-check once per quote when its timer ends
  }, [countdown?.seconds, draft.quote.quote_id]);

  const submit = async (values: BookingValues, ticketNamesConfirmed = false) => {
    setPending(true);
    setErrors(NO_ERRORS);
    try {
      const singles = singleNamePassengers(values);
      if (singles.length && !ticketNamesConfirmed) {
        const preview = await previewTicketNames({ quote_id: draft.quote.quote_id, passengers: singles });
        setNames({ values, preview });
        return;
      }
      setNames(null);
      if (mode === "request" || draft.quote.booking_mode === "request") {
        const sent = await requestFlight(flightHoldRequest(draft, values, ticketNamesConfirmed));
        await saveNewDocuments(values);
        navigate(HOLD_RESULT_PATH, { state: { kind: "requested", request: sent } });
        return;
      }
      const hold = await holdFlight(flightHoldRequest(draft, values, ticketNamesConfirmed));
      await saveNewDocuments(values);
      // A fare that came from a quotation: the booking now exists, so it is recorded on the quotation (which becomes Accepted).
      // The hold stands either way; if the gateway refuses the link its reason is shown.
      if (draft.quotationId) {
        try {
          await recordQuotationBooking(draft.quotationId, hold.booking_id);
          toast.success("Quotation accepted.");
        } catch (linkError) {
          toast.error(`The booking was made, but it could not be recorded on the quotation. ${quotationError(linkError, "Open Quotations and try again.")}`);
        }
        void queryClient.invalidateQueries({ queryKey: ["quotations"] });
      }
      navigate(HOLD_RESULT_PATH, { state: { kind: "held", hold, mode } });
    } catch (error) {
      if (error instanceof GatewayError && error.code && RESULT_CODES.has(error.code)) {
        navigate(HOLD_RESULT_PATH, { state: { kind: "problem", code: error.code, message: error.message, extra: error.extra, mode, draft } });
        return;
      }
      if (error instanceof GatewayError && error.code && RECHECK_CODES.has(error.code)) {
        setErrors({ fields: {}, message: error.message });
        await recheck(true);
        return;
      }
      setErrors({
        fields: error instanceof GatewayError ? fieldErrorMap(error.fieldErrors) : {},
        message: error instanceof Error ? error.message : "The hold couldn't be placed. Try again.",
      });
    } finally {
      setPending(false);
    }
  };

  const counts = { adults: draft.request.adults, children: draft.request.children, infants: draft.request.infants };
  return (
    <>
      <BookingHoldColumns
        form={<BookingHoldForm onePassenger formId={FORM_ID} counts={counts} canSubmit={!pending && check === null} onSubmit={values => void submit(values)} errors={errors}
          travelDate={(draft.request.trip === "roundtrip" && draft.request.returnDate)
            || (draft.request.trip === "multicity" && draft.request.legs?.[draft.request.legs.length - 1]?.date) || draft.request.date || undefined}
          documents={quote.documents} />}
        panel={
          <FarePanel
            title="Selected fare" total={money(quote.selling_total) ?? undefined} formId={FORM_ID} canHold={check === null} pending={pending}
            submitLabel={mode === "request" || draft.quote.booking_mode === "request" ? "Send request to book" : undefined}
            footnote={mode === "request" || draft.quote.booking_mode === "request"
              ? "This airline is booked by Travelian's team. Nothing is held at the airline: the team confirms the fare and payment with the customer, then books it."
              : mode === "book"
              ? "Holding reserves the seats until the time limit. Payment and issuing happen on the booking's Payments tab."
              : "Holding reserves the seats until the time limit. No payment is taken."}
            pricing={<FareConfirmedTimer draft={draft} />}
            adminOnly={<AdminOnlyCost provider={fareProviders(draft).join(", ") || null} supplierCost={money(quote.supplier_total)} margin={money(quote.margin)} />}
          >
            <FlightFareDetails draft={draft} />
          </FarePanel>
        }
      />
      <TicketNamesDialog preview={names?.preview ?? null} busy={pending} onCancel={() => setNames(null)}
        onConfirm={() => { if (names) void submit(names.values, true); }} />
      <FareCheckDialog
        state={check}
        onCancel={() => setCheck(null)}
        onBack={() => navigate(results)}
        onContinue={() => {
          if (check?.kind !== "changed") return;
          onDraft({ ...draft, quote: check.quote, acceptPriceChange: true, confirmedAt: new Date().toISOString() });
          setCheck(null);
          setErrors(NO_ERRORS);
        }}
        onTryAgain={() => { setCheck(null); void recheck(false); }}
        onSearchAgain={() => navigate(results)}
        onEditSearch={() => navigate(results)}
      />
    </>
  );
}

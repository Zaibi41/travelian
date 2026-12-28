import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Notice } from "@/components/ui/feedback";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { NotAvailableNotice } from "@/components/admin/bookings/NotAvailable";
import {
  saveNewDocuments,
  AdminOnlyCost, BookingHoldColumns, BookingHoldForm, BookingHoldLayout, FarePanel, NO_ERRORS, customerCard, fieldErrorMap, money, passengerRequest,
  passengerText, type BookingValues, type FormErrors,
} from "@/components/admin/search/BookingHoldForm";
import { GatewayError } from "@/lib/gateway/client";
import { parseGroupSearch, sourceLine, ticketBaggage } from "@/lib/admin-search/group-ticketing";
import { returnBaggage, underBaggageLabel } from "@/lib/baggage";
import { departureText, fetchGroupTicket, gatewayMessage, groupHeldPath, groupResultsPath, holdGroupSeats, type GroupHoldRequest } from "@/lib/admin-search/group-holds";

const FORM_ID = "group-hold-form";

/** The Group Ticketing hold request from the shared form: adults only, with each traveler's gender. */
export function groupHoldRequest(ticketId: string, { customer, travelers, sellingPerAdult }: BookingValues, termsAcknowledged = false): GroupHoldRequest {
  return {
    ticket_id: ticketId,
    fare_terms_acknowledged: termsAcknowledged,
    adults: travelers.length,
    contact: customerCard(customer),
    ...(sellingPerAdult ? { selling_price_per_adult: sellingPerAdult } : {}),
    passengers: travelers.map((traveler, index) => passengerRequest(traveler, index, customer, true)),
  } as GroupHoldRequest;
}

// Hold group seats, step 2 of 4 (mockup PDF docs/2026-11-14 page 10), on the shared booking form.
// The fare and the search are in the URL (?ticket=…&from=…&to=…&date=…&adults=…); the fare is
// checked with the gateway again, so seats left and the stock label are current.
export default function GroupHoldPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ticketId = params.get("ticket") ?? "";
  const search = parseGroupSearch(params);
  const adults = search.adults;
  const results = groupResultsPath(search);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  // Required before Hold seats: the customer was told the fare is non-refundable and non-changeable (stored by the gateway).
  const [termsAcknowledged, setTermsAcknowledged] = useState(false);
  // A fare whose hold is a real booking (gateway hold_confirmation): the entered values wait here for the answer to the question.
  const [toConfirm, setToConfirm] = useState<BookingValues | null>(null);
  const ticket = useQuery({
    queryKey: ["admin-search", "group-ticket", ticketId],
    queryFn: ({ signal }) => fetchGroupTicket(ticketId, { signal }),
    enabled: Boolean(ticketId),
    staleTime: 60_000,
    retry: 1,
  });
  const fare = ticket.data;
  const gone = ticket.error instanceof GatewayError && (ticket.error.kind === "not_found" || ticket.error.status === 409);
  const holdable = Boolean(fare?.can_hold) && (fare?.remaining == null || fare.remaining >= adults);
  const canHold = holdable && termsAcknowledged;

  const submit = async (values: BookingValues) => {
    setPending(true);
    setErrors(NO_ERRORS);
    try {
      const view = await holdGroupSeats(groupHoldRequest(ticketId, values, termsAcknowledged));
      await saveNewDocuments(values);
      navigate(groupHeldPath(view.booking_id), { state: view });
    } catch (error) {
      setErrors({
        fields: error instanceof GatewayError ? fieldErrorMap(error.fieldErrors) : {},
        message: gatewayMessage(error, "The seats couldn't be held. Nothing was held. Try again."),
      });
    } finally {
      setPending(false);
    }
  };

  const baggage = fare ? underBaggageLabel(ticketBaggage(fare).detail) : null;
  // issue 441: each direction on its own line when the way back has another allowance.
  const legOf = (direction: "outbound" | "return") => fare?.legs?.find(leg => leg.direction === direction);
  const out = legOf("outbound");
  const back = legOf("return");
  const ways = out && back ? returnBaggage(ticketBaggage(out), ticketBaggage(back)) : null;
  return (
    <BookingHoldLayout backTo={results} title="Hold group seats" subtitle="Enter the customer and traveler details, then hold the seats.">
      {!ticketId ? (
        <NotAvailableNotice title="No group fare chosen">
          Choose a fare from the search results. <Link to={results} className="font-medium text-teal hover:underline">Back to results</Link>
        </NotAvailableNotice>
      ) : gone ? (
        <NotAvailableNotice title="This group fare is no longer available">
          Search again and choose another departure. <Link to={results} className="font-medium text-teal hover:underline">Back to results</Link>
        </NotAvailableNotice>
      ) : ticket.error ? (
        <Notice tone="critical">{ticket.error instanceof GatewayError ? ticket.error.message : "The group fare couldn't be checked. Try again in a moment."}</Notice>
      ) : (
        <BookingHoldColumns
          form={<BookingHoldForm formId={FORM_ID} counts={{ adults, children: 0, infants: 0 }} canSubmit={canHold && !pending}
            onSubmit={values => (fare?.hold_confirmation ? setToConfirm(values) : void submit(values))} errors={errors} defaultSelling={fare?.selling_price ?? null}
            travelDate={fare?.departure_date ?? undefined} needsIssueDate={Boolean(fare?.needs_passport_issue_date)} />}
          panel={
            <FarePanel
              title="Selected group fare" formId={FORM_ID} canHold={canHold} pending={pending}
              footnote="The seats are held for a limited time. Payment and issuing happen on the booking's Payments tab."
              pricing={<p className="text-label text-muted-foreground">The price is confirmed when the seats are held.</p>}
              adminOnly={fare && <AdminOnlyCost provider={fare.supplier} source={sourceLine(fare.group_source)}
                supplierCost={fare.supplier_cost ? `${money(fare.supplier_cost)} per adult` : null} />}
              notice={!fare ? null : fare.remaining != null && fare.remaining < adults ? (
                <Notice tone="critical">Only {fare.remaining} {fare.remaining === 1 ? "seat" : "seats"} left. Search again with fewer adults.</Notice>
              ) : !fare.can_hold ? (
                <Notice tone="action">{fare.hold_unavailable_reason ?? "Holding isn't available for this provider"}.</Notice>
              ) : (
                // The gateway's own wording: this exact text is stored with the booking when ticked.
                <label className="flex items-start gap-2 text-label text-foreground">
                  <Checkbox className="mt-0.5" checked={termsAcknowledged} disabled={pending} onCheckedChange={checked => setTermsAcknowledged(checked === true)} />
                  <span>{fare.fare_terms?.acknowledgement ?? "The customer has been told that this group fare is non-refundable and non-changeable, and agrees."}</span>
                </label>
              )}
            >
              {!fare ? (
                <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading the selected fare">
                  <Skeleton className="h-5 w-32 rounded-sm" /><Skeleton className="h-4 w-44 rounded-sm" /><Skeleton className="h-control w-full rounded-md" />
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="truncate text-body font-semibold text-foreground" title={fare.airline ?? undefined}>{fare.airline ?? "Group fare"}</p>
                    <p className="truncate text-label text-muted-foreground">{fare.sector ?? "—"}, {departureText(fare.departure_date, fare.departure_time) ?? "—"}</p>
                  </div>
                  <dl className="flex flex-col border-t border-border">
                    {([
                      ["Passengers", passengerText({ adults, children: 0, infants: 0 })],
                      ["Stock", fare.stock === "owned" ? "Owned" : "Supplier"],
                      ...(ways?.map(way => [`${way.label} baggage`, underBaggageLabel(way.baggage.detail)]) ?? (baggage ? [["Baggage", baggage]] : [])),
                      ["Price", fare.selling_price ? `${money(fare.selling_price)} per adult` : "Shown after hold"],
                    ] as [string, string][]).map(([label, value]) => (
                      <div key={label} className="flex items-baseline justify-between gap-3 py-2 text-label">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="min-w-0 truncate text-right font-medium text-foreground" title={value}>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </FarePanel>
          }
        />
      )}
      {toConfirm && fare?.hold_confirmation && (
        <ConfirmDialog title="Hold these seats?" description={fare.hold_confirmation} confirm="Hold seats" pendingLabel="Holding seats…"
          onConfirm={() => submit(toConfirm)} onClose={() => setToConfirm(null)} />
      )}
    </BookingHoldLayout>
  );
}

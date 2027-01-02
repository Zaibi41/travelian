import { useIsAgencyPhone } from "@/hooks/use-agency-user";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/admin-search/date-display";
import { Navigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Input, Textarea } from "@/components/ui/field";
import { CustomerLinkButton } from "@/components/admin/bookings/CustomerLinkButton";
import { BookingDownloadMenu } from "@/components/admin/bookings/BookingDownloadMenu";
import { DownloadInvoiceButton } from "@/components/admin/agency/DownloadInvoiceButton";
import { PayFromWalletCard } from "@/components/admin/agency/PayFromWalletCard";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { TabLinks } from "@/components/ui/tab-links";
import { HoldExpiry } from "@/components/admin/bookings/HoldExpiry";
import { NotAvailableTable } from "@/components/admin/bookings/NotAvailable";
import { PaymentsAndIssuing, TicketsTab } from "@/components/admin/bookings/PaymentsAndIssuing";
import { ItineraryTab } from "@/components/admin/bookings/ItineraryTab";
import { DownloadItineraryButton } from "@/components/admin/bookings/DownloadItineraryButton";
import { GroupNoCancelNotice, ManualReleaseNotice } from "@/components/admin/bookings/GroupNoCancelNotice";
import { GroupTicketsTab } from "@/components/admin/bookings/GroupTicketsTab";
import { EmailNotSentNotice } from "@/components/admin/bookings/EmailNotSentNotice";
import { SupplierBookingCard } from "@/components/admin/bookings/SupplierBookingCard";
import { HotelStayCard } from "@/components/admin/bookings/HotelStayCard";
import { SoldThroughValue, SupplierPaymentPanel } from "@/components/admin/bookings/BookingFinanceOps";
import { ServicingCharges } from "@/components/admin/bookings/ServicingCharges";
import { StatusBadge } from "@/components/ui/status-badge";
import { GROUP_TICKETING_LABEL } from "@/lib/admin-search/group-holds";
import { SampleDataBadge, StatusChips } from "@/components/admin/bookings/BookingChips";
import { BookingHeading } from "@/components/admin/bookings/BookingHeading";
import { acknowledgedBy } from "@/lib/group-fare-terms";
import { GatewayError } from "@/lib/gateway/client";
import {
  BOOKING_STATUS_LABEL, ISSUANCE_STATUS_LABEL, PAYMENT_STATUS_LABEL, PRODUCT_LABEL, formatDateTime, formatMoney,
} from "@/lib/admin-bookings/format";
import { DETAIL_TABS, bookingDetailPath, type DetailTabSlug } from "@/lib/admin-bookings/tabs";
import { useBookingDetail, useBookingsScope } from "@/lib/admin-bookings/use-bookings";
import { setSellingPrice } from "@/lib/admin-bookings/api";
import type { BookingAuditEntry, BookingDetail, BookingPassenger } from "@/lib/admin-bookings/types";
import { titleText } from "@/lib/passenger-details";
import { CorrectCustomerNameDialog, CorrectTravelerDialog } from "@/components/admin/bookings/CorrectEntryDialog";
import { BookingNotes } from "@/components/admin/bookings/BookingNotes";

// Tabs the gateway doesn't record yet: the mockup's columns with a not-available row
// (docs/backend-todo.md, Booking detail). No "Edit booking" (decided 2026-11-09).
const SHELL_TABS: Partial<Record<DetailTabSlug, { columns: string[]; message: string }>> = {
  itinerary: { columns: ["Segment", "From", "To", "Departs", "Arrives", "Airline / flight", "Fare", "Baggage"], message: "Not recorded for this booking. Flights are saved with holds placed from 14 November 2026." },
  passengers: { columns: ["Passenger name", "Type", "Document", "Date of birth", "Nationality", "Ticket number"], message: "Passengers aren't available for this booking." },
  servicing: { columns: ["Case", "Type", "Opened", "Status", "Amount (Rs)", "Owner"], message: "Refunds, reissues, voids and cancellations aren't available yet." },
  audit: { columns: ["When", "Who", "Action", "Details"], message: "The audit trail isn't available for this booking." },
};

function errorMessage(error: unknown) {
  if (error instanceof GatewayError) return error.kind === "not_found" ? "This booking wasn't found." : error.message;
  return "This booking couldn't be loaded. It will load when the service responds.";
}

// Booking detail (spec 7 "Booking detail tabs", mockups booking-detail-*). Each tab is a
// page. The gateway leaves supplier cost, margin and the Supplier payment tab out for
// viewers without the cost and margin permission (D23); the tab is hidden then.
export default function AdminBookingDetailPage() {
  const { bookingId = "", tab = "overview" } = useParams();
  const detail = useBookingDetail(bookingId);
  const booking = detail.data;
  // An agency sees its own booking without the staff tabs: payments and audit are back office (the gateway leaves their data out).
  const agency = useBookingsScope() === "agency";
  const isPhone = useIsAgencyPhone();
  const staffOnlyTab = (slug: string) => agency && ["payments", "audit", "supplier-payment", "servicing"].includes(slug);
  const known = DETAIL_TABS.some(entry => entry.slug === tab) && !staffOnlyTab(tab);
  const visibleTabs = DETAIL_TABS.filter(entry => !staffOnlyTab(entry.slug) && (entry.slug !== "supplier-payment" || booking?.supplier_payment));

  if (!known) return <Navigate to={bookingDetailPath(bookingId)} replace />;
  if (detail.error && !booking) {
    return (
      <div className="flex flex-col gap-section-gap">
        <h1 className="font-display text-page-title font-bold text-foreground">Booking</h1>
        <DashboardErrorNotice message={errorMessage(detail.error)} />
      </div>
    );
  }
  if (!booking) {
    return (
      <div className="flex flex-col gap-section-gap" aria-busy="true" aria-label="Loading booking">
        <Skeleton className="h-8 w-56 rounded-sm" />
        <Skeleton className="h-control w-full rounded-sm" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (tab === "supplier-payment" && !booking.supplier_payment) return <Navigate to={bookingDetailPath(bookingId)} replace />;

  const shell = SHELL_TABS[tab as DetailTabSlug];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <BookingHeading bookingId={booking.booking_id} pnr={booking.pnr} className="text-foreground" />
          {booking.sample && <SampleDataBadge label={booking.sample_label} />}
          {booking.test && <StatusBadge severity="action">TEST</StatusBadge>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusChips statuses={booking.statuses} direction="row" />
          {booking.group_ticketing_status && (
            <StatusBadge severity={booking.group_ticketing_status === "ticketed" ? "fine" : "action"}>{GROUP_TICKETING_LABEL[booking.group_ticketing_status]}</StatusBadge>
          )}
          {/* PNR gap: a read-only page for the customer. */}
          {!booking.sample && <CustomerLinkButton bookingId={booking.booking_id} />}
          {/* Phones (issue 470): one Download menu instead of stacked buttons, so the booking starts higher. */}
          {isPhone ? (
            <BookingDownloadMenu scope={agency ? "agency" : "admin"} bookingId={booking.booking_id} itinerary={booking.product !== "hotel"} available={booking.itinerary_available} />
          ) : (
            <>
              {agency && <DownloadInvoiceButton bookingId={booking.booking_id} />}
              {/* Hotels have the supplier's voucher on the Hotel stay card instead of a flight itinerary. */}
              {booking.product !== "hotel" && <DownloadItineraryButton scope={agency ? "agency" : "admin"} bookingId={booking.booking_id} available={booking.itinerary_available} />}
            </>
          )}
        </div>
      </div>
      {booking.product === "group" && (booking.manual_release_notice
        ? <ManualReleaseNotice text={booking.manual_release_notice} held={booking.statuses.booking === "held"} />
        : <GroupNoCancelNotice />)}
      <TabLinks label="Booking" wrapOnPhone tabs={visibleTabs.map(entry => ({ to: bookingDetailPath(booking.booking_id, entry.slug), label: entry.label }))} />
      {detail.error && <DashboardErrorNotice message={errorMessage(detail.error)} />}
      {/* An agency pays what is due on its own held booking from its wallet; the gateway decides and refuses when it can't. */}
      {tab === "overview" && agency && booking.statuses.booking === "held" && (booking.amount_due?.amount_minor ?? 0) > 0 && booking.amount_due && (
        <PayFromWalletCard bookingId={booking.booking_id} due={booking.amount_due} />
      )}
      {tab === "overview" && <EmailNotSentNotice booking={booking} />}
      {tab === "overview" && <Overview booking={booking} />}
      {tab === "overview" && booking.hotel_stay && <HotelStayCard booking={booking} />}
      {tab === "overview" && booking.supplier_booking && <SupplierBookingCard booking={booking} />}
      {/* gateway#89: staff notes (back office; the gateway refuses others). */}
      {tab === "overview" && !agency && !booking.sample && <BookingNotes bookingId={booking.booking_id} />}
      {tab === "fare" && <Fare booking={booking} />}
      {tab === "supplier-payment" && booking.supplier_payment && <SupplierPaymentPanel booking={booking} />}
      {tab === "payments" && <PaymentsAndIssuing booking={booking} />}
      {tab === "tickets" && (booking.product === "group" ? <GroupTicketsTab booking={booking} /> : <TicketsTab booking={booking} agency={agency} />)}
      {tab === "itinerary" && booking.itinerary?.length ? <ItineraryTab segments={booking.itinerary} /> : null}
      {tab === "itinerary" && booking.itinerary?.length ? null
        : tab === "passengers" && booking.passengers?.length ? <Passengers booking={booking} />
        : tab === "audit" && booking.audit?.length ? <Audit entries={booking.audit} />
        : shell && <NotAvailableTable columns={shell.columns} message={shell.message} />}
    </div>
  );
}

function FieldTable({ rows, label }: { rows: [string, React.ReactNode][]; label: string }) {
  const agencyPhone = useIsAgencyPhone();
  return (
    <section aria-label={label} className="rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <dl className={cn("grid sm:grid-cols-[minmax(10rem,16rem)_minmax(0,1fr)]", agencyPhone ? "grid-cols-[minmax(6rem,38%)_minmax(0,1fr)]" : "grid-cols-1")}>
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="border-b border-border bg-muted px-2.5 py-2 text-body font-semibold text-foreground">{name}</dt>
            <dd className="min-w-0 break-words border-b border-border px-2.5 py-2 text-body text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Owner (and Assign) and Supplier status are hidden: not recorded yet.
function Overview({ booking }: { booking: BookingDetail }) {
  // Issue 225: Super Admin corrects the customer's name (can_correct from the gateway, which also refuses everyone else).
  const canCorrect = !!booking.can_correct && !!booking.customer;
  const [correcting, setCorrecting] = useState(false);
  return (
    <>
    {correcting && <CorrectCustomerNameDialog booking={booking} onClose={() => setCorrecting(false)} />}
    <FieldTable
      label="Overview"
      rows={[
        ["Airline PNR", booking.pnr ?? "—"],
        ...(booking.product === "group" ? [["Final PNR", booking.final_pnr ?? "—"] as [string, React.ReactNode]] : []),
        ["Booking ID", booking.booking_id],
        ["Product", PRODUCT_LABEL[booking.product] ?? booking.product],
        ["Customer or agency", canCorrect ? (
          <span className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">{booking.customer_or_agency ?? "—"}</span>
            <Button size="control" type="button" variant="ghost" onClick={() => setCorrecting(true)} aria-label="Correct customer name">Correct name</Button>
          </span>
        ) : booking.customer_or_agency ?? "—"],
        // Issue 202: the reseller or channel it was sold through, separate from the passenger / customer.
        ...(booking.can_edit_sold_through || booking.sold_through ? [["Sold through", <SoldThroughValue booking={booking} />] as [string, React.ReactNode]] : []),
        // B20: the contact saved with the booking (who pays and is contacted). Passports and dates of birth are on Passengers.
        ...(booking.customer ? [
          ["Customer phone", <span className="tabular-nums">{booking.customer.phone}</span>],
          ["Customer email", <span className="break-all">{booking.customer.email}</span>],
        ] as [string, React.ReactNode][] : []),
        ["Booking status", BOOKING_STATUS_LABEL[booking.statuses.booking]],
        ["Payment status", PAYMENT_STATUS_LABEL[booking.statuses.payment]],
        ["Issuance status", ISSUANCE_STATUS_LABEL[booking.statuses.issuance]],
        ["Amount", <span className="tabular-nums">{formatMoney(booking.amount)}</span>],
        ["Deadline", <span className="tabular-nums"><HoldExpiry expiresAt={booking.deadline} statuses={booking.statuses} show="both" /></span>],
        // Group bookings: the stored acknowledgement that the fare is non-refundable and non-changeable.
        ...(booking.fare_terms ? [["Fare terms", <span>Non-refundable · Non-changeable. {booking.fare_terms.text}{" "}
          <span className="text-muted-foreground">({acknowledgedBy(booking.fare_terms, formatDateTime(booking.fare_terms.acknowledged_at))})</span></span>] as [string, React.ReactNode]] : []),
      ]}
    />
    </>
  );
}

// Searched price, booked price, difference, base fare, taxes and discount are what was recorded when the booking was made
// (gateway issue 102): a row shows only when the gateway sends it. Supplier taxes, fees, service charge, cost and margin arrive
// only with the cost and margin permission.
const RECORDED_ROWS = [
  ["searched_price", "Searched price"], ["booked_price", "Booked price"], ["price_difference", "Price difference"],
  ["base_fare", "Base fare"], ["taxes_and_fees", "Taxes and fees"], ["discount", "Discount"],
  ["taxes", "Supplier taxes"], ["fees", "Supplier fees"], ["service_charge", "Supplier service charge"],
] as const;
const TYPE_LABEL = { ADT: "Adult", CHD: "Child", INF: "Infant" } as const;

function Fare({ booking }: { booking: BookingDetail }) {
  const rows: [string, string, boolean?][] = [["Billable price", formatMoney(booking.fare.billable_price), true]];
  for (const item of booking.fare.per_passenger ?? []) {
    rows.push([`${TYPE_LABEL[item.passenger_type]} × ${item.count}, selling price each`, formatMoney(item.selling_each)]);
    if (item.supplier_cost_each) rows.push([`${TYPE_LABEL[item.passenger_type]}, supplier cost each`, formatMoney(item.supplier_cost_each)]);
  }
  for (const [field, label] of RECORDED_ROWS) {
    const amount = booking.fare[field];
    if (amount) rows.push([label, formatMoney(amount)]);
  }
  if (booking.fare.supplier_cost) rows.push(["Supplier cost", formatMoney(booking.fare.supplier_cost)]);
  const profit = booking.fare.profit;
  // No real supplier cost (an imported booking, or an old one whose cost was filled in as the selling price):
  // "Not known", never a profit of 0 (travelian#91). Sent only with cost access.
  if (booking.fare.cost_unknown) {
    rows.push(["Supplier cost", "Not known"]);
    if (!profit) rows.push(["Profit", "Not known"]);
  }
  if (profit) {
    // travelian#70: the same profit as Finance > Reports and the dashboard (worked out by the gateway).
    if (profit.fees_charged.amount_minor) rows.push(["Card fees charged", formatMoney(profit.fees_charged)]);
    if (profit.supplier_charge && profit.supplier_charge_basis === "recorded") rows.push(["Supplier actual charge", formatMoney(profit.supplier_charge)]);
    // Issue 202: the Supplier payment tab's billable amount, the one figure for what the supplier charges.
    if (profit.supplier_charge && profit.supplier_charge_basis === "billable") rows.push(["Supplier billable amount", formatMoney(profit.supplier_charge)]);
    // travelian issue 495: reissue, void and penalty charges; a recorded or billable supplier figure above already includes them.
    if (profit.servicing) rows.push([["recorded", "billable"].includes(profit.supplier_charge_basis) ? "Of which reissue, void and penalty" : "Reissue, void and penalty charges", formatMoney(profit.servicing)]);
    if (profit.recharged?.amount_minor) rows.push(["Charged to the agency or customer", formatMoney(profit.recharged)]);
    if (profit.shortfall?.amount_minor) rows.push(["Accepted payment difference", `−${formatMoney(profit.shortfall)}`]);
    rows.push(["Payment fees", profit.missing.includes("payment_fees") && !profit.payment_fees.amount_minor ? "Not recorded" : formatMoney(profit.payment_fees)]);
    if (profit.refunds.amount_minor) rows.push(["Refunds paid", formatMoney(profit.refunds)]);
    rows.push(["Profit", profit.profit ? formatMoney(profit.profit) : "Not known", true]);
  } else if (booking.fare.margin) rows.push(["Profit", formatMoney(booking.fare.margin)]);
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <section aria-label="Fare" className="overflow-x-auto rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
        <table className="w-full min-w-[20rem] border-collapse text-table">
          <thead>
            <tr className="bg-muted text-left">
              <th scope="col" className="h-table-header px-2.5 font-semibold text-foreground">Item</th>
              <th scope="col" className="h-table-header px-2.5 font-semibold text-foreground">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([item, amount, strong]) => (
              <tr key={item} className="border-b border-border last:border-b-0">
                <td className={`h-table-row px-2.5 ${strong ? "font-semibold" : ""} text-foreground`}>{item}</td>
                <td className={`h-table-row whitespace-nowrap px-2.5 tabular-nums ${strong ? "font-semibold" : ""} text-foreground`}>{amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {booking.can_set_selling_price && booking.fare.per_passenger && <SellingPriceForm booking={booking} />}
      {/* travelian issue 495: only with cost access (profit is sent) on a ticketed flight or group booking. */}
      {profit && booking.statuses.issuance === "issued" && booking.product !== "hotel" && !booking.test && <ServicingCharges reference={booking.booking_id} />}
    </div>
  );
}

/** What the customer pays per traveler, per passenger type (before any payment). Whole rupees, not below the
 *  supplier cost: the gateway checks it. */
function SellingPriceForm({ booking }: { booking: BookingDetail }) {
  const queryClient = useQueryClient();
  const items = booking.fare.per_passenger ?? [];
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map(item => [item.passenger_type, String(Math.round(item.selling_each.amount_minor / 100))])));
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => setSellingPrice(booking.booking_id, items.map(item => ({
      passenger_type: item.passenger_type, selling_each: { amount_minor: Number(values[item.passenger_type]) * 100, currency: item.selling_each.currency } }))),
    onSuccess: () => { setProblem(null); void queryClient.invalidateQueries({ queryKey: ["admin-bookings"] }); },
    onError: error => setProblem(error instanceof GatewayError ? error.message : "The selling price couldn't be saved. Nothing was changed."),
  });
  const valid = items.every(item => /^[1-9]\d*$/.test(values[item.passenger_type] ?? ""));
  return (
    <section aria-labelledby="selling-price-title" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <div>
        <h2 id="selling-price-title" className="text-section font-semibold text-foreground">Selling price</h2>
        <p className="text-body text-muted-foreground">What the customer pays. It can't be below the supplier cost, and can't change once a payment is recorded.</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); if (valid) save.mutate(); }}>
        {items.map(item => (
          <div key={item.passenger_type} className="flex w-full min-w-0 flex-col gap-1 sm:w-48">
            <label htmlFor={`selling-${item.passenger_type}`} className="text-label font-medium text-foreground">{TYPE_LABEL[item.passenger_type]} (Rs each)</label>
            <Input id={`selling-${item.passenger_type}`} inputMode="numeric" maxLength={9} value={values[item.passenger_type] ?? ""}
              onChange={event => setValues({ ...values, [item.passenger_type]: event.target.value.replace(/[^\d]/g, "") })} />
          </div>
        ))}
        <Button size="control" type="submit" variant="outline" disabled={!valid || save.isPending}>{save.isPending ? "Saving…" : "Save selling price"}</Button>
      </form>
      {problem && <p role="alert" className="text-helper text-status-critical-text">{problem}</p>}
    </section>
  );
}

const PASSENGER_TYPE: Record<BookingPassenger["type"], string> = { ADT: "Adult", CHD: "Child", INF: "Infant" };
const ID_TYPE: Record<BookingPassenger["id_type"], string> = { PSPT: "Passport", NATI: "National ID" };

function Cell({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return <td className={`h-table-row max-w-[14rem] px-2.5 ${muted ? "text-muted-foreground" : "text-foreground"}`}><span className="line-clamp-2 break-words">{children}</span></td>;
}

// Passengers tab (mockup booking-detail-passengers): the full passport or ID number and date of birth, as stored.
function Passengers({ booking }: { booking: BookingDetail }) {
  const passengers = booking.passengers ?? [];
  // Issue 225: Super Admin corrects a traveler (can_correct from the gateway, which also refuses everyone else).
  const canCorrect = !!booking.can_correct;
  const [correcting, setCorrecting] = useState<BookingPassenger | null>(null);
  const isPhone = useIsAgencyPhone();
  const columns = ["Passenger name", "Type", "Document", "Date of birth", "Nationality", "Ticket number"];
  return (
    <section aria-label="Passengers" className="flex flex-col gap-2">
      {correcting && <CorrectTravelerDialog booking={booking} passenger={correcting} onClose={() => setCorrecting(null)} />}
      {isPhone ? (
        <ul className="flex flex-col gap-2.5">
          {passengers.map(passenger => {
            const name = [titleText(passenger.title), passenger.first_name, passenger.last_name].filter(Boolean).join(" ");
            const type = PASSENGER_TYPE[passenger.type] + (passenger.type === "INF" && passenger.infant_of_position != null ? ` (with passenger ${passenger.infant_of_position + 1})` : "");
            return (
              <li key={passenger.position} className="min-w-0 rounded-xl border border-border bg-card px-card py-3 text-table shadow-card">
                <p className="break-words font-semibold text-foreground">{name}</p>
                <dl className="mt-1 grid grid-cols-[minmax(6rem,38%)_minmax(0,1fr)] gap-y-1">
                  {([["Type", type], ["Document", `${ID_TYPE[passenger.id_type]} ${passenger.document_number ?? "—"}`], ["Date of birth", formatDay(passenger.date_of_birth)],
                    ["Nationality", passenger.nationality ?? "—"], ["Ticket number", passenger.ticket_number ?? "—"]] as const).map(([label, value]) => (
                    <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words text-foreground">{value}</dd></div>
                  ))}
                </dl>
                {canCorrect && <Button size="control" type="button" variant="outline" className="mt-2 h-11 w-full" onClick={() => setCorrecting(passenger)} aria-label={`Correct ${name}`}>Correct</Button>}
              </li>
            );
          })}
        </ul>
      ) : (
      <div className="relative overflow-x-auto rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
        <table className="w-full min-w-[44rem] border-collapse text-table">
          <thead>
            <tr className="bg-muted text-left">
              {columns.map(column => <th key={column} scope="col" className="h-table-header px-2.5 font-semibold text-foreground">{column}</th>)}
              {canCorrect && <th scope="col" className="h-table-header px-2.5"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {passengers.map(passenger => {
              const name = [titleText(passenger.title), passenger.first_name, passenger.last_name].filter(Boolean).join(" ");
              const type = PASSENGER_TYPE[passenger.type] + (passenger.type === "INF" && passenger.infant_of_position != null ? ` (with passenger ${passenger.infant_of_position + 1})` : "");
              return (
                <tr key={passenger.position} className="border-b border-border last:border-b-0">
                  <Cell>{name}</Cell>
                  <Cell>{type}</Cell>
                  <Cell muted={!passenger.document_number}>{ID_TYPE[passenger.id_type]} {passenger.document_number ?? "—"}</Cell>
                  <Cell>{formatDay(passenger.date_of_birth)}</Cell>
                  <Cell muted={!passenger.nationality}>{passenger.nationality ?? "—"}</Cell>
                  <Cell muted={!passenger.ticket_number}>{passenger.ticket_number ?? "—"}</Cell>
                  {canCorrect && (
                    <td className="h-table-row px-2.5 text-right">
                      <Button size="control" type="button" variant="ghost" onClick={() => setCorrecting(passenger)} aria-label={`Correct ${name}`}>Correct</Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </section>
  );
}

const AUDIT_ACTION: Record<string, string> = { hold_created: "Hold created", identity_revealed: "Identity revealed", fare_terms_acknowledged: "Fare terms acknowledged",
  final_pnr_recorded: "Final PNR recorded", ticket_numbers_recorded: "Ticket numbers recorded", group_ticketed: "Ticketed",
  traveler_corrected: "Traveler corrected", customer_corrected: "Customer name corrected", note_added: "Note added" };
const CORRECTED_FIELD: Record<string, string> = { title: "title", first_name: "first name", last_name: "last name", date_of_birth: "date of birth",
  document_number: "document number", document_country: "issuing country", nationality: "nationality", document_expiry: "document expiry" };
const FARE_CHECK: Record<string, string> = { matches: "total verified", differs: "total differs", no_total: "total not verified", failed: "total not verified" };
const REVEALED_FIELD: Record<string, string> = { date_of_birth: "date of birth", document_number: "document number", document_expiry: "document expiry" };

function auditDetails(entry: BookingAuditEntry) {
  const d = entry.details as Record<string, unknown>;
  if (entry.action === "hold_created") {
    return [d.pnr && `PNR ${d.pnr}`, d.time_limit && `time limit ${d.time_limit}`, typeof d.travelers === "number" && `${d.travelers} ${d.travelers === 1 ? "traveler" : "travelers"}`,
      typeof d.fare_info === "string" && (FARE_CHECK[d.fare_info] ?? d.fare_info), d.label].filter(Boolean).join(" · ");
  }
  if (entry.action === "identity_revealed") {
    const fields = Array.isArray(d.fields) ? d.fields.map(field => REVEALED_FIELD[String(field)] ?? String(field)).join(", ") : "";
    return [typeof d.traveler_position === "number" && `Passenger ${d.traveler_position + 1}`, fields, d.reason && `Reason: ${d.reason}`].filter(Boolean).join(" · ");
  }
  if (entry.action === "traveler_corrected" || entry.action === "customer_corrected") {
    const fields = Array.isArray(d.fields) ? d.fields.map(field => CORRECTED_FIELD[String(field)] ?? String(field)).join(", ") : "";
    return [typeof d.traveler_position === "number" && `Passenger ${d.traveler_position + 1}`, fields, d.reason && `Reason: ${d.reason}`].filter(Boolean).join(" · ");
  }
  if (entry.action === "fare_terms_acknowledged") {
    return [d.terms_text, d.terms_version && `version ${d.terms_version}`, d.acknowledged_by && `ticked by ${d.acknowledged_by}`].filter(Boolean).join(" · ");
  }
  if (entry.action === "final_pnr_recorded") {
    return [d.final_pnr && `Final PNR ${d.final_pnr}`, d.previous_final_pnr && `was ${d.previous_final_pnr}`].filter(Boolean).join(" · ");
  }
  if (entry.action === "ticket_numbers_recorded" || entry.action === "group_ticketed") {
    return [d.final_pnr && `Final PNR ${d.final_pnr}`, typeof d.tickets === "number" && `${d.tickets} ${d.tickets === 1 ? "ticket" : "tickets"}`,
      typeof d.travelers === "number" && `of ${d.travelers} travelers`].filter(Boolean).join(" ");
  }
  // Amounts arrive in paisa: show them in rupees, without the field's internal name or a separate currency.
  return Object.entries(d).filter(([key]) => key !== "currency").map(([key, value]) => key.endsWith("amount_minor") && typeof value === "number"
    ? `${key.replace(/_minor$/, "").replace(/_/g, " ")}: ${formatMoney({ amount_minor: value, currency: "PKR" })}`
    : `${key.replace(/_/g, " ")}: ${String(value)}`).join(" · ");
}

/** The person's name and role; never the user's ID. */
function who(entry: BookingAuditEntry) {
  if (!entry.actor_user_id) return "System";
  const role = entry.actor_role ? entry.actor_role.replace(/_/g, " ").replace(/\b\w/g, letter => letter.toUpperCase()) : "User";
  return entry.actor_name ? `${entry.actor_name} · ${role}` : role;
}

// Audit tab (mockup booking-detail-audit): When, Who, Action, Details. Stacked rows on phones (issue 471).
// As `Cell`, but its own line on phones.
const AUDIT_CELL = "h-table-row break-words px-2.5 text-foreground max-sm:block max-sm:h-auto max-sm:px-0";
function Audit({ entries }: { entries: BookingAuditEntry[] }) {
  return (
    <section aria-label="Audit" className="overflow-x-auto rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <table className="w-full border-collapse text-table max-sm:block max-sm:[&_tbody]:block sm:min-w-[40rem]">
        <thead className="max-sm:sr-only">
          <tr className="bg-muted text-left">
            {["When", "Who", "Action", "Details"].map(column => <th key={column} scope="col" className="h-table-header px-2.5 font-semibold text-foreground">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => (
            <tr key={`${entry.at}-${index}`} className="border-b border-border last:border-b-0 max-sm:block max-sm:py-2">
              <td className="h-table-row whitespace-nowrap px-2.5 tabular-nums text-foreground max-sm:block max-sm:h-auto max-sm:px-0 max-sm:text-muted-foreground">{formatDateTime(entry.at)}</td>
              <td className={AUDIT_CELL}>{who(entry)}</td>
              <td className={AUDIT_CELL}>{AUDIT_ACTION[entry.action] ?? entry.action.replace(/_/g, " ")}</td>
              <td className={AUDIT_CELL}>{auditDetails(entry)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

import { useState } from "react";
import { Ban, HandCoins, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { PaymentDialog, SaleDialog } from "@/components/admin/agency-books/forms";
import { BooksHeader, DateFilter, ExportButtons, Totals, VoidDialog, errorText, useRange } from "@/components/admin/agency-books/shared";
import { SalesTable } from "@/components/admin/agency-books/tables";
import { useBooksSales, voidSale, type BooksSale } from "@/lib/agency-books";

/** Finance > Ticket Sale Entry (agency): tickets the agency sold, booked with Travelian or anywhere else. */
export default function AgencyTicketSalesPage() {
  const [range] = useRange();
  const sales = useBooksSales(range);
  const [open, setOpen] = useState<{ type: "edit" | "pay" | "void" | "new"; sale?: BooksSale } | null>(null);
  const close = () => setOpen(null);
  const items = sales.data?.items ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <BooksHeader title="Ticket Sale Entry" description="Tickets your agency sold, for your own records. Travelian doesn't see or use them."
        action={<Button size="control" variant="primary" onClick={() => setOpen({ type: "new" })}><Plus aria-hidden="true" /> New sale</Button>} />
      <DateFilter><ExportButtons report="ticket-sales" query={range} /></DateFilter>
      {sales.isPending && <LoadingCards count={3} label="Loading ticket sales" itemClassName="h-12" />}
      {sales.error && <Notice tone="critical" title="Ticket sales couldn't be loaded">{errorText(sales.error)}</Notice>}
      {sales.data && items.length === 0 && <EmptyState title="No ticket sales here yet." />}
      {items.length > 0 && (
        <>
          <Totals items={[["Sales", sales.data!.sale_minor], ["Received", sales.data!.received_minor], ["Due from customers", sales.data!.due_minor]]} />
          <SalesTable rows={items} actions={sale => (
            <>
              {sale.due_minor > 0 && <Button size="control-sm" variant="outline" onClick={() => setOpen({ type: "pay", sale })} aria-label={`Record a payment for sale #${sale.number}`}><HandCoins aria-hidden="true" /> Payment</Button>}
              <Button size="control-sm" variant="outline" onClick={() => setOpen({ type: "edit", sale })} aria-label={`Edit sale #${sale.number}`}><Pencil aria-hidden="true" /> Edit</Button>
              <Button size="control-sm" variant="outline" className="text-status-critical-text" onClick={() => setOpen({ type: "void", sale })} aria-label={`Void sale #${sale.number}`}><Ban aria-hidden="true" /> Void</Button>
            </>
          )} />
        </>
      )}
      {(open?.type === "new" || open?.type === "edit") && <SaleDialog editing={open.sale ?? null} onClose={close} />}
      {open?.type === "pay" && <PaymentDialog sale={open.sale!} onClose={close} />}
      {open?.type === "void" && <VoidDialog title={`Void sale #${open.sale!.number}?`} description="The sale and the payments recorded on it stop counting."
        onVoid={reason => voidSale(open.sale!.id, reason)} onClose={close} />}
    </div>
  );
}

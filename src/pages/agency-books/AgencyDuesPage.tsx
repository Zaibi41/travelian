import { useState } from "react";
import { HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { PaymentDialog } from "@/components/admin/agency-books/forms";
import { BooksHeader, DateFilter, ExportButtons, Totals, errorText, useRange } from "@/components/admin/agency-books/shared";
import { DuesTable } from "@/components/admin/agency-books/tables";
import { useBooksDues, type BooksDue } from "@/lib/agency-books";

/** Finance > Customer Dues (agency): what the agency's own customers still owe it. */
export default function AgencyDuesPage() {
  const dues = useBooksDues();
  const [range] = useRange();
  const [paying, setPaying] = useState<BooksDue | null>(null);
  const items = dues.data?.items ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <BooksHeader title="Customer Dues" description="What your customers still owe you, longest outstanding first." />
      {/* The list is always everything owed now; the dates choose which sales go into the file. */}
      <DateFilter><ExportButtons report="customer-dues" query={range} /></DateFilter>
      <p className="-mt-3 text-label text-muted-foreground">From and To apply to the Excel and PDF files.</p>
      {dues.isPending && <LoadingCards count={3} label="Loading customer dues" itemClassName="h-12" />}
      {dues.error && <Notice tone="critical" title="Customer dues couldn't be loaded">{errorText(dues.error)}</Notice>}
      {dues.data && items.length === 0 && <EmptyState title="Nobody owes you anything right now." />}
      {items.length > 0 && (
        <>
          <Totals items={[["Total due", dues.data!.due_minor]]} />
          <DuesTable rows={items} actions={sale => (
            <Button size="control-sm" variant="outline" onClick={() => setPaying(sale)} aria-label={`Record a payment for sale #${sale.number}`}><HandCoins aria-hidden="true" /> Payment</Button>
          )} />
        </>
      )}
      {paying && <PaymentDialog sale={paying} onClose={() => setPaying(null)} />}
    </div>
  );
}

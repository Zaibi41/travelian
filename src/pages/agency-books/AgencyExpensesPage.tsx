import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { MoreActions } from "@/components/admin/MoreActions";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { ExpenseDialog } from "@/components/admin/agency-books/forms";
import { BooksHeader, DateFilter, ExportButtons, Totals, VoidDialog, errorText, rs, useRange } from "@/components/admin/agency-books/shared";
import { ExpenseTable } from "@/components/admin/agency-books/tables";
import { receiptLink, useBooksExpenses, voidEntry, type BooksExpense } from "@/lib/agency-books";

async function openReceipt(id: string) {
  const tab = window.open("", "_blank"); // opened at once so the browser doesn't block it as a pop-up
  try {
    const { url } = await receiptLink(id);
    if (tab) { tab.opener = null; tab.location.replace(url); } else window.location.assign(url);
  } catch (error) {
    tab?.close();
    toast.error(errorText(error));
  }
}

/** Finance > Expenses (agency): the agency's own office costs and bills. */
export default function AgencyExpensesPage() {
  const [range] = useRange();
  const expenses = useBooksExpenses(range);
  const [open, setOpen] = useState<{ type: "new" | "edit" | "void"; expense?: BooksExpense } | null>(null);
  const close = () => setOpen(null);
  const items = expenses.data?.items ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <BooksHeader title="Expenses" description="Your office costs and bills. Each one comes off the account it was paid from."
        action={<Button size="control" variant="primary" onClick={() => setOpen({ type: "new" })}><Plus aria-hidden="true" /> New expense</Button>} />
      <DateFilter><ExportButtons report="expenses" query={range} /></DateFilter>
      {expenses.isPending && <LoadingCards count={3} label="Loading expenses" itemClassName="h-12" />}
      {expenses.error && <Notice tone="critical" title="Expenses couldn't be loaded">{errorText(expenses.error)}</Notice>}
      {expenses.data && items.length === 0 && <EmptyState title="No expenses here yet." />}
      {items.length > 0 && (
        <>
          <Totals items={[["Total", expenses.data!.total_minor]]} />
          <ExpenseTable rows={items} actions={expense => (
            <>
              <Button size="control-sm" variant="outline" onClick={() => setOpen({ type: "edit", expense })}><Pencil aria-hidden="true" /> Edit</Button>
              <MoreActions name={`expense: ${expense.category}`} actions={[
                expense.has_receipt && { label: "Open receipt", onSelect: () => void openReceipt(expense.id) },
                { label: "Void", destructive: true, onSelect: () => setOpen({ type: "void", expense }) },
              ]} />
            </>
          )} />
        </>
      )}
      {(open?.type === "new" || open?.type === "edit") && <ExpenseDialog editing={open.expense ?? null} onClose={close} />}
      {open?.type === "void" && <VoidDialog title="Void this expense?" description={`${rs(open.expense!.amount_minor)} goes back into ${open.expense!.account_name}.`}
        onVoid={reason => voidEntry(open.expense!.id, reason)} onClose={close} />}
    </div>
  );
}

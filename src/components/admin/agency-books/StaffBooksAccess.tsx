import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { setStaffAccess, useRefreshBooks, useStaffAccess, type BooksAccess } from "@/lib/agency-books";
import { errorText } from "./shared";

const MENUS: [keyof BooksAccess, string][] = [
  ["ticket_sales", "Ticket Sale Entry"], ["expenses", "Expenses"], ["accounts", "Accounts & Ledgers"], ["customer_dues", "Customer Dues"],
];

/** Users (agency owner): which Finance screens each staff member may use. Nothing is on until the owner ticks it. */
export default function StaffBooksAccess() {
  const staff = useStaffAccess();
  const refresh = useRefreshBooks();
  const save = useMutation({
    mutationFn: ({ userId, menus }: { userId: string; menus: BooksAccess }) => setStaffAccess(userId, menus),
    onSuccess: () => { toast.success("Access saved."); void refresh(); },
    onError: error => toast.error(errorText(error)),
  });
  if (staff.data && !staff.data.items?.length) return null;
  return (
    <Card className="rounded-xl">
      <CardHeader><CardTitle className="font-display text-section">Finance access for staff</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        {staff.isPending && <LoadingCards count={1} label="Loading staff access" itemClassName="h-12" />}
        {staff.error && <Notice tone="critical">{errorText(staff.error)}</Notice>}
        {staff.data?.items?.map(person => (
          <fieldset key={person.user_id} className="min-w-0 border-b border-border pb-2 last:border-0">
            <legend className="max-w-full truncate font-medium" title={person.name}>{person.name}</legend>
            <div className="flex flex-wrap gap-x-4">
              {MENUS.map(([menu, label]) => (
                <label key={menu} className="inline-flex min-h-11 items-center gap-2 text-body">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={person[menu]} disabled={save.isPending}
                    onChange={event => save.mutate({ userId: person.user_id, menus: {
                      ticket_sales: person.ticket_sales, expenses: person.expenses, accounts: person.accounts, customer_dues: person.customer_dues,
                      [menu]: event.target.checked } })} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </CardContent>
    </Card>
  );
}

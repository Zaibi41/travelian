import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice, Panel } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { TABLE } from "@/components/ui/classes";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { ReasonDialog } from "@/components/admin/ReasonDialog";
import { Fact, FinanceForbidden, FinancePageHeader, SideDrawer, isForbidden } from "@/components/admin/finance/FinanceShared";
import { DepositStatusBadge, Pager, ReceiptPreview, useReceiptLink } from "@/components/admin/finance/deposits/DepositShared";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import {
  ADMIN_DEPOSITS_KEY, DEPOSIT_STATUS, approveDeposit, dayLabel, fetchDepositDetail, fetchDepositQueue, fetchDepositReceiptLink, rejectDeposit,
  type AdminDeposit, type AdminDepositQuery, type DepositStatus,
} from "@/lib/deposits";
import { fetchAgencyWallets, fetchSaleOptions } from "@/lib/finance/ops-api";
import { cn } from "@/lib/utils";
import { DatePickerField } from "@/components/ui/date-picker-field";

// Finance > Deposits (issue 381): agencies' bank-transfer receipts. Pending ones come first (the gateway orders them).
// Approving credits the agency wallet and can't be undone; the gateway checks who may and refuses your own deposit.
const PAGE = 50;
const ALL = "all";
const FILTERS = ["status", "agency", "account", "from", "to", "q"] as const;
const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });
const bankLine = (d: AdminDeposit) => [d.bank_name, d.account_label].filter(Boolean).join(" · ");

function useFilters() {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(FILTERS.map(key => [key, params.get(key) ?? ""])) as Record<(typeof FILTERS)[number], string>;
  const status = (values.status in DEPOSIT_STATUS ? values.status : "") as DepositStatus | "";
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const set = (key: (typeof FILTERS)[number] | "offset", value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "offset") next.delete("offset");
    return next;
  }, { replace: true });
  const query: AdminDepositQuery = {
    limit: PAGE, offset,
    ...(status ? { status } : {}), ...(values.agency ? { agency_id: values.agency } : {}), ...(values.account ? { account_id: values.account } : {}),
    ...(values.from ? { date_from: values.from } : {}), ...(values.to ? { date_to: values.to } : {}), ...(values.q ? { q: values.q } : {}),
  };
  return { values: { ...values, status }, offset, set, query, filtered: FILTERS.some(key => !!values[key]) };
}

export default function DepositQueue() {
  const { values, offset, set, query, filtered } = useFilters();
  const [openId, setOpenId] = useState<string | null>(null);
  const queue = useQuery({ queryKey: [...ADMIN_DEPOSITS_KEY, "list", query], queryFn: ({ signal }) => fetchDepositQueue(query, { signal }) });
  const items = queue.data?.items ?? [];
  const header = <FinancePageHeader title="Deposits" description="Bank-transfer receipts from agencies. Approving one adds it to the agency's wallet." />;
  if (isForbidden(queue.error)) return <div className="min-w-0 space-y-6">{header}<FinanceForbidden>Deposits need the Finance permission. A super admin can grant it.</FinanceForbidden></div>;
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      {header}
      <Filters values={values} set={set} />
      {queue.data && <p className="text-body"><span className="text-muted-foreground">Waiting for approval: </span><span className="font-semibold tabular-nums">{queue.data.pending_count}</span></p>}
      {queue.isPending && <LoadingCards count={3} label="Loading deposits" itemClassName="h-12" />}
      {queue.error && <Notice tone="critical">{queue.error.message}</Notice>}
      {queue.data && items.length === 0 && <EmptyState title={filtered ? "No deposits match these filters." : "No deposits yet."} />}
      {items.length > 0 && (
        <>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:hidden" aria-label="Agency deposits">
            {items.map(deposit => (
              <li key={deposit.id}>
                <Panel className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate font-semibold" title={deposit.agency_name}>{deposit.agency_name}</span>
                    <DepositStatusBadge status={deposit.status} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-section font-semibold tabular-nums">{rs(deposit.amount_minor)}</span>
                    <ReceiptThumb deposit={deposit} onOpen={() => setOpenId(deposit.id)} />
                  </div>
                  <dl className="grid grid-cols-2 gap-2">
                    <Fact label="Bank account">{bankLine(deposit)}</Fact>
                    <Fact label="Payment date">{dayLabel(deposit.paid_on)}</Fact>
                    <Fact label="Reference"><span className="break-all">{deposit.reference}</span></Fact>
                    <Fact label="Submitted by">{deposit.submitted_by_name ?? "—"}</Fact>
                  </dl>
                  <Button size="control-sm" variant={deposit.status === "pending" ? "primary" : "outline"} className="self-start" onClick={() => setOpenId(deposit.id)}
                    aria-label={`${deposit.status === "pending" ? "Review" : "View"} deposit ${deposit.reference} from ${deposit.agency_name}`}>
                    {deposit.status === "pending" ? "Review" : "View"}
                  </Button>
                </Panel>
              </li>
            ))}
          </ul>
          <div className={cn(TABLE.wrap, "relative hidden xl:block")}>
            <table className={cn(TABLE.table, "min-w-[56rem]")}>
              <caption className="sr-only">Agency deposits, pending first</caption>
              <thead>
                <tr className={TABLE.headRow}>
                  {["Agency and sender", "Amount", "Bank account", "Reference and date", "Receipt", "Status", ""].map(column => (
                    <th key={column || "actions"} scope="col" className={cn(TABLE.th, column === "Amount" && "text-right")}>{column || <span className="sr-only">Actions</span>}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map(deposit => (
                  <tr key={deposit.id} className={TABLE.row}>
                    <td className={cn(TABLE.td, "max-w-[13rem]")}>
                      <span className="block truncate font-semibold" title={deposit.agency_name}>{deposit.agency_name}</span>
                      <span className="block truncate text-label text-muted-foreground" title={deposit.submitted_by_name ?? undefined}>{deposit.submitted_by_name ?? "—"}</span>
                      <span className="block whitespace-nowrap text-label text-muted-foreground">{formatDateTime(deposit.submitted_at)}</span>
                    </td>
                    <td className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums")}>{rs(deposit.amount_minor)}</td>
                    <td className={cn(TABLE.td, "max-w-[10rem]")}><span className="block truncate" title={bankLine(deposit)}>{bankLine(deposit)}</span></td>
                    <td className={cn(TABLE.td, "max-w-[10rem]")}>
                      <span className="block truncate" title={deposit.reference}>{deposit.reference}</span>
                      <span className="block whitespace-nowrap text-label tabular-nums text-muted-foreground">{dayLabel(deposit.paid_on)}</span>
                    </td>
                    <td className={TABLE.td}><ReceiptThumb deposit={deposit} onOpen={() => setOpenId(deposit.id)} /></td>
                    <td className={cn(TABLE.td, "max-w-[9rem]")}>
                      <DepositStatusBadge status={deposit.status} />
                      {deposit.rejection_reason && <span className="block truncate text-label text-muted-foreground" title={deposit.rejection_reason}>{deposit.rejection_reason}</span>}
                    </td>
                    <td className={cn(TABLE.td, "text-right")}>
                      <Button size="control-sm" variant={deposit.status === "pending" ? "primary" : "outline"} onClick={() => setOpenId(deposit.id)}
                        aria-label={`${deposit.status === "pending" ? "Review" : "View"} deposit ${deposit.reference} from ${deposit.agency_name}`}>
                        {deposit.status === "pending" ? "Review" : "View"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager offset={offset} limit={PAGE} total={queue.data?.total ?? 0} onChange={next => set("offset", next ? String(next) : "")} />
        </>
      )}
      {openId && <ReviewDrawer depositId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/** A small preview in the row: the picture itself, or a PDF mark. Opens the deposit. */
function ReceiptThumb({ deposit, onOpen }: { deposit: AdminDeposit; onOpen: () => void }) {
  const picture = deposit.receipt_type.startsWith("image/");
  const link = useReceiptLink(deposit.id, fetchDepositReceiptLink, picture);
  return (
    <button type="button" onClick={onOpen} aria-label={`Receipt of deposit ${deposit.reference}`}
      className="flex h-11 w-11 shrink-0 flex-col items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-muted-foreground transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {picture && link.data ? <img src={link.data.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : picture ? <ImageIcon className="h-5 w-5" aria-hidden="true" />
        : <><FileText className="h-4 w-4" aria-hidden="true" /><span className="text-helper font-semibold">PDF</span></>}
    </button>
  );
}

function Filters({ values, set }: { values: ReturnType<typeof useFilters>["values"]; set: ReturnType<typeof useFilters>["set"] }) {
  const agencies = useQuery({ queryKey: ["finance", "agency-wallets"], queryFn: ({ signal }) => fetchAgencyWallets({ signal }) });
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) });
  const [search, setSearch] = useState(values.q);
  useEffect(() => setSearch(values.q), [values.q]);
  return (
    <form role="search" aria-label="Filter deposits" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
      onSubmit={event => { event.preventDefault(); set("q", search.trim()); }}>
      <LabeledSelect id="deposit-status" label="Status" value={values.status || ALL} onChange={value => set("status", value === ALL ? "" : value)}
        options={[{ value: ALL, label: "All" }, ...Object.entries(DEPOSIT_STATUS).map(([value, { label }]) => ({ value, label }))]} />
      <LabeledSelect id="deposit-agency" label="Agency" value={values.agency || ALL} onChange={value => { if (value) set("agency", value === ALL ? "" : value); }}
        options={[{ value: ALL, label: "All" }, ...(agencies.data?.wallets ?? []).map(w => ({ value: w.agency_id, label: w.agency_name }))]} />
      <LabeledSelect id="deposit-account" label="Bank account" value={values.account || ALL} onChange={value => { if (value) set("account", value === ALL ? "" : value); }}
        options={[{ value: ALL, label: "All" }, ...(options.data?.accounts ?? []).map(a => ({ value: a.id, label: a.name }))]} />
      <FieldShell id="deposit-from" label="Payment date from"><DatePickerField id="deposit-from" appearance="admin" value={values.from} max={values.to || undefined} onChange={value => set("from", value ?? "")} /></FieldShell>
      <FieldShell id="deposit-to" label="Payment date to"><DatePickerField id="deposit-to" appearance="admin" value={values.to} min={values.from || undefined} onChange={value => set("to", value ?? "")} /></FieldShell>
      <FieldShell id="deposit-search" label="Search by reference">
        <Input id="deposit-search" type="search" value={search} maxLength={120} enterKeyHint="search" onChange={event => setSearch(event.target.value)} onBlur={() => set("q", search.trim())} />
      </FieldShell>
    </form>
  );
}

function ReviewDrawer({ depositId, onClose }: { depositId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const detail = useQuery({ queryKey: [...ADMIN_DEPOSITS_KEY, "one", depositId], queryFn: () => fetchDepositDetail(depositId) });
  const deposit = detail.data?.deposit;
  const duplicates = detail.data?.possible_duplicates ?? [];
  // Wallets, account balances, the queue and the counts all change with a decision.
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["finance"] });
  const decide = useMutation({
    mutationFn: ({ reason }: { reason?: string }) => (reason ? rejectDeposit(depositId, reason) : approveDeposit(depositId)),
    onSuccess: done => toast.success(done.status === "approved" ? `Approved. ${rs(done.amount_minor)} added to ${done.agency_name}'s wallet.` : "Deposit rejected. Nothing was credited."),
    onSettled: () => refresh(),
  });
  return (
    <>
      <SideDrawer open onClose={onClose} title={deposit ? `${deposit.agency_name}: ${rs(deposit.amount_minor)}` : "Deposit"}
        description={deposit ? `Submitted by ${deposit.submitted_by_name ?? "—"}, ${formatDateTime(deposit.submitted_at)}` : "Loading the deposit"}
        footer={deposit?.status === "pending" ? (
          <>
            <Button size="control" variant="outline" onClick={() => setAsking("reject")}>Reject</Button>
            <Button size="control" variant="primary" onClick={() => setAsking("approve")}>Approve</Button>
          </>
        ) : undefined}>
        {detail.isPending && <LoadingCards count={3} label="Loading the deposit" itemClassName="h-12" />}
        {detail.error && <Notice tone="critical">{detail.error.message}</Notice>}
        {deposit && (
          <div className="flex flex-col gap-4">
            <DepositStatusBadge status={deposit.status} />
            {deposit.rejection_reason && <Notice tone="critical" title="Reason rejected">{deposit.rejection_reason}</Notice>}
            {duplicates.length > 0 && (
              <Notice tone="action" title="Possible duplicate">
                <ul>{duplicates.map(d => <li key={d.id} className="break-words">{d.agency_name}: {rs(d.amount_minor)} on {dayLabel(d.paid_on)}, reference {d.reference} ({DEPOSIT_STATUS[d.status].label})</li>)}</ul>
              </Notice>
            )}
            <dl className="grid grid-cols-2 gap-3">
              <Fact label="Bank account" className="col-span-2">{[deposit.bank_name, deposit.account_title, deposit.account_label].filter(Boolean).join(" · ")}</Fact>
              <Fact label="Reference"><span className="break-all">{deposit.reference}</span></Fact>
              <Fact label="Payment date">{dayLabel(deposit.paid_on)}</Fact>
              {deposit.note && <Fact label="Description" className="col-span-2">{deposit.note}</Fact>}
              {deposit.reviewed_at && <Fact label={deposit.status === "approved" ? "Approved by" : "Rejected by"} className="col-span-2">{deposit.reviewed_by_name ?? "—"}, {formatDateTime(deposit.reviewed_at)}</Fact>}
            </dl>
            <ReceiptPreview depositId={deposit.id} fetchLink={fetchDepositReceiptLink} />
          </div>
        )}
      </SideDrawer>
      {asking === "approve" && deposit && (
        <ConfirmDialog title="Approve this deposit?" confirm="Approve deposit" onClose={() => setAsking(null)}
          description={`${rs(deposit.amount_minor)} is added to ${deposit.agency_name}'s wallet. This can't be undone; a mistake is fixed with a wallet correction.`}
          onConfirm={() => decide.mutateAsync({})} />
      )}
      {asking === "reject" && deposit && (
        <ReasonDialog title="Reject this deposit?" confirm="Reject deposit" danger maxLength={500} onClose={() => setAsking(null)}
          description={`Nothing is added to ${deposit.agency_name}'s wallet. The agency sees the reason.`}
          onConfirm={reason => decide.mutateAsync({ reason })} />
      )}
    </>
  );
}

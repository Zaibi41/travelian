// Made-up reconciliation data shared by the spec and the unit test.
const rs = (rupees: number) => ({ amount_minor: Math.round(rupees * 100), currency: "PKR" });
export const MISMATCHES = { total: 3, mismatches: [
  { id: "m1", kind: "payfast_amount_differs", detail: "PayFast says Rs 48,000; Travelian recorded Rs 48,101 charged.", booking_reference: "TRV-AB12CD",
    expected: rs(48_101), actual: rs(48_000), status: "open", created_at: "2026-11-21T06:00:00Z" },
  { id: "m2", kind: "bank_credit_unmatched", detail: "Rs 99,900 arrived in Meezan Bank, Travelian current account, Gulberg branch on 2026-11-20 (IBFT FROM MUHAMMAD ABDULLAH REHMANULLAH KHAN DURRANI REF 77812) and matches no recorded payment.",
    actual: rs(99_900), status: "open", created_at: "2026-11-21T05:00:00Z" },
  { id: "m3", kind: "ticket_without_charge", detail: "TRV-SF1234 is ticketed but no supplier charge is recorded.", booking_reference: "TRV-SF1234",
    expected: rs(45_770), status: "explained", explanation: "Issued in SooperFare's portal; charge to be added", explained_at: "2026-11-21T07:00:00Z", created_at: "2026-11-21T04:00:00Z" },
] };
export const IMPORTS = { imports: [
  { id: "i1", kind: "bank", file_name: "meezan-november-2026-statement-export.csv", row_count: 42, imported_at: "2026-11-21T06:00:00Z",
    account_label: "Meezan Bank, Travelian current account", matched: 30, suggested: 4, unmatched: 8 },
] };
export const LINES = { lines: [
  { id: "l1", line_no: 2, reference: "IBFT 0098812", description: "IBFT TRV-AB12CD AYESHA KHAN", occurred_on: "2026-11-20", amount: rs(46_700), status: "suggested",
    booking_reference: "TRV-AB12CD", payment_reference: "IBFT-0098812" },
  { id: "l2", line_no: 3, reference: null, description: "CASH DEPOSIT", occurred_on: "2026-11-20", amount: rs(99_900), status: "unmatched" },
] };

// travelian#498: Bank Alfalah check.
export const ALFALAH_PREVIEW = { columns: ["Transaction Reference Number of the merchant order", "Txn ID", "Gross Amount", "Charges", "Settlement Date"],
  sample: [["TRVAB12CD9F8E7D6C", "1263781929", "48,101", "1,250", "02/12/2026"]], rows: 3, date_formats: ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD-MMM-YYYY"] };
export const ALFALAH_RESULT = { rows: 3, date_from: "2026-12-01", date_to: "2026-12-03",
  matched: [{ line_no: 2, reference: "1263781929", occurred_on: "2026-12-02", amount: rs(48_101), fee: rs(1_250), recorded: rs(48_101), booking_reference: "TRV-AB12CD" }],
  amount_differs: [{ line_no: 3, reference: "1263781930", occurred_on: "2026-12-02", amount: rs(19_000), recorded: rs(20_000), booking_reference: "TRV-EF34GH" }],
  file_only: [{ line_no: 4, reference: "TRVZZ99999999999999999999999999999AB12CD34", occurred_on: "2026-12-03", amount: rs(1_234_567) }],
  not_in_file: [{ booking_reference: "TRV-JK56LM", reference: "1263781999", order_id: "TRVJK56LM1A2B3C4D", received_on: "2026-12-02", amount: rs(46_700) }],
};

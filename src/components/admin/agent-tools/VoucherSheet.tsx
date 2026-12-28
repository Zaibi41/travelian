import { forwardRef } from "react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { formatDay } from "@/lib/admin-search/date-display";

/** A4 at 96 dpi. The preview scales this; the PDF is drawn from it at full size. */
export const SHEET_WIDTH = 794;
export const SHEET_HEIGHT = 1123;

export interface VoucherDraft {
  hotel: string; address: string; hotelPhone: string; confirmation: string; guests: string;
  checkIn: string; checkOut: string; rooms: string; roomType: string; board: string; notes: string;
}
export interface VoucherBrand { name: string; contacts: string[]; logo: string | null }

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-label text-muted-foreground">{label}</p>
      <p className="break-words text-body font-bold text-foreground">{value || "—"}</p>
    </div>
  );
}

export const VoucherSheet = forwardRef<HTMLDivElement, { draft: VoucherDraft; brand: VoucherBrand }>(({ draft, brand }, ref) => {
  const nights = draft.checkIn && draft.checkOut ? differenceInCalendarDays(parseISO(draft.checkOut), parseISO(draft.checkIn)) : 0;
  const guests = draft.guests.split("\n").map(line => line.trim()).filter(Boolean);
  return (
    <div ref={ref} data-testid="voucher-sheet" className="flex flex-col gap-6 bg-card p-12" style={{ width: SHEET_WIDTH, minHeight: SHEET_HEIGHT }}>
      <header className="flex items-start justify-between gap-6 border-b-2 border-primary pb-4">
        <div className="min-w-0">
          {brand.logo && <img src={brand.logo} alt="" className="mb-2 h-12 w-auto max-w-[240px] object-contain object-left" />}
          <p className="break-words text-body font-bold text-foreground">{brand.name}</p>
        </div>
        <div className="min-w-0 max-w-[50%] text-right">
          <p className="font-display text-page-title font-bold text-foreground">HOTEL VOUCHER</p>
          {draft.confirmation && <p className="break-words text-body font-bold text-foreground">Confirmation {draft.confirmation}</p>}
        </div>
      </header>
      <section>
        <p className="break-words text-section font-bold text-foreground">{draft.hotel || "Hotel name"}</p>
        {draft.address && <p className="break-words text-body text-muted-foreground">{draft.address}</p>}
        {draft.hotelPhone && <p className="break-words text-body text-muted-foreground">{draft.hotelPhone}</p>}
      </section>
      <section className="grid grid-cols-3 gap-4 rounded-lg border border-border p-4">
        <Item label="Check-in" value={formatDay(draft.checkIn)} />
        <Item label="Check-out" value={formatDay(draft.checkOut)} />
        <Item label="Nights" value={nights > 0 ? String(nights) : ""} />
        <Item label="Rooms" value={draft.rooms} />
        <Item label="Room type" value={draft.roomType} />
        <Item label="Meals" value={draft.board} />
      </section>
      <section>
        <p className="mb-1 text-label text-muted-foreground">Guests</p>
        {guests.length === 0 ? <p className="text-body text-foreground">—</p> : (
          <ul>{guests.map((guest, index) => <li key={index} className="break-words text-body font-bold text-foreground">{guest}</li>)}</ul>
        )}
      </section>
      {draft.notes.trim() && (
        <section>
          <p className="mb-1 text-label text-muted-foreground">Notes</p>
          <p className="whitespace-pre-wrap break-words text-body text-foreground">{draft.notes}</p>
        </section>
      )}
      <footer className="mt-auto border-t border-border pt-3 text-center">
        <p className="break-words text-label text-muted-foreground">{brand.contacts.join("  ·  ")}</p>
      </footer>
    </div>
  );
});
VoucherSheet.displayName = "VoucherSheet";

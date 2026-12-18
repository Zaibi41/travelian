import { useSearchParams } from "react-router-dom";
import { GroupTicketingSearch } from "@/components/admin/search/GroupTicketingSearch";
import { FlightsBooking } from "@/components/admin/search/FlightsBooking";
import { HotelsSearch } from "@/components/admin/search/HotelsSearch";
import { QuotesPendingCard } from "@/components/admin/search/QuotesPendingCard";
import { SearchProductTabs } from "@/components/admin/ui/search-form";
import { loadAirports } from "@/lib/admin-search/airports";

// Airport suggestions start loading as soon as this page's module loads, so the list is ready
// before anyone reaches the From field (its own chunk; not in the main bundle).
void loadAirports().catch(() => undefined);

const TABS = [
  { id: "flights", label: "Flights" },
  { id: "group-ticketing", label: "Group Ticketing" },
  { id: "hotels", label: "Hotels" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// Search for internal roles (spec 6, mockups search-*). Data: travelian-api-gateway only.
// Agency and customer roles keep the existing search.
/** `showTitle` is false inside the Bookings page, whose New Booking tab already names it. */
export default function InternalSearchPage({ showTitle = true }: { showTitle?: boolean }) {
  const [params] = useSearchParams();
  const requested = params.get("tab");
  const active: TabId = TABS.some(tab => tab.id === requested) ? (requested as TabId) : "flights";

  return (
    // At most 1600px wide, centred (as on the public site), so a large monitor doesn't stretch the rows.
    // Search card, status line, filters and results share these left and right edges.
    <div className="mx-auto flex w-full min-w-0 max-w-[100rem] flex-col gap-section-gap">
      {showTitle && <h1 className="font-display text-page-title font-bold text-foreground">New Booking</h1>}
      <SearchProductTabs active={active} />
      <QuotesPendingCard />
      {active === "flights" ? <FlightsBooking /> : active === "hotels" ? <HotelsSearch /> : <GroupTicketingSearch />}
    </div>
  );
}

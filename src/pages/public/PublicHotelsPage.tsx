import { ProductValuePills, TravelianTrustStrip } from "@/components/public/ProductTrust";
import { SearchPageHero, SearchCard, SearchContent } from "@/components/public/SearchPageShell";
import { ProductTabs } from "@/components/public/ProductTabs";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Star, MapPin, Wifi, UtensilsCrossed, Dumbbell, SlidersHorizontal, X, Map as MapIcon, ArrowUpDown, Waves, Coffee, Hotel } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { WhatsAppIcon } from "@/components/public/WhatsAppIcon";
import { whatsappUrl } from "@/lib/site-config";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { hotelRooms, searchPublicHotels, type PublicHotelSearch } from "@/lib/public-booking";
import { useLocale } from "@/contexts/LocaleContext";
import { addDays } from "date-fns";
import { formatDateOnly } from "@/lib/date-only";
import { agesParam, HotelSearchBar } from "@/components/public/HotelSearchBar";
import { SEO } from "@/components/SEO";
import { cn } from "@/lib/utils";

const amenityFilters = [
  { id: "wifi", label: "Free WiFi", icon: Wifi },
  { id: "pool", label: "Swimming Pool", icon: Waves },
  { id: "breakfast", label: "Breakfast", icon: Coffee },
  { id: "gym", label: "Fitness Center", icon: Dumbbell },
  { id: "restaurant", label: "Restaurant", icon: UtensilsCrossed },
];

/** A hotel from the gateway's website search (gateway#97), as this page lists it. Prices are in Rs. */
interface HotelOffer {
  hotelId: string; name: string; image?: string; starRating: number; city: string; country: string;
  refundable: boolean; amenities: string[]; pricePerNight: number; currency: string; rooms: number;
}

function toOffers(result: PublicHotelSearch): HotelOffer[] {
  return result.hotels.map(hotel => ({
    hotelId: hotel.id, name: hotel.name, image: hotel.images?.[0], starRating: hotel.star_rating ?? 0,
    city: hotel.city || result.destination, country: hotel.country_code || "",
    refundable: hotel.rates.some(rate => rate.cancellation === "free_until"), amenities: [],
    pricePerNight: Math.min(...hotel.rates.map(rate => Math.ceil(rate.per_night.amount_minor / 100))), currency: "Rs", rooms: hotel.rates.length,
  }));
}

/** Phones (#459): how many hotels show before "Show more". */
const PHONE_PAGE = 20;

const sortOptions = [
  { label: "Popular", value: "popular" },
  { label: "Price: Low to High", value: "price-asc" },
  { label: "Price: High to Low", value: "price-desc" },
  { label: "Rating", value: "rating" },
  { label: "Star Rating", value: "stars" },
];

export default function PublicHotelsPage() {
  const [params, setParams] = useSearchParams();
  const { currency } = useLocale();
  const [retry, setRetry] = useState(0);
  const searchValues = useMemo(() => {
    const count = (key: string, fallback: number, min: number) => Math.max(min, Math.min(20, Number(params.get(key)) || fallback));
    const adults = count("adults", 2, 1);
    return {
      location: params.get("location") || "",
      checkIn: params.get("checkIn") || formatDateOnly(addDays(new Date(), 7)),
      checkOut: params.get("checkOut") || formatDateOnly(addDays(new Date(), 10)),
      adults, children: count("children", 0, 0), rooms: Math.min(adults, count("rooms", 1, 1)),
      childAges: (params.get("ages") || "").split(",").filter(Boolean).map(Number).filter(age => Number.isInteger(age) && age >= 0 && age <= 17),
    };
  }, [params]);
  const hasSearch = !!params.get("location");
  const [apiHotels, setApiHotels] = useState<HotelOffer[]>([]);
  const [searchId, setSearchId] = useState("");
  const [apiStatus, setApiStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [apiMessage, setApiMessage] = useState("");
  const [starFilter, setStarFilter] = useState<number[]>([]);
  const [priceRange, setPriceRange] = useState([0, 100000]);
  const priceMaximum = Math.max(100000, ...apiHotels.map(h => Math.ceil(h.pricePerNight / 1000) * 1000));
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [sort, setSort] = useState("popular");
  const [showFilters, setShowFilters] = useState(() => window.innerWidth >= 768);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const [phoneCount, setPhoneCount] = useState(PHONE_PAGE);
  // A new search, filter or sort starts from the top of the list again.
  useEffect(() => { setPhoneCount(PHONE_PAGE); }, [apiHotels, starFilter, selectedAmenities, priceRange, sort]);
  // #458: Filters and sort only once there is something to filter.
  const hasResults = apiStatus === "success" && apiHotels.length > 0;

  const toggleStar = (s: number) => {
    setStarFilter(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  };

  const toggleAmenity = (a: string) => {
    setSelectedAmenities(prev => prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]);
  };

  useEffect(() => {
    if (!hasSearch) { setApiStatus("idle"); setApiHotels([]); return; }
    const controller = new AbortController();
    setApiStatus("loading");
    setApiMessage("");
    if (searchValues.childAges.length < searchValues.children) {
      setApiHotels([]);
      setApiStatus("error");
      setApiMessage("Choose each child's age in Guests & Rooms, then search again.");
      return;
    }
    searchPublicHotels({
      destination: searchValues.location, checkIn: searchValues.checkIn, checkOut: searchValues.checkOut,
      rooms: hotelRooms(searchValues.adults, searchValues.rooms, searchValues.childAges.slice(0, searchValues.children)),
    }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setApiHotels(toOffers(result));
        setSearchId(result.search_id);
        setApiStatus("success");
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setApiHotels([]);
        setApiStatus("error");
        setApiMessage(error instanceof Error && error.message ? error.message : "Hotel rates could not be loaded. Please try again shortly.");
      });
    return () => controller.abort();
  }, [searchValues, hasSearch, retry]);

  const filtered = apiHotels.filter(h => {
    if (starFilter.length > 0 && !starFilter.includes(h.starRating)) return false;
    if (h.pricePerNight < priceRange[0] || (priceRange[1] < 100000 && h.pricePerNight > priceRange[1])) return false;
    if (selectedAmenities.length > 0) {
      const hotelAmenities = h.amenities.map(a => a.toLowerCase());
      if (!selectedAmenities.every(sa => hotelAmenities.some(ha => ha.includes(sa)))) return false;
    }
    return true;
  });

  if (sort === "price-asc") filtered.sort((a, b) => a.pricePerNight - b.pricePerNight);
  else if (sort === "price-desc") filtered.sort((a, b) => b.pricePerNight - a.pricePerNight);
  else if (sort === "stars" || sort === "rating") filtered.sort((a, b) => b.starRating - a.starRating);

  const activeFilterCount = starFilter.length + selectedAmenities.length + (priceRange[0] > 0 || priceRange[1] < 100000 ? 1 : 0);

  return (
    <div>
      <SEO breadcrumbs={[{ name: "Hotels", path: "/hotels-search" }]}
        title={searchValues.location ? `Hotels in ${searchValues.location} | Travelian` : "Find Hotels & Stays | Travelian"}
        description={searchValues.location
          ? `Compare hotel rates and availability in ${searchValues.location} with Travelian booking support.`
          : "Search and compare hotel stays in Makkah, Madinah, Dubai, Istanbul and worldwide with Travelian."}
      />
      <SearchPageHero title={<><span className="text-[length:min(1.25rem,5vw)] sm:hidden">Handpicked Hotels, Better Rates</span><span className="hidden sm:inline">Handpicked Hotels at Better Rates</span></>} support={<ProductValuePills product="hotels" />}>
        <SearchCard>
          <ProductTabs active="hotels" />
          <SearchContent>
          <HotelSearchBar initialValues={searchValues} loading={apiStatus === "loading"} onSearch={values => {
            const next = new URLSearchParams({ location: values.location, checkIn: values.checkIn, checkOut: values.checkOut, adults: String(values.adults), children: String(values.children), rooms: String(values.rooms), currency });
            if (values.children > 0) next.set("ages", agesParam(values));
            setParams(next);
            setRetry(value => value + 1);
          }} />
          </SearchContent>
        </SearchCard>
      </SearchPageHero>
      <TravelianTrustStrip />

      <div className="travelian-container py-6">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2">
            {hasResults && <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
              className="h-11 gap-2 lg:h-9"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filters
              {activeFilterCount > 0 && (
                <Badge className="bg-primary text-primary-foreground h-5 w-5 p-0 flex items-center justify-center rounded-full text-xs">
                  {activeFilterCount}
                </Badge>
              )}
            </Button>}
            <span className="text-sm text-muted-foreground">
              {apiStatus === "loading" ? "Searching hotel rates…" : hasSearch ? `${filtered.length} properties found` : "Find your next stay"}
            </span>
          </div>
          {hasResults && <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 text-sm">
              <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
              <select
                aria-label="Sort hotels" className="rounded-md border border-input bg-card px-2 py-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={sort}
                onChange={e => setSort(e.target.value)}
              >
                {sortOptions.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            {/* #459: on phones WhatsApp sits here, so no floating button covers a hotel card. */}
            <a data-phone-whatsapp href={whatsappUrl("Assalam o Alaikum Travelian, I need help with a booking.")} target="_blank" rel="noreferrer"
              aria-label="Chat with Travelian on WhatsApp"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-whatsapp text-whatsapp-foreground transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none md:hidden">
              <WhatsAppIcon className="h-5 w-5" />
            </a>

          </div>}
        </div>

        <div className="flex flex-col gap-6 md:flex-row">
          {/* Sidebar Filters */}
          {showFilters && hasResults && (
            <aside className="grid w-full shrink-0 gap-4 sm:grid-cols-2 md:block md:w-56 md:space-y-4">
              {/* Price Range */}
              <div className="bg-card rounded-xl border border-border/70 p-5 shadow-card">
                <h3 className="font-semibold text-foreground text-sm mb-4">Price per night</h3>
                <Slider
                  value={priceRange}
                  onValueChange={setPriceRange}
                  min={0}
                  max={priceMaximum}
                  step={100}
                  className="mb-3"
                />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Rs {priceRange[0].toLocaleString()}</span>
                  <span>Rs {priceRange[1].toLocaleString()}{priceRange[1] >= 100000 ? "+" : ""}</span>
                </div>
              </div>

              {/* Star Rating */}
              <div className="bg-card rounded-xl border border-border/70 p-5 shadow-card">
                <h3 className="font-semibold text-foreground text-sm mb-3">Star Rating</h3>
                <div className="space-y-2">
                  {[5, 4, 3, 2, 1].map(s => (
                    <label key={s} className="flex items-center gap-2 cursor-pointer group">
                      <Checkbox
                        aria-label={`${s} star hotels`}
                        checked={starFilter.includes(s)}
                        onCheckedChange={() => toggleStar(s)}
                      />
                      <div className="flex items-center gap-0.5">
                        {Array.from({ length: s }).map((_, i) => (
                          <Star key={i} className="h-3.5 w-3.5 fill-gold text-gold" />
                        ))}
                      </div>
                      <span className="text-xs text-muted-foreground group-hover:text-foreground">{s} Star</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Guest Rating */}
              <div className="bg-card rounded-xl border border-border/70 p-5 shadow-card">
                <h3 className="font-semibold text-foreground text-sm mb-3">Guest Rating</h3>
                <div className="space-y-2">
                  {[
                    { label: "Exceptional", min: 9 },
                    { label: "Very Good", min: 8 },
                    { label: "Good", min: 7 },
                    { label: "Pleasant", min: 6 },
                  ].map(r => (
                    <label key={r.label} className="flex items-center gap-2 cursor-pointer">
                      <Checkbox />
                      <span className="text-xs text-muted-foreground">{r.label} ({r.min}+)</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Amenities: only when the results carry amenities (the hotel search doesn't return them yet). */}
              {apiHotels.some(hotel => hotel.amenities.length > 0) && <div className="bg-card rounded-xl border border-border/70 p-5 shadow-card">
                <h3 className="font-semibold text-foreground text-sm mb-3">Amenities</h3>
                <div className="space-y-2">
                  {amenityFilters.map(a => (
                    <label key={a.id} className="flex items-center gap-2 cursor-pointer group">
                      <Checkbox
                        aria-label={a.label}
                        checked={selectedAmenities.includes(a.id)}
                        onCheckedChange={() => toggleAmenity(a.id)}
                      />
                      <a.icon className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-xs text-muted-foreground group-hover:text-foreground">{a.label}</span>
                    </label>
                  ))}
                </div>
              </div>}

              {/* Property Type */}
              <div className="bg-card rounded-xl border border-border/70 p-5 shadow-card">
                <h3 className="font-semibold text-foreground text-sm mb-3">Property Type</h3>
                <div className="space-y-2">
                  {["Hotels", "Resorts", "Apartments", "Villas", "Hostels"].map(t => (
                    <label key={t} className="flex items-center gap-2 cursor-pointer">
                      <Checkbox />
                      <span className="text-xs text-muted-foreground">{t}</span>
                    </label>
                  ))}
                </div>
              </div>
            </aside>
          )}

          {/* Results */}
          <div className="flex-1 min-w-0">
            {apiStatus === "idle" && (
              <Card role="status" className="rounded-xl border-border/70 shadow-card"><CardContent className="px-5 py-10 text-center"><Hotel className="mx-auto mb-3 h-8 w-8 text-primary" aria-hidden="true" /><h2 className="text-lg font-semibold">Find your next stay</h2><p className="mt-2 text-sm text-muted-foreground">Search a destination to see available hotels.</p></CardContent></Card>
            )}
            {apiStatus === "error" && (
              <div role="alert" className="mb-4 rounded-xl border border-warning/20 bg-warning/5 px-4 py-3 text-sm text-warning">
                {apiMessage} <Button variant="outline" size="sm" className="ml-2" onClick={() => setRetry(value => value + 1)}>Try again</Button>
              </div>
            )}

            {apiStatus === "loading" && (
              <div role="status" aria-label="Searching hotel rates" className="space-y-4">
                <span className="sr-only">Searching hotel rates</span>
                {[0, 1, 2].map(index => <Card key={index} aria-hidden="true" className="overflow-hidden rounded-xl border-border/70 shadow-card"><CardContent className="flex gap-4 p-4"><div className="h-36 w-1/3 animate-pulse rounded-lg bg-muted" /><div className="flex-1 space-y-3 py-2"><div className="h-5 w-3/4 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /><div className="h-4 w-2/3 animate-pulse rounded bg-muted" /></div></CardContent></Card>)}
              </div>
            )}

            {/* Active Filters */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-2 mb-4">
                {starFilter.map(s => (
                  <Badge key={s} variant="secondary" className="gap-1 text-xs cursor-pointer" onClick={() => toggleStar(s)}>
                    {s} Star <X className="h-3 w-3" />
                  </Badge>
                ))}
                {selectedAmenities.map(a => (
                  <Badge key={a} variant="secondary" className="gap-1 text-xs cursor-pointer capitalize" onClick={() => toggleAmenity(a)}>
                    {a} <X className="h-3 w-3" />
                  </Badge>
                ))}
                <Button variant="ghost" size="sm" className="text-xs text-primary hover:underline" onClick={() => { setStarFilter([]); setSelectedAmenities([]); setPriceRange([0, 100000]); }}>
                  Clear all
                </Button>
              </div>
            )}

            {apiStatus === "success" && (
              <div className="space-y-4">
                {filtered.map((hotel, index) => {
                  const photo = hotel.image && !failedImages.includes(hotel.hotelId) ? hotel.image : undefined;
                  return (
                  <Card key={hotel.hotelId} className={cn("overflow-hidden rounded-xl border-border/70 shadow-card transition-shadow hover:shadow-md", index >= phoneCount && "max-md:hidden")}>
                    <div className="grid md:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_190px]">
                      <Link to={`/hotel/${encodeURIComponent(hotel.hotelId)}?search=${encodeURIComponent(searchId)}`} aria-label={`View ${hotel.name}`} className={cn("flex items-center justify-center overflow-hidden bg-muted md:h-auto md:min-h-48", photo ? "h-36" : "h-16")}>
                        {photo ? <img src={photo} alt={hotel.name} className="h-full w-full object-cover" loading="lazy" onError={() => setFailedImages(current => [...current, hotel.hotelId])} /> : <Hotel className="h-8 w-8 text-muted-foreground md:h-12 md:w-12" />}
                      </Link>
                      <div className="min-w-0 p-3 md:p-4">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link to={`/hotel/${encodeURIComponent(hotel.hotelId)}?search=${encodeURIComponent(searchId)}`} className="min-w-0 max-w-full"><h2 className="break-words text-base font-bold text-foreground">{hotel.name}</h2></Link>
                          <div className="flex shrink-0 gap-0.5" aria-label={`${hotel.starRating} stars`}>{Array.from({ length: Math.max(0, Math.min(5, hotel.starRating)) }).map((_, i) => <Star key={i} className="h-3.5 w-3.5 fill-gold text-gold" />)}</div>
                        </div>
                        <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{hotel.city}, {hotel.country}</span></p>
                        {hotel.refundable && <p className="mt-3 text-xs font-semibold text-success">Refundable rate available</p>}
                        <div className="mt-3 grid gap-x-3 gap-y-2 empty:hidden sm:grid-cols-2">{hotel.amenities.slice(0, 6).map(amenity => <span key={amenity} className="truncate text-xs text-muted-foreground">{amenity}</span>)}</div>
                      </div>
                      <div className="flex items-end justify-between gap-3 border-t p-3 md:col-span-2 md:p-4 xl:col-span-1 xl:flex-col xl:justify-center xl:border-l xl:border-t-0 xl:text-right">
                        <div className="min-w-0"><p className="text-xs text-muted-foreground">Per night</p><p className="break-words text-xl font-bold text-foreground">{hotel.currency} {hotel.pricePerNight.toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">{hotel.rooms} room option{hotel.rooms === 1 ? "" : "s"}</p></div>
                        <Button asChild size="sm" className="shrink-0"><Link to={`/hotel/${encodeURIComponent(hotel.hotelId)}?search=${encodeURIComponent(searchId)}`}>Select Room</Link></Button>
                      </div>
                    </div>
                  </Card>
                  );
                })}
                {filtered.length > phoneCount && <Button type="button" variant="outline" className="h-11 w-full md:hidden" onClick={() => setPhoneCount(count => count + PHONE_PAGE)}>
                  Show more hotels ({filtered.length - phoneCount} left)
                </Button>}
              </div>
            )}

            {apiStatus === "success" && filtered.length === 0 && (
              <div role="status" className="rounded-xl border border-border/70 bg-card px-5 py-10 text-center shadow-card">
                <MapIcon className="mx-auto mb-4 h-14 w-14 text-muted-foreground" />
                <h3 className="text-lg font-semibold text-foreground mb-2">No properties found</h3>
                <p className="text-sm text-muted-foreground mb-4">No hotel rates returned. Try another city or date.</p>
                <Button variant="outline" onClick={() => { setStarFilter([]); setSelectedAmenities([]); setPriceRange([0, 100000]); }}>
                  Clear All Filters
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* FAQ */}
        <section className="max-w-3xl mx-auto mt-14">
          <h2 className="text-lg font-bold text-foreground mb-4 text-center">Hotel Booking FAQs</h2>
          <Accordion type="single" collapsible>
            {[
              { q: "Can I cancel my hotel booking?", a: "Cancellation terms depend on the selected rate. Confirm the supplier terms before booking." },
              { q: "When am I charged?", a: "Either at booking or at the property, depending on the rate selected." },
              { q: "Are taxes included?", a: "Prices shown include applicable taxes unless noted otherwise." },
            ].map((f, i) => (
              <AccordionItem key={i} value={`f-${i}`}>
                <AccordionTrigger className="text-left">{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </div>
    </div>
  );
}





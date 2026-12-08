import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { BedDouble, Hotel, MapPin, Star, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SEO } from "@/components/SEO";
import { cancellationText } from "@/lib/admin-search/hotels";
import { getPublicHotel, hotelRupees, PublicBookingError, type PublicHotelDetail } from "@/lib/public-booking";

const day = (iso: string) => format(parseISO(iso), "EEE, d MMM yyyy");
const SEO_TEXT = { title: "Hotel rooms | Travelian", description: "Hotel rooms and prices from your Travelian search." };

/** One hotel from the website's hotel search (gateway#97): its rooms in Rs; Select room opens the hotel checkout. */
export default function HotelDetailPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const searchId = params.get("search") || "";
  const [hotel, setHotel] = useState<PublicHotelDetail | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!searchId) { setError("This hotel page needs a current search. Search again to see its rooms."); return; }
    const controller = new AbortController();
    setError("");
    setHotel(null);
    getPublicHotel(searchId, id, controller.signal)
      .then(result => { if (!controller.signal.aborted) setHotel(result); })
      .catch(problem => {
        if (controller.signal.aborted) return;
        setError(problem instanceof PublicBookingError ? problem.message : "The hotel's rooms couldn't be loaded. Please try again.");
      });
    return () => controller.abort();
  }, [id, searchId, retry]);

  if (error) {
    return (
      <div className="flex min-h-[65vh] items-center justify-center bg-muted/20 px-4 py-16">
        <SEO {...SEO_TEXT} noIndex />
        <Card className="w-full max-w-lg border-0 shadow-card">
          <CardContent className="p-10 text-center">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-accent"><Hotel className="h-7 w-7 text-primary" aria-hidden="true" /></div>
            <h1 className="text-2xl font-bold text-foreground">Rooms not available</h1>
            <p role="alert" className="mt-2 text-sm text-muted-foreground">{error}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {searchId && <Button variant="outline" className="rounded-xl" onClick={() => setRetry(value => value + 1)}>Try again</Button>}
              <Button asChild className="rounded-xl"><Link to="/hotels-search">Search Hotels</Link></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!hotel) {
    return (
      <div role="status" aria-label="Loading the hotel's rooms" className="travelian-container space-y-4 py-8">
        <SEO {...SEO_TEXT} noIndex />
        <div className="h-8 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
        {[0, 1, 2].map(index => <div key={index} className="h-28 animate-pulse rounded-xl bg-muted" />)}
      </div>
    );
  }

  const guests = hotel.rooms.reduce((sum, room) => sum + room.adults + room.children_ages.length, 0);
  return (
    <div className="travelian-container py-6 md:py-8">
      <SEO title={`${hotel.name} | Travelian`} description={`Rooms and prices at ${hotel.name}${hotel.city ? `, ${hotel.city}` : ""}.`} noIndex />
      <Button variant="link" className="h-auto px-0 text-sm" onClick={() => navigate(-1)}>← Back to hotels</Button>
      <header className="mt-2 min-w-0">
        <h1 className="break-words text-2xl font-bold text-foreground md:text-3xl">{hotel.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {!!hotel.star_rating && <span className="flex items-center gap-0.5" aria-label={`${hotel.star_rating} stars`}>{Array.from({ length: Math.min(5, hotel.star_rating) }, (_, i) => <Star key={i} className="h-4 w-4 fill-gold text-gold" aria-hidden="true" />)}</span>}
          {(hotel.address || hotel.city) && <span className="flex min-w-0 items-center gap-1"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="break-words">{[hotel.address, hotel.city].filter(Boolean).join(", ")}</span></span>}
        </div>
        <p className="mt-2 text-sm text-foreground">
          {day(hotel.check_in)} – {day(hotel.check_out)} · {guests} guest{guests === 1 ? "" : "s"}, {hotel.rooms.length} room{hotel.rooms.length === 1 ? "" : "s"}
        </p>
      </header>

      <HotelPhotos name={hotel.name} images={hotel.images ?? []} />

      <h2 className="mt-6 text-lg font-bold text-foreground">Choose your room</h2>
      <p className="text-sm text-muted-foreground">Prices are for the whole stay: all rooms, all guests.</p>
      <ul className="mt-4 space-y-3">
        {hotel.rates.map(rate => (
          <li key={rate.id}>
            <Card className="rounded-xl border-border/70 shadow-card">
              <CardContent className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0 space-y-1.5">
                  <h3 className="flex min-w-0 items-start gap-2 font-semibold text-foreground"><BedDouble className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span className="break-words">{rate.room_type}</span></h3>
                  <p className="flex items-center gap-2 text-sm text-muted-foreground"><Utensils className="h-4 w-4 shrink-0" aria-hidden="true" />{rate.board}</p>
                  <p className={`text-sm font-medium ${rate.cancellation === "free_until" ? "text-success" : "text-muted-foreground"}`}>{cancellationText(rate)}</p>
                </div>
                <div className="flex items-end justify-between gap-4 border-t pt-3 md:flex-col md:items-end md:border-0 md:pt-0 md:text-right">
                  <div>
                    <p className="text-xl font-bold text-foreground">{hotelRupees(rate.total)}</p>
                    <p className="text-xs text-muted-foreground">{hotelRupees(rate.per_night)} per night · {rate.nights} night{rate.nights === 1 ? "" : "s"}</p>
                  </div>
                  <Button asChild className="min-h-11 shrink-0 rounded-xl" aria-label={`Select ${rate.room_type}, ${rate.board}`}>
                    <Link to={`/booking/hotel?search=${encodeURIComponent(searchId)}&rate=${encodeURIComponent(rate.id)}&hotel=${encodeURIComponent(hotel.id)}`}>Select room</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The hotel's photos (gateway#97, from the supplier): one large, the rest as thumbnails to pick from. Photos that fail
 *  to load are skipped; with none left the gallery isn't shown. */
function HotelPhotos({ name, images }: { name: string; images: string[] }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [chosen, setChosen] = useState(0);
  const photos = images.filter(url => !failed.includes(url));
  if (photos.length === 0) return null;
  const main = photos[Math.min(chosen, photos.length - 1)];
  const skip = (url: string) => setFailed(current => [...current, url]);
  return (
    <section aria-label={`Photos of ${name}`} className="mt-5 grid gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="aspect-[16/10] overflow-hidden rounded-xl bg-muted md:aspect-auto md:h-80 lg:h-96">
        <img src={main} alt={`${name}, photo ${photos.indexOf(main) + 1} of ${photos.length}`} className="h-full w-full object-cover" onError={() => skip(main)} />
      </div>
      {photos.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1 md:grid md:max-h-80 md:grid-cols-2 md:content-start md:overflow-y-auto md:pb-0 lg:max-h-96">
          {photos.slice(0, 8).map((url, index) => (
            <li key={url} className="shrink-0">
              <button type="button" onClick={() => setChosen(index)} aria-label={`Show photo ${index + 1}`} aria-pressed={url === main}
                className={`block h-16 w-24 overflow-hidden rounded-lg bg-muted transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none md:aspect-[16/10] md:h-auto md:w-full ${url === main ? "ring-2 ring-primary" : "opacity-80 hover:opacity-100"}`}>
                <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => skip(url)} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

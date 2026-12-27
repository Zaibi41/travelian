import { Link } from "react-router-dom";

const LINK = "inline-flex min-h-11 items-center rounded px-1 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** #464/#465: a way out of the account pages for someone who is stuck. */
export function AuthHelpLinks({ findBooking = false }: { findBooking?: boolean }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 text-sm">
      {findBooking && <Link to="/find-booking" className={LINK}>Find my booking</Link>}
      <Link to="/contact" className={LINK}>Contact us</Link>
    </div>
  );
}

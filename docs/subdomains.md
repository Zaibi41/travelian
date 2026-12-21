# Three addresses (issue #384)

One build, one S3 bucket and CloudFront serve three addresses: `travelian.pk` (public site and the customer's own area `/admin/customer`), `b2b.travelian.pk` (agencies) and `admin.travelian.pk` (the Travelian team). Code: `src/lib/portal.ts`, `src/lib/portal-history.ts`, `src/components/PortalGate.tsx`.

- On b2b and admin the address bar has no `/admin`: `admin.travelian.pk/bookings`, root `/` is the dashboard. Inside the app the routes stay `/admin/...`; the history wrapper translates both ways.
- Old `/admin/...` links show "Page not found" on b2b and admin, and on travelian.pk (except `/admin/customer`). `/admin` itself on travelian.pk hands a signed-in staff or agency user to their own address (sign-in lands there).
- A role signed in on the wrong subdomain is moved (agency roles to b2b, internal roles to admin, customer to travelian.pk).
- One sign-in serves all three addresses: the session is kept in cookies on the public domain (`Domain=travelian.pk`, Secure, SameSite=Lax, 30 days), so signing out anywhere signs out everywhere. Any travelian.pk subdomain can read these cookies, so do not point a subdomain at anything untrusted. The gateway does not receive them: it is called cross-origin with the bearer token. Without the hosts set, the session stays in localStorage.

## Turning it on
It is off until `.env.production` has all three (the code does nothing, and local development keeps every page on every address, when any is empty):

```
VITE_PUBLIC_HOST=travelian.pk
VITE_B2B_HOST=b2b.travelian.pk
VITE_ADMIN_HOST=admin.travelian.pk
```

Do this only after: ACM certificate (us-east-1) for both subdomains; both names added to CloudFront distribution E2CTXNUWHCTZ62; DNS records for `b2b` and `admin` to that distribution; Cognito callback URLs `https://b2b.travelian.pk/auth/callback` and `https://admin.travelian.pk/auth/callback`, and sign-out URLs `https://b2b.travelian.pk/` and `https://admin.travelian.pk/` (sign-out returns to the root); both origins in the gateway's `CORS_ALLOWED_ORIGINS` (and the uploads bucket CORS if admin uploads go to it). Otherwise travelian.pk would stop serving `/admin/...`.

Local check: `VITE_PUBLIC_HOST=localhost VITE_B2B_HOST=b2b.localhost VITE_ADMIN_HOST=admin.localhost npx vite --port 8123`, then open `http://admin.localhost:8123/`. (An agency/staff role on the wrong subdomain redirects without the dev port, so that one only works with real hosts.)

Known limits: `robots.txt` is one file for all hosts (admin and b2b pages carry `noindex` on the page itself; a CloudFront function can serve a `Disallow: /` robots.txt on those two hosts); the prerender guard reads the hosts from `.env.production`.

**New site address checklist:** every new site address (a new subdomain or domain) must also be added to the assets bucket CORS allowed origins (method POST), otherwise image uploads (profile picture, logos, payment proofs, receipts) fail with "the storage server couldn't be reached". Currently allowed: travelian.pk, b2b and admin.

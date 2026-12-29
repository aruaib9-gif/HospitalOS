# HospitalOS

A multi-tenant hospital information system and EMR for Nigerian healthcare facilities: outpatient
flow (reception, triage, doctor queue, consultation), patient records, laboratory, radiology,
pharmacy and stock, billing and cashiering, workforce rostering and credentialing, a smart queue with
waiting screens, a patient portal, and a platform console for onboarding facilities and subscriptions.

**Stack:** [Next.js](https://nextjs.org) 16 (App Router, React 19, plain JavaScript), Next.js route
handlers for the API, [MongoDB](https://www.mongodb.com) for data and file storage (GridFS),
Tailwind CSS + shadcn/ui, TanStack Query on the client.

## Run locally

Requires Node.js 20.9+ and a MongoDB server (local `mongod`, Docker, or MongoDB Atlas).

```bash
npm install
cp .env.example .env.local     # set MONGODB_URI (and AUTH_SECRET for production)
npm run db:indexes             # optional, creates the recommended indexes
npm run dev                    # http://localhost:3000
npm test                       # rules for the queue, booking, bills, portal and results
```

The **first account to sign in** becomes the platform super admin, who then creates facilities
and invites their administrators. Without an email sender (Resend or SMTP), verification codes, reset links and
invitations are printed to the dev server's log.

## Build and run in production

```bash
npm run build
npm start
```

Set `MONGODB_URI`, `AUTH_SECRET` (`openssl rand -base64 48`), `APP_URL` and email: `RESEND_API_KEY` + `MAIL_FROM` (a domain verified in Resend), or SMTP settings.
See `.env.example` for everything that can be configured. In production the server refuses to
start without `MONGODB_URI`, a 32+ character `AUTH_SECRET` and `APP_URL`, and creates its MongoDB
indexes at start-up (`src/instrumentation.js`).

**Docker:** `docker build -t hospitalos .` then `docker run -p 3000:3000 --env-file .env.production hospitalos`.
The image runs the standalone Next.js server as a non-root user.

**Behind a proxy / load balancer:** serve over HTTPS (session cookies are `Secure` in production),
forward `X-Forwarded-For` and `Host`, and point health checks at `GET /api/health` (pings MongoDB).

**Google sign-in:** set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google Cloud OAuth
client (type *Web application*) whose authorised redirect URI is `<APP_URL>/api/auth/google/callback`.
A Google sign-in links to an existing account with the same (verified) email. Accounts created with
Google have no password until the person sets one through *Forgot password*.

**Text-message MFA:** set `SMS_PROVIDER=termii` (with `TERMII_API_KEY`, `TERMII_SENDER_ID`) or
`SMS_PROVIDER=twilio` (with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`). Without one,
the option is hidden in production. Authenticator apps remain the stronger choice.

**Patient payments:** set `PAYSTACK_SECRET_KEY`, or `FLUTTERWAVE_SECRET_KEY` with `FLUTTERWAVE_WEBHOOK_HASH`. A gateway
without its keys is not offered. Webhook addresses: `<APP_URL>/api/public-routes/paystack-webhook` and
`<APP_URL>/api/public-routes/flutterwave-webhook`. Under *Online payments* the
hospital administrator picks a bank and types the account number; the bank's own name for the account is shown, and on
confirmation a Paystack subaccount is created for the hospital. Changing the account updates that same subaccount, needs a
sign-in from the last 15 minutes, is audited and is emailed to every administrator. Only the last 4 digits are kept.
`PAYSTACK_PLATFORM_PERCENT` is HospitalOS's share of each patient payment (default 0). It is applied when an account is
connected or changed. A Flutterwave subaccount ID is still typed in by hand.

**Subscriptions:** hospitals pay for their plan with Paystack under *Subscription*, using the same key and webhook. The price
is worked out in `src/lib/hospital/subscriptionQuote.js` for both the page and the charge. Renewal is not automatic.

**Scheduled jobs:** set `CRON_SECRET`. `vercel.json` runs the daily portal job. The five-minute reminder job is started
by ordinary traffic; point an outside scheduler at `GET /api/cron/portal-tick` with `Authorization: Bearer <CRON_SECRET>`
to cover quiet hours. On other hosts, schedule `GET /api/cron/portal-daily` once a day as well.

**Upgrading from roster units:** units are now part of departments. Run `npm run migrate:departments` to see what would
change, then `npm run migrate:departments -- --apply`. It is safe to run again. Until it has run, existing rosters do
not show their old units.

**MongoDB Atlas:** add the app servers' IP addresses under *Network Access*, and use a database
user limited to the app's database.

**Built in:** rate limits on sign-in, sign-up, reset and MFA endpoints and on the API (stored in
MongoDB, so they hold across instances), staff lockout after repeated failed sign-ins, same-origin
checks on every state-changing request, security headers (HSTS in production), and TTL clean-up
of expired codes.

## How the pieces fit

| Path | What it is |
| --- | --- |
| `src/app/(app)/**/page.jsx` | Signed-in pages. `src/app/(app)/layout.jsx` sends signed-out visitors to `/login` and renders the app shell. |
| `src/app/(portal)/portal/**` | The patient portal (`/portal`). |
| `src/app/(public)/*` | Pages opened without signing in: ticket (`/j`), waiting screen (`/display`), document check (`/verify`), portal activation. |
| `src/app/(auth)/*` | Sign in, create account, forgot / reset password, two-factor setup (`/mfa`). |
| `src/app/api/hospital/[module]/[action]/route.js` | The hospital API: `POST /api/hospital/<module>/<action>` with `{ "data": … }` runs one action. |
| `src/server/hospital/*.js` | Business logic. Each `export const x = defineAction(...)` is an API action. |
| `src/server/portal/*.js` | The same for the patient portal and the staff desks that answer patients. Clients are in `src/lib/portal/`. |
| `src/server/jobs.js`, `src/app/api/cron/*` | Scheduled work. |
| `docs/*.md` | How the queue and the portal decide things. |
| `src/lib/hospital/<module>.js` | Generated browser clients for those actions (`npm run gen:clients`). Other files there are shared reference data, formatting and React Query hooks. |
| `src/server/action.js` | `defineAction`, the `requireUser` middleware, input validation and error responses. |
| `src/server/db/store.js` | Entity store over MongoDB: `db.Patient.filter(query, { sort, limit })`, `get`, `create`, `update`, `count`, … One collection per entity. |
| `src/server/auth/*`, `src/app/api/auth/[action]/route.js` | Accounts: email + password, email verification codes, password reset links, Google sign-in (OAuth + PKCE), MFA by authenticator app (TOTP) or text message (Termii/Twilio), JWT session cookie. |
| `src/app/api/files/*`, `src/server/files.js` | Private uploads in GridFS, opened through short-lived signed URLs. |
| `src/app/api/public-routes/*` | Endpoints for other systems: Paystack, Flutterwave and payment-link webhooks (verified), DICOM worklist / PACS bridge, DICOM viewer launch. |

### Calling the API from a page

```jsx
import { useMutation } from "@tanstack/react-query";
import { useAction } from "@/lib/rpc";
import { createPatient } from "@/lib/hospital/patients";

const create = useAction(createPatient);
const mutation = useMutation({ mutationFn: (form) => create({ data: form }) });
```

### Adding an action

1. Export it from a module in `src/server/hospital/`:

   ```js
   export const archivePatient = defineAction({ method: "POST" })
     .middleware([requireUser])
     .validator(z.object({ patientId: z.string().max(64) }))
     .handler(async ({ data, context }) => {
       const { staff } = await authorize(context.db, context.user, { action: "patient.update" });
       // ...check the record belongs to staff.tenant_id before touching it
     });
   ```

2. Run `npm run gen:clients` and import it from `@/lib/hospital/<module>` in the browser.

Every action is a public HTTP endpoint: require a user, validate input with zod, and check the
caller may touch the records involved (tenant, branch, role) before reading or writing them.

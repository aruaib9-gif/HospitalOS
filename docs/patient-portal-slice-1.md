# Patient portal, slice 1: profile, consent, appointments, live journey

Rules: `src/lib/hospital/bookingCore.js` (pure, `node --test tests/booking.test.mjs`). Server code is in `src/server/portal/`. Slots, holds, waitlist: `booking.js` and `holds.js`. Patient calls: `portalBooking.js`, `portalVisit.js`, `portalProfile.js`. Staff calls: `portalReview.js`. Messages: `message.js`. Every five minutes: `portalTick.js`. Once a day: `portalDaily.js`.

## Rules worth knowing

- **Slots.** A booking is written first, then the session is read back; the earliest row wins (`lostSlot`). Reception bookings use their own older check, so a desk booking and an online booking in the same instant can still collide.
- **Holds** (`held`): waiting for a deposit, or offered to a waitlisted patient. An expired hold stops blocking the slot at once. The five-minute check then tidies it and offers the slot on, so an offer can start up to five minutes late.
- **Deposit.** Counts verified money on the hospital account. The same money cannot support two bookings.
- **HMO rule.** Checks that an HMO name and member number are on record. It does not ask the HMO.
- **Check-in** opens 60 minutes before and closes 60 minutes after, and needs the entrance code. The code proves only that someone has it: a photo of it works from home until it is replaced.
- **Journey.** Uses the same rows and `patientView` as the ticket page and staff board, refreshed every 10 seconds, or every 4 while a payment is open.
- **Messages.** All go through `sendToPatient`: preference, then the first connected channel of WhatsApp, SMS, email, else portal only. Marketing needs an explicit yes. Text providers plug into `TEXT_SENDERS`.
- **Submissions** never touch the record. Accepting an allergy (needs `emr.write`) creates it.
- **Consents** are only ever added, never edited. Changing a text in `consentText.js` needs a new version, which asks patients again.
- **Parents of teenagers** do not see confidential clinics, today's visit there, or messages about them (slice 0 list).

## Not as in the brief

| Brief | Now | Why |
|---|---|---|
| Change phone with OTP | Built but closed; patients are sent to reception | No SMS provider |
| SMS and WhatsApp | Skipped, email or portal used | No provider |
| Change email | Through reception | The sign-in email is fixed |
| NIN on the profile | Not shown | The patient record has no NIN field |
| Journey under 3 s on 3G | Not measured | |

## Scheduled work

- The five-minute job is started by ordinary traffic (`src/server/jobs.js`), one instance at a time. When nobody uses the app it does not run. An outside scheduler calling `/api/cron/portal-tick` covers quiet hours.
- The daily job is `/api/cron/portal-daily`, run by the Vercel cron in `vercel.json` at 06:00 Lagos time.
- Both need `Authorization: Bearer <CRON_SECRET>` and refuse every call when `CRON_SECRET` is not set.

## Capacity

Not load tested. Do so before a wide launch.

# Patient portal, slice 0: identity, activation, sign-in, proxies

Rules: `src/lib/portal/portalCore.js` (pure, tested with `node --test tests/portal.test.mjs`). Server code is in `src/server/portal/`. Gates: `portal.js`. Activation: `portalActivate.js`. Patient calls: `portalPatient.js`. Reception: `portalStaff.js`. Later slices must start every call with `loadPortal`, name a person only through `requirePerson`, and audit with `auditPortal`.

## How access is decided

1. `requireUser` checks the session cookie (email and password, or Google, plus the second step when it is on).
2. `portalSession` checks the portal's own row for that sign-in, keyed on a hash of the session id: 10 quiet minutes ends it, and an ended row never works again. A token first used here must be under 10 minutes old.
3. `loadPortal` lists the people this account may see: its own links and live proxies. This is remembered for at most 15 seconds, so a stopped proxy is out within that time.
4. `requirePerson` answers "Record not found" for anyone else and audits the attempt.
5. `shapeRecord` removes what this person may not see, on the server.

## Activation

- Reception checks identity and issues a 10-character code (about 49 bits). Only its fingerprint is stored. It works once, for 72 hours, with the patient's date of birth.
- 5 wrong dates of birth lock the code. 10 failures a day stop the account, 50 stop the connection. Every refusal reads the same.
- A new code for a patient who already has an account is the lost sign-in route. The old sign-in loses the hospital, both are told, and private tests hide for 24 hours.
- Pre-registration (off by default) creates a request with no patient record. Staff see possible duplicates before opening or matching a record.

## Proxies

| Type | Added by | Ends |
|---|---|---|
| Parent or guardian | Staff | By the 18th birthday. Full access falls to appointments and bills at 16 unless the young person agrees in person |
| Caregiver | The patient online, or staff | Chosen date |
| Legal authority | Records officer or medical director, with document | Chosen date. Only staff can end it |

From age 13, a parent never sees anything on the confidential list, whatever their scope. Bills keep their total with one line, "Health services". Until the hospital saves its list under Portal rules, everything counts as confidential for that age group. Clinics added later must be ticked by hand.

A visit is matched to a confidential clinic by its appointment or its department name. A visit started with free text that names no clinic is not recognised.

## Different from the brief

| Brief | Now | Why |
|---|---|---|
| Self-service activation from home | Not built | Needs an OTP to the phone on the record; no SMS provider is connected |
| Phone number sign-in, SMS or WhatsApp OTP, OTP spend limits | Not built | Same |
| Account picker for a shared phone | Not needed yet | Sign-in is by personal email, one account per person |
| Passkeys, quick unlock, 30-day device | Not built | Not offered by the app's sign-in |
| Step-up | Full sign-in in the last 10 minutes | Used for private tests, sharing and stopping access, and closing the account |
| Changing email or phone in the portal | Through reception, with a new code | The sign-in email is fixed |
| Notice to the old phone number | Email to the old sign-in | No SMS provider |
| "Locked" account state | Handled by sign-in and code limits | |
| NIN check | `identity_check` on the link records the method; no adapter | Out of scope |

## Before go-live

- Pidgin, Yoruba, Hausa and Igbo cover activation, menus and headings only, and need a fluent speaker's check.
- Page size on 3G and WCAG 2.2 AA have not been measured. The portal installs but does not work offline.
- Result values appear only after the hospital's release rules allow it (`releaseRules.js`, `/admin/results`).

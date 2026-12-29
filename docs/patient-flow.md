# Patient flow, smart queue and journey tracking

Code: decisions in `src/lib/hospital/flowCore.js` (pure, tested), database work in `src/server/hospital/flow.js`, actions in `flowRoom.js`, `flowBoard.js`, `flowAdmin.js` and `flowPublic.js` beside it, screens in `src/app/(app)/flow/` and `src/components/flow/`. The patient's ticket page is `/j/<token>` and the waiting screen is `/display/<token>`. Tests: `node --test tests/flow.test.mjs`.

## Priority score

    score = (6 - urgency) x 10,000        red 50,000 ... blue 10,000
          + 5,000                         when [30] min or more over target
          + early-warning score x 20      at most 180
          + priority groups               at most 150
          + 200                           punctual booking, from 10 min before its slot
          + 1 per minute waited           at most 240

Everything below the urgency line adds up to less than 10,000, so nothing lifts a patient above a more urgent one. Everything below the overdue line adds up to 770, so an overdue patient is always at the top of their own band.

| Group | Points | Default |
|---|---|---|
| Pregnant | 80 | on |
| Under 5 | 70 | on |
| 65 and over | 60 | on |
| Disability | 60 | on |
| Facility staff | 20 | off |

"Punctual" means arrived no later than 10 minutes after the slot. Target waits (minutes): consultation 60, review 30, imaging 30, procedure 30, sample 20, pharmacy 20, HMO 20, triage 15, payment 15, registration 15, discharge 15. Red caps every target at 0, orange at 10, yellow at 60.

## Time estimate

    low  = (ahead x median + busy rooms x median / 2) / rooms + walking
    high = (ahead x p80 + busy rooms x p80) / rooms x 1.15 + walking

`ahead` leaves out patients a free room will take at once. The 1.15 allows for urgent arrivals and is dropped for red and orange patients. Both ends are rounded outward to 5 minutes. Median and p80 come from the last 14 days for the same weekday and three-hour band when there are at least 5 samples, then any time, then the starting figures in `SERVICE_TYPES`.

**Worked example.** 4 ahead, 2 rooms, both busy, median 15, p80 25, walking 3, green patient.

- low = (4 x 15 + 2 x 7.5) / 2 + 3 = 40.5, shown as 40
- high = (4 x 25 + 2 x 25) / 2 x 1.15 + 3 = 89.25, shown as 90
- The patient sees "about 40-90 min".

The visit estimate is the longest chain of remaining steps, so parallel steps count once.

## Visit types

| Type | Steps |
|---|---|
| New OPD patient | Registration, Triage, Consultation |
| Returning HMO patient | Registration, then HMO verification alongside Triage, Consultation |
| Antenatal visit | Registration, Antenatal checks, Antenatal consultation |
| Pre-employment medical | Registration, Payment, then Vital signs alongside Samples, Examination, Certificate |
| Lab-only walk-in | Registration, Payment, Samples |

Orders add steps: laboratory (samples, review), imaging (one step per modality, review), prescriptions (pharmacy), unpaid charges (payment). Tests ordered at a review start another round.

## The call lock

A call makes three conditional writes: the patient is free, the room is free, the step is still waiting. The database applies each to one record at a time and the first caller wins. If a later write fails, the earlier ones are undone. The Doctor queue screen uses the same lock.

## Who sees what

| Role | Sees |
|---|---|
| Patient link | Own steps under general names, position, estimate, room. No name, urgency or test names |
| Waiting screen | Ticket number, room, floor |
| Reception | Step type, state, room, waits, blockers. No urgency, diagnosis, test name or result |
| Nurse in charge | Urgency, early-warning score, age of observations, waits |
| Room staff | Current patient and next three; reason for visit and urgency only for clinical roles |
| Admin | Counts and times |

Views of the boards are audited once per person every 15 minutes, and every call, move, skip and urgency change is audited individually.

## Not available on this platform or not yet connected

- SMS, WhatsApp and web push: patients are told on their ticket page and the waiting screen only.
- On-site hub and GSM modem. Call-next stops when the internet is down.
- Nothing is pushed. Screens ask again on a timer (`POLL_MS` in `src/lib/hospital/flowQueries.js`): staff boards and waiting screens every 4 seconds, so a paid step shows as ready within 5. Ticket pages ask every 8 seconds, or every 4 while a payment is open. A busy hospital needs a load test before go-live.
- Not built: Pidgin, Yoruba, Hausa and Igbo wording, patient photos, editing visit types.

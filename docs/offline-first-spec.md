# Offline-First & Low-Bandwidth Architecture

**Status:** Part A, for approval. No code written yet.
**Note:** written before the app moved to Next.js and MongoDB. Findings about Base44 below no longer describe this app, so review them before building.
**Applies to:** HOSPITALOS prototype (Base44) and the production target (PostgreSQL + FHIR + Orthanc).
**Pilot entity for Part B:** Patient Registration, then queue tickets.

Values in `[brackets]` are the defaults this document proposes; each is listed for sign-off in §15.

---

## 0. Executive summary

Three findings drive the design:

1. **A sync engine that reads PostgreSQL cannot be used on the Base44 prototype.** PowerSync and ElectricSQL both replicate from a Postgres write-ahead log, and CouchDB replication needs a CouchDB server. Base44 exposes entities only through its SDK/REST API and gives no database connection, no replication slot and no self-hosted process. The prototype therefore needs a sync engine that speaks HTTP to an API we control. Recommendation: **RxDB (Apache-2.0) on IndexedDB with our own push/pull endpoint** (§4), migrating to PowerSync when the production Postgres stack exists.
2. **The facility hub is not a Base44 capability.** It is an on-premise product (hardware, database subset, Orthanc, certificates, remote updates) that must be built and supported on the production stack. Part B therefore proves the *protocol* on device-only mode, which is exactly the protocol a hub would speak. The hub is specified here so the protocol is designed for it from day one (§6).
3. **Offline sign-in cannot use passwords.** The platform owns password storage and we must never implement our own verifier. Offline access is a **cached-session unlock** (device PIN or OS biometric releasing a locally wrapped token), bounded by a 7-day offline window (§11.2). This satisfies the intent of the brief while staying inside the rule.

Everything else in the brief is buildable: client-generated identifiers, MRN blocks, hybrid logical clocks, per-entity conflict rules, priority sync, hash-chained offline audit, lean mode, and the performance budgets.

---

## 1. Operating modes

| Mode | Trigger | Behaviour | UI |
|---|---|---|---|
| **ONLINE** | Health probe succeeds | Reads and writes go to cloud (or hub, which relays) | No banner |
| **LAN-ONLY** | Hub reachable, cloud probe fails | All in-scope workflows run against the hub; devices see each other's records within 5 s | Amber banner: `LAN ONLY — cloud unreachable. Facility records are live. Last cloud sync 14:20` |
| **DEVICE-ONLY** | Neither cloud nor hub reachable | Each device works on its own local copy; no cross-device visibility | Red banner: `OFFLINE — data may be out of date. Last synced 3 h ago. 142 items pending. Other devices cannot see these records.` |
| **LOW-BANDWIDTH** | Online, but measured RTT > [300] ms or throughput < [256] kbps, or `navigator.connection.effectiveType` in `slow-2g|2g|3g` | Lean mode (§14); sync batch sizes and image transfer reduced | Grey pill: `LEAN MODE` |

Mode is decided by a **single connectivity service** that probes `GET /api/health` (cloud) and `GET https://hub.<facility>.hospitalos.app/api/health` (hub) every [20] s while any tab is open, with a 2-failure threshold before downgrading and 1-success threshold before upgrading. Mode is app-wide state, not per-page, so a banner never contradicts a save.

**Constraint to state plainly:** browsers only sync while a tab is open. There is no reliable background sync (Safari/iOS has none; Chrome's Background Sync API is best-effort). A device left closed keeps its queue until the app is next opened. The hub exists precisely to remove this limitation at hub sites.

---

## 2. What must be writable offline

| Workflow | Offline write | Notes |
|---|---|---|
| Registration, search, queue tickets, triage, vitals | Yes | Pilot scope for Part B |
| Consultation notes, diagnoses, allergies, orders, prescriptions (incl. signing) | Yes | Signing uses locally verified licence state + cached signing key; counter-signed on sync |
| Lab: collection, result entry, validation, release | Yes | Second-person validation enforced locally from cached staff/role data |
| Pharmacy: review, dispensing | Yes | Local stock decrement; variance exception on sync (§9) |
| Radiology: worklists, safety checklist, acquisition status, reports | Yes | Text only; no DICOM on devices |
| Billing: charge capture | Yes, always | Charges are derived from clinical events, so Step 11 sees no leakage |
| Billing: payment, receipt | **Online only by default** | Patient goes to `Settle when online` list |
| Billing: provisional cash receipt | Optional, off by default | See §15 decision D8. Separate series, till-capped, supervisor sign-off at sync |
| Subscription payments, HMO pre-auth submission, external integrations, exports | No | HMO pre-auth is *queued* and submitted on reconnect |
| Everything already synced | Read-only offline | |

---

## 3. Architecture

### 3.1 Diagram

```mermaid
flowchart TB
  subgraph DEV["Device (PWA on Windows PC)"]
    UI["Screens (TanStack Start)"]
    DAL["Data access layer<br/>thin, swappable"]
    LDB[("RxDB / IndexedDB<br/>per-user encrypted")]
    OUT["Outbox<br/>priority queue"]
    SW["Service worker<br/>app shell + assets"]
    KC["Key custody<br/>WebCrypto per user"]
    UI --> DAL
    DAL --> LDB
    DAL --> OUT
    LDB --- KC
    SW -.serves.-> UI
  end

  subgraph HUB["Facility hub (optional, on-prem)"]
    HAPI["Hub API (same contract)"]
    HDB[("Postgres subset<br/>facility only")]
    HOUT["Hub outbox"]
    ORT["Orthanc (DICOM)"]
    GSM["GSM modem → SMS"]
    HAPI --> HDB
    HAPI --> HOUT
    HAPI --- ORT
    HAPI --- GSM
  end

  subgraph CLOUD["Cloud (Base44 now / production later)"]
    SYNC["Sync API<br/>/api/sync/push, /pull"]
    AUTH["Auth + RLS + licence gates"]
    EDB[("System of record")]
    AUD["Audit chain + anchors"]
    SYNC --> AUTH --> EDB
    SYNC --> AUD
  end

  OUT -- "HTTPS, gzip, idempotent<br/>priority batches" --> SYNC
  OUT -. "LAN when internet down" .-> HAPI
  HOUT -- "bi-directional when online" --> SYNC
  HAPI -- "LAN discovery<br/>https://hub.facility.local" --> DEV
```

### 3.2 Local-first data layer

Every write follows one path, and the UI never awaits the network:

```
screen → data layer → (1) local store commit → (2) outbox enqueue → (3) UI updates from local store
                                     ↓ (async, later)
                              sync worker → push → server → ack → mark synced
```

Rules:

- **One write API.** Screens never call the entity SDK for syncable entities. They call `repo.write(entity, op)`, which is the only place that touches RxDB and the outbox. This is the thin data-access layer the project already requires, so the same screens run against the production API unchanged.
- **Local commit is the success signal.** "Saved" means durable in IndexedDB, not delivered. Every record carries `sync_state: pending | synced | conflict`.
- **Idempotency everywhere.** Each operation gets a `client_uuid`; the server records the applied `client_uuid` and returns the canonical record, so a retry after a lost response is a no-op.
- **Reads are local.** Queries hit IndexedDB; the sync worker refreshes it. Screens already written against `filter({...})` map onto RxDB queries one-to-one.
- **Ordering.** The outbox is drained by priority (§10), then by hybrid logical clock, never by wall clock alone.

### 3.3 What stays server-side

Authorization, licence gates, module entitlement, break-glass approval, audit anchoring, MRN block issuance, and all money movement. Offline clients *evaluate* cached versions of these rules and record which version they used (`rules_version` stamped on every offline write). The server re-evaluates on sync and rejects anything the cached rules wrongly allowed, surfacing it to the user as a conflict rather than silently dropping it.

---

## 4. Sync library evaluation

Criteria from the brief: PostgreSQL + RLS, partial sync by tenant/branch/unit, conflict handling, encryption, licence, maturity. Plus the hard constraint discovered in §0: **the prototype backend is an entity API, not a database.**

| Option | Postgres + RLS | Partial sync | Conflict handling | Encryption | Licence | Maturity | Works on Base44 |
|---|---|---|---|---|---|---|---|
| **PowerSync** | Excellent. Sync rules map directly to RLS predicates; reads the WAL | Excellent (sync rules by bucket) | Write-path via your API; built-in upload queue | SQLCipher on device | FSL / commercial hosted | Good, production users | **No.** Needs a Postgres URL + replication slot, and a self-hosted sync service |
| **ElectricSQL** | Excellent (shapes over logical replication) | Excellent | Read-only shapes; writes through your API | Device-level | Apache-2.0 | Maturing, API still moving | **No.** Same replication-slot requirement |
| **CouchDB / PouchDB** | Poor. Couch is a separate database, not Postgres | Good (filtered replication) | Best-in-class (`_conflicts`, deterministic winner) | PouchDB crypto plugin (weak, deprecated) | Apache-2.0 | Very mature, but a second database to run and secure | **No.** Requires a CouchDB server |
| **RxDB** | Neutral. Backend-agnostic: you implement push/pull over HTTP | Good (custom pull query per collection) | Revisions + per-collection conflict handler | AES via premium plugin; **or our own WebCrypto envelope** | Apache-2.0 core | Mature, active, TypeScript | **Yes** |
| **Custom op-log on Dexie** | Neutral | Full control | We write it | Ours | MIT | We own the risk | **Yes** |

### Recommendation: RxDB for the prototype, PowerSync for production

**Prototype (now):** RxDB, with a custom replication endpoint on Base44 server routes.

- Speaks HTTP to the entity API we already have; no database access needed.
- Gives revisions, per-collection conflict handlers and a replication contract that maps cleanly onto our outbox, so we are not hand-rolling the hard parts.
- ~[60-90] KB gzipped, inside the 2 MB budget.
- Encryption: use our own AES-GCM envelope with a per-user key (WebCrypto), storing ciphertext in RxDB. This avoids the premium encryption plugin (cost) and gives us the per-user key separation §11.1 requires, which the plugin does not provide anyway.
- Licence risk is low (Apache-2.0 core, no server component).

**Production (later):** PowerSync against the production Postgres. At that point it is strictly better: sync rules become RLS predicates, partial sync is declarative, and the upload queue is the same protocol we will already have implemented. The migration is contained because screens talk to our data layer, not to RxDB.

**Rejected for now:** ElectricSQL (immature API for a clinical system, same Postgres requirement), PouchDB (a second database and deprecated crypto), custom Dexie op-log (we would rebuild RxDB's revision handling and own its bugs).

**Revisit trigger:** if Base44 ever exposes a Postgres connection string or a logical replication slot, move to PowerSync immediately; the sync API contract in §9 is deliberately engine-agnostic so that swap is a client-side change.

---

## 5. Service worker and app shell

- **Precache:** app shell, route-level code chunks, fonts (self-hosted, system-font fallback stack), and a reference-data snapshot (formulary, test catalogue, tariffs, staff/roles, units).
- **Strategies:** navigations `network-first` with 3 s timeout then cache; static assets `stale-while-revalidate` with hashed filenames; API `never cached` (the sync worker owns data).
- **Startup budget:** cold start from cache < [3] s on a 5-year-old laptop; initial install download < [2] MB compressed.
- **Update discipline:** new versions are *staged*, never activated on load. Activation is deferred while `outbox.length > 0` or any draft is open, and the UI shows `Update ready — will apply after 142 pending items sync`. A user can force it only with an explicit warning. This satisfies acceptance criterion 12.
- **Storage durability:** call `navigator.storage.persist()` at first sign-in, show quota usage in the device panel, and warn the admin below [200] MB free. If persistence is refused (some managed Windows profiles), the device is marked `ephemeral` and excluded from long-offline use.
- **Honest limitation:** Base44 ships no service worker today, so this is added by us in Part B, including verifying that the SSR navigation path and the preview proxy do not defeat the navigation fallback. It is the first Part B spike for that reason.

---

## 6. Facility hub (optional, production only)

### 6.1 Purpose and limits

Serves one facility (one `tenant_id`, optionally one branch). It is a **cache and relay**, never a second system of record: the cloud stays authoritative, and the hub can be rebuilt from the cloud at any time by re-syncing.

### 6.2 Hardware minimum

| Item | Spec | Rationale |
|---|---|---|
| Chassis | Mini PC, fanless, 4-core x86 (e.g. N100 class), 16 GB RAM | Runs API, Postgres, Orthanc |
| Storage | 512 GB NVMe (OS + DB), 2 TB SSD (images, 90-day window) | DICOM window at a mid-size facility |
| Power | 15-25 W idle, 35 W peak, 12 V DC input | Runs from a small UPS |
| UPS | 1 kVA line-interactive, 30+ min runtime, graceful shutdown over USB | Survives outages and brownouts |
| Network | Gigabit LAN, static DHCP reservation; optional 4G router | Fixed local hostname |
| Optional | USB GSM modem (SMS) | Critical-result escalation when internet is down |
| Enclosure | Lockable, wall-mounted or rack shelf, tamper-evident seal | Theft and tampering |

### 6.3 Software and security

- **Hostname:** `hub.<facility-slug>.hospitalos.app` resolving to the LAN IP via split-horizon DNS (or a local DNS entry pushed by DHCP). A real certificate is issued by DNS-01 challenge, so `https://hub.…` is valid with no browser warnings and passkeys work.
- **Disk encryption:** LUKS2 full-disk, key sealed to TPM 2.0 with a recovery passphrase held in escrow by the platform operator. Removing the disk yields ciphertext.
- **Services:** hub API (same contract as cloud `/api/sync/*`), Postgres subset, Orthanc, sync agent, watchdog, metrics agent. Nothing else listens.
- **Updates:** signed images, staged, applied in a maintenance window, automatic rollback if the health check fails twice. Devices see `hub updating` and continue in device-only mode.
- **Backups:** nightly encrypted `pg_dump` + Orthanc manifest to (a) cloud when online, (b) local USB/NAS daily, 14-day rotation. Restore is drilled quarterly on a spare unit.
- **Monitoring:** heartbeat every 60 s to cloud (uptime, disk, queue depth, temperature, clock drift, last backup, version). Cloud raises an alert to the facility admin after [10] min of silence.
- **Replacement:** hub identity is a device certificate. A stolen or failed hub is revoked in the cloud; a replacement unit enrols, pulls the facility's full scope, and is live in < [2] h on site (dominated by image re-sync, which is deferred to off-peak).
- **Theft response:** revoke certificate → the hub cannot sync → its data is ciphertext on a LUKS volume → rotate the facility's data keys so even a seized decrypted copy cannot decrypt *new* records.

---

## 7. Data held per device and hub (minimisation)

| Scope | Hub | Device (no hub) |
|---|---|---|
| Reference data (formulary, catalogue, tariffs, staff, roles, units) | Full, current | Full, current |
| Active records | All for the facility | Current admissions in the user's units; patients touched in the last [30] days; patients explicitly pinned |
| Appointments | All | Today + next [7] days |
| History | Full for patients seen in the last [24] months; older on demand | Last [30] days for touched patients |
| Images | Studies for [90] days | **Never DICOM.** Report text + key-image thumbnails only |
| Another tenant or facility | Never | Never |

Enforcement: every sync pull is scoped by `tenant_id` **and** `branch_id`/`unit_id` server-side from the caller's identity, never from a client-supplied scope. A device cannot request a scope it is not entitled to; a hub is pinned to one `tenant_id` at enrolment and rejects any payload for another.

---

## 8. Identifiers and clocks

### 8.1 Record identity

Base44 assigns record ids server-side, so an offline create cannot choose its id. Therefore:

- Every syncable record carries `client_uuid` (client-generated v4) and `device_id`.
- The sync endpoint upserts on `(tenant_id, entity, client_uuid)`; a repeat is a no-op returning the canonical record. Local references between records use `client_uuid`, and are rewritten to server ids when the record is acknowledged.
- Part B implements a small `client_uuid → server_id` map in the local store so a patient created offline can immediately be referenced by an encounter created offline.

### 8.2 Number blocks

| Number | Block | Refill below | Exhausted offline |
|---|---|---|---|
| MRN | [500] per device/hub | [100] | `TEMP-<device>-<n>`, swapped on sync; old value kept in `mrn_aliases` |
| Receipt (if enabled) | [200] per till | [50] | `TEMP-RCPT-…`, reconciled at sync |
| Lab accession / barcode | [500] per device | [100] | `TEMP-ACC-…`, re-labelled at sync with a printed correction |

Issuance is a server call that reserves a contiguous range in a `NumberBlock` record, so two devices never draw the same number. On sync, a TEMP MRN is replaced by the next permanent value and both resolve to the same patient (`mrn` + `mrn_aliases`), satisfying acceptance criterion 4.

### 8.3 Clocks

Every event stores `client_time`, `hub_time` (null if no hub), `server_time` (set on receipt). Ordering uses a **hybrid logical clock** (`hlc` = `[wall_ms, counter, device_id]`), which stays monotonic even when a device clock jumps backwards.

Drift: devices compare against the hub/cloud on each sync. Above [2] minutes the user sees `Your device clock is 7 minutes fast. Times will be recorded as observed and corrected on sync.` and the device is flagged in the admin device list. Clinical timestamps are never silently rewritten; the correction is recorded as an audit detail.

---

## 9. Entity-by-entity sync and conflict rules

Legend for **Rule**: `A` append-only, `M` merge (union), `L` field-level last-writer-wins, `S` state machine, `V` variance exception, `R` reference (pull-only).

| Entity | Offline create | Rule | Conflict outcome | Priority |
|---|---|---|---|---|
| `Patient` | Yes | `L` per field | Same field changed on both sides → newer `hlc` wins, `SyncConflict` review task opened | 1 |
| `Allergy` | Yes | `M` union | Add on both sides → both kept. Add on one, removal on other → kept, flagged for clinician review | 1 |
| `Encounter` | Yes | `S` | Illegal transition rejected, surfaced to user | 2 |
| `QueueTicket` | Yes | `S` | Illegal transition (e.g. `served` after `cancelled`) rejected, user notified | 2 |
| `Appointment` | Yes | `L` | Newer `hlc` wins, both versions in audit | 3 |
| `TriageAssessment` | Yes | `A` | Both versions kept | 1 |
| `ClinicalNote` (signed) | Yes | `A` | Immutable; corrections via `NoteAmendment` | 1 |
| `NoteAmendment` | Yes | `A` | Both kept | 1 |
| `Diagnosis` | Yes | `A` | Both kept | 2 |
| `DrugOrder` | Yes | `A` | Both kept; allergy interaction re-checked on sync | 1 |
| `Dispense` | Yes | `A` + `V` | Both kept; stock variance raised if cloud stock goes negative | 1 |
| `LabOrder` | Yes | `S` | Illegal transition rejected | 2 |
| `LabSample` | Yes | `A` | Both kept (duplicate collection flagged) | 2 |
| `LabResult` | Yes | `A` | Immutable once validated; corrections via new result + `AuditEvent` | 1 |
| `CriticalAlert` | Yes | `A` | Both kept; escalation replayed on sync | 1 |
| `ImagingOrder` | Yes | `S` | Illegal transition rejected | 2 |
| `ImagingSafetyChecklist` | Yes | `A` | Both kept | 2 |
| `ImagingStudy` | Status only | `L` (status) | Newer wins; PACS reconciliation corrects | 3 |
| `RadiologyReport` / `ReportAddendum` | Yes | `A` | Both kept | 1 |
| `CriticalFinding` | Yes | `A` | Both kept | 1 |
| `Charge` | Yes | `A` | Both kept (never lost: this is the leakage guard) | 4 |
| `Invoice` | Yes | `L` (totals recomputed) | Server recomputes from charges; client totals are advisory | 4 |
| `Payment` / `Refund` | No (online only) | `A` | N/A | 4 |
| `TillSession` | No | `S` | N/A | 4 |
| `StockBatch` / `StockMovement` | Movement yes | `A` + `V` | Movements kept; negative total raises variance | 4 |
| `AuditEvent` | Yes | `A` | Hash-chained, append-only | 3 |
| `BreakGlassEvent` | Yes | `A` | Pushed first on reconnect, flagged to privacy officer | 1 |
| `FollowUp`, `Referral`, `ClinicalDocument` | Yes | `A` | Both kept | 5 |
| Reference: `Medication`, `LabTest`, `LabPanel`, `ReferenceRange`, `TariffItem`, `PriceListItem`, `ImagingProcedure`, `Unit`, `ShiftTemplate`, `ProfessionalBody`, `Role`, `Permission`, `RolePermission`, `StaffProfile`, `StaffLicence` | No | `R` | Server always wins | 0 (pull first) |

**Duplicates.** Two disconnected devices registering the same person: both records survive, never auto-merged, and a `SyncConflict` of kind `duplicate_patient` lands in the HIM duplicate queue with a field-by-field diff. Merging is a human action that writes an audit event and a `mrn_aliases` entry.

**Every** conflict resolution writes an `AuditEvent` with both versions' `hlc`, the rule applied, and the resolving actor (`system` for deterministic rules, the user for manual merges).

---

## 10. Sync behaviour

**Priority when bandwidth returns** (matching the brief's order): 1 safety-critical (allergies, critical results/findings, signed prescriptions, break-glass) → 2 other clinical → 3 audit → 4 billing → 5 documents → 6 images.

**Mechanics:**

- Batched push (default 50 ops or 128 KB per request, halved in lean mode), gzip/brotli.
- Cursor-based pull per collection with a monotonic `server_seq`; only changed records, never a full re-download.
- Exponential backoff with jitter (1 s → 2 s → 4 s … cap 5 min), resumable; a lost response is safe because every op is idempotent.
- Per-record state shown in the UI: `pending` (clock icon), `synced` (check), `conflict` (amber).
- Per-device status: `Last synced 3 h ago · 142 pending · 6.4 MB queued`, plus a manual `Sync now`.
- Admin alerts: device or hub silent for [48] h, or more than [5,000] pending items, or outbox older than [24] h.
- **Bandwidth cap:** facility setting, e.g. `images only between 22:00-05:00` and `pause sync below 128 kbps`. Applies to documents/images only; clinical text always syncs.

---

## 11. Security offline

### 11.1 Data at rest

- **Browser:** a per-user data key (DEK) encrypts record payloads with AES-GCM. The DEK is wrapped by a key derived from the user's offline unlock secret (PBKDF2-SHA-256, [310,000] iterations, random salt) and held in IndexedDB. On sign-out the DEK and its wrapped copy are wiped and the user's cache is dropped. Nurse B cannot read nurse A's cached-only data because she never has nurse A's DEK. This satisfies acceptance criterion 6.
- **Device identity:** a per-device key pair generated in the browser, private key non-extractable where the platform allows, used to sign the local audit chain and to bind the device.
- **Hub:** LUKS2 + TPM sealing (§6.3).

### 11.2 Offline sign-in

The platform owns passwords; we do not store verifiers. Offline access is therefore:

1. User signs in online at least once on that device within [7] days. The session token is cached, wrapped by the offline unlock secret.
2. Offline, the user unlocks with a device PIN (or OS biometric via WebAuthn, where available) which unwraps the token. No password is verified locally.
3. After [7] days offline, clinical access requires a reconnect. Read-only access to already-open patients continues, with a banner.
4. TOTP is **not** verified offline on a plain device (the brief forbids holding it there). At hub sites the hub performs TOTP verification, because the hub is a controlled device with a certificate and disk encryption.

Honest gap: this is weaker than online MFA for the offline window. It is bounded to 7 days, per device, per user, and every offline unlock is audited.

### 11.3 Local authorization

Licence state, role permissions, module entitlement and break-glass rules are enforced from the last synced snapshot, and the snapshot version is stamped on every offline write (`rules_version`). Break-glass offline is allowed, logged locally, hash-chained, and pushed at priority 1 on reconnect with an alert to the privacy officer.

**Revocation lag** (shown to the hospital admin on the device page):

| Path | Lag |
|---|---|
| Cloud → hub | < 60 s after the hub syncs (criterion 7) |
| Hub → devices | < 5 s (LAN push) |
| Cloud → device without hub | Until that device next syncs; bounded by the 7-day offline window |

### 11.4 Remote wipe and retention

- Admin marks a device `lost`; on next contact the device wipes keys, cache and outbox, writes a final audit event, and reports `wiped`. If it never returns, keys are rotated so its ciphertext is useless.
- Devices unseen for [30] days purge their clinical cache automatically (reference data may remain).
- The wipe is itself an audited event.

### 11.5 Audit integrity

Each device maintains a hash chain: `h_n = SHA-256(h_{n-1} || canonical(event_n))`, signed with the device key. The chain head is anchored to the cloud on every sync. Truncating or editing local entries breaks the chain and is detectable by recomputation; a mismatch raises a `tamper_suspected` alert. This is detection, not prevention, and the spec says so.

### 11.6 Threat model

| Threat | Vector | Control |
|---|---|---|
| Lost/stolen laptop | Disk removal or OS login | Per-user DEK, non-extractable keys, remote wipe, key rotation, 7-day offline window |
| Lost/stolen hub | Physical seizure | LUKS2 + TPM, certificate revocation, facility key rotation |
| Shared ward PC, next user | Same browser profile | Per-user DEK wipe on sign-out; cache scoped per user; idle lock (already built) |
| Malicious insider with device admin | DevTools, filesystem | Cannot decrypt without the user's unlock secret; audit chain anchoring reveals deletion |
| Rogue/forged hub on the LAN | DHCP/DNS spoofing | Hub certificate pinned per device after enrolment; devices refuse an unknown hub and stay device-only |
| MITM on sync | Network | HTTPS only, certificate validation, pinned hub cert, request signing for wipes |
| Replay of sync batches | Captured traffic | `client_uuid` idempotency + signed device identity + monotonic `hlc` |
| XSS reading IndexedDB | Injected script | Strict CSP, no third-party scripts in clinical screens, no `dangerouslySetInnerHTML` on synced text |
| Clock tampering to fake times | OS clock | HLC + server receipt time recorded separately; drift flagged |
| Cache poisoning via service worker | Compromised update | Signed/hashed asset manifest, staged updates, rollback |
| Enumeration of other patients | Crafted pull request | Server derives scope from identity, never from client input |

---

## 12. Clinical safety offline

- Persistent banner with mode, last sync time and pending count (§1).
- Patient banner shows `Allergies last confirmed against cloud: 12 Dec 2026 · Medications: 12 Dec 2026`.
- Drug interaction and allergy checks run locally against the synced formulary and the patient's synced allergy list; the hard stop fires offline (criterion 5).
- Critical results: **LAN-only** escalates through the hub (in-app + SMS via GSM modem). **Device-only** shows `Critical result — telephone the requesting clinician now` and requires a documented verbal handover (free-text + timestamp + who was called) before the alert can be closed.
- Downtime packs: generated daily while online, printable, containing current inpatients, today's appointments and medication charts, with a generation timestamp and a `may be stale` header.
- Back-entry after total failure records `clinical_time` and `entered_time` separately, always.

---

## 13. Low-bandwidth budgets

| Budget | Target | How |
|---|---|---|
| Installed app cold start from cache | < 3 s (5-year-old laptop) | Precached shell, route chunks, no blocking third-party calls |
| Initial download | < 2 MB compressed | No UI framework bloat, no icon font, no charting library on clinical routes |
| Typical screen request | < 50 KB | Local reads; sync deltas only |
| Patient summary | < 100 KB | Field projection; images excluded |
| Fonts | System stack only in clinical screens | No CDN fonts; self-hosted where branding demands it |
| Images | Never auto-loaded | Thumbnail on tap |
| Lean mode | Text-only lists, 25 rows/page, deferred non-essential calls | Triggered by §1 probe |

Test profiles: 2G (~50 kbps, 300 ms), 3G (~750 kbps), and 30% packet loss, using browser throttling plus a proxy with loss injection.

---

## 14. Platform gap note: what Base44 can and cannot do

**Can, and we will use it:**

- Entities with row-level security as the system of record; server routes for the sync endpoints; service-role writes for idempotent upserts.
- Server-side authorization, licence and entitlement gates (already built) re-evaluated on every sync.
- Client-generated identifiers carried as fields; hybrid logical clocks; hash-chained audit as an entity.
- Service worker and IndexedDB added by us in the app's own build; WebCrypto for per-user encryption.
- Paystack webhooks, email, and SMS through an external provider's HTTP API from a server function.

**Cannot, and the spec routes around it:**

| Gap | Consequence | Route |
|---|---|---|
| No database connection, replication slot or self-hosted process | PowerSync, ElectricSQL and CouchDB replication are unusable | RxDB + our own push/pull endpoint (§4); migrate at production |
| No on-premise runtime | The facility hub cannot be built on Base44 | Hub is a production-stack deliverable; Part B proves the protocol it will speak (§6) |
| Platform owns auth; we must not implement password verifiers | No true offline password check, no offline TOTP on a plain device | Cached-session unlock + 7-day window; hub verifies TOTP (§11.2) |
| Record ids are server-generated | Offline creates cannot choose ids | `client_uuid` idempotency key + local id map (§8.1) |
| No background sync guarantee; Safari has none | A closed device does not sync | Hub for hub sites; UI states this plainly |
| Browser storage is evictable | Long offline periods risk data loss if quota is tight | `storage.persist()`, quota monitoring, `ephemeral` flag, hub as the durable local copy |
| No hardware control (GSM modem, UPS, TPM) | SMS-on-internet-failure is impossible without a hub | Cloud SMS via provider when online; GSM only at a hub |
| No Orthanc/DICOM locally | No local image archive without a hub | Devices hold text + thumbnails only |
| Platform-level encryption at rest is not ours to verify | We cannot audit the cloud DB encryption | Stated as a platform responsibility, not a control we claim |
| Regional data residency not controllable by us | May matter for Nigerian data-protection review | Flagged for the compliance workstream; not asserted here |

---

## 15. Decisions needed before Part B

| # | Decision | Proposed default | Recommendation |
|---|---|---|---|
| D1 | Maximum offline period (device) | 7 days | Approve. Longer needs a hub; storage eviction risk rises sharply |
| D2 | Hub history window | 24 months | Approve |
| D3 | Device "touched" window | 30 days | Approve |
| D4 | Hub image window | 90 days | Approve |
| D5 | MRN block / refill | 500 / 100 | Approve |
| D6 | Clock drift warning | 2 minutes | Approve |
| D7 | Sync alerts | 48 h silent, 5,000 pending | Approve |
| D8 | **Offline cash receipts** | Off by default | **Recommend enabling** with a separate series, per-till cap, and supervisor sign-off at sync. Without it, cash patients in a 3-day outage cannot be discharged |
| D9 | Offline sign-in window | 7 days | Approve (platform constraint, §11.2) |
| D10 | App download budget | 2 MB | Approve, measured in Part B |
| D11 | Part B scope | Patient Registration + queue tickets, device-only | Approve. Hub is production, not prototype |

---

## 16. Test plan (executed in Part B for the pilot scope)

**Unit:** HLC monotonicity under clock rollback; idempotent upsert; MRN block draw and TEMP swap; conflict rule per entity; hash-chain recomputation after tampering; priority ordering of the outbox.

**Integration (server routes):** duplicate push → one record; pull cursor never returns an unchanged record; scope derived from identity, not payload; TEMP MRN resolves to the same patient after sync; deactivated user rejected on next sync.

**End-to-end (Playwright, offline emulation + throttling):**

| # | Scenario | Acceptance criterion |
|---|---|---|
| T1 | 3 days offline, 40 registrations on one device, reconnect | 2, 4 |
| T2 | Two devices register the same person offline, both sync | 3 (duplicate queue) |
| T3 | MRN block exhausted offline | 4 |
| T4 | Patient with synced penicillin allergy, prescription attempted offline | 5 |
| T5 | Nurse A signs out, nurse B signs in offline, attempts to read A's cache | 6 |
| T6 | User deactivated in cloud, hub blocks within 60 s; lag shown to admin | 7 |
| T7 | Device marked lost, next contact wipes and audits | 8 |
| T8 | 3G throttle: patient summary < 4 s, triage save instant | 9 |
| T9 | Kill the tab mid-save, restart, no half-written record, queue resumes | 11 |
| T10 | Update staged with 142 pending items, activation deferred until drained | 12 |
| T11 | 30% packet loss during a 500-op push, no duplicates, no loss | 10 |
| T12 | Clock set back 1 h, HLC still orders correctly, drift warning shown | 5 |

Criteria 1 (72-hour multi-PC LAN) and 10 (disk removal) require the hub and are production test cases; the protocol-level equivalents run in Part B.

---

## 17. What Part B will deliver (after approval)

1. Sync library spike proving RxDB + a Base44 server route works end-to-end on a flaky link.
2. Service worker with staged updates and the offline startup budget measured.
3. Local-first data layer with outbox, priority drain, idempotent push/pull, and per-record sync state.
4. Patient Registration and queue tickets fully offline: create, search, TEMP MRN, sync, conflict review.
5. New entities: `Device`, `NumberBlock`, `SyncConflict`, `AuditAnchor`; new fields on syncable entities (`client_uuid`, `device_id`, `hlc`, `sync_state`, `rules_version`) and `mrn_aliases`/`mrn_is_temp` on `Patient`.
6. Automated tests T1-T12 above, run against the pilot scope.
7. Mode banner, lean mode, and the device/admin sync status screens.

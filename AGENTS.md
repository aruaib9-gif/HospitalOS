# AGENTS.md

## Project context

HospitalOS is a **Next.js 16** app (App Router, React 19, plain JavaScript — no TypeScript) with a
**MongoDB** database. The backend is Next.js route handlers under `src/app/api/`. Start with
`README.md` for setup and the layout of the code.

## Conventions

- JavaScript/JSX only: no `.ts`/`.tsx` files and no type annotations.
- Pages live in `src/app/(app)/` (signed-in, rendered inside `AppShell`) or `src/app/(auth)/`
  (full-screen auth pages). Patients use `src/app/(portal)/portal/`; pages opened without signing in are in `src/app/(public)/`. Signed-in pages are client components (`"use client"`); the session is
  resolved in the browser, so nothing personal is rendered into server HTML.
- Business logic lives in `src/server/hospital/*.js` as actions built with `defineAction` from
  `src/server/action.js`. After adding, renaming or removing an action, run `npm run gen:clients`
  to regenerate `src/lib/hospital/<module>.js` and `src/server/registry.js` — never edit those
  generated files by hand. `src/server/portal/*.js` works the same way, with clients in `src/lib/portal/`.
  Both share one registry, so a module name must be unique across the two folders.
- Pure rules (`src/lib/hospital/*Core.js`, `src/lib/portal/*Core.js`) hold no database code and are tested in `tests/`.
- Data access goes through `context.db` (`src/server/db/store.js`): `db.<Entity>.filter(query, { sort, limit })`,
  `list`, `get` (throws 404), `create`, `bulkCreate`, `update`, `updateMany`, `delete`, `deleteMany`,
  `count`, `aggregate({ groupBy, sum, avg })`, `page` (returns `{ items, has_more, next_cursor }`), `bulkUpdate`.
  Default field values are in `src/server/db/defaults.js`, indexes in `src/server/db/indexes.js`. Queries are MongoDB filters. Records carry a string `id` plus
  `created_date` / `updated_date`.
- Anything under `src/server/` is server-only (`import "server-only"`). Browser code imports the
  generated clients from `src/lib/hospital/`, never `src/server/`.
- Use `useAction(fn)` from `src/lib/rpc.js` with TanStack Query (`useQuery` / `useMutation`) to call actions.
- Links use `next/link` with `href`; navigation uses `useRouter` / `usePathname` from `next/navigation`.

## Server security

- Every action and route handler is a public HTTP endpoint. A hidden button or a client redirect protects nothing.
- Add `.middleware([requireUser])` to every action that needs a signed-in caller; it sets
  `context.user` (`{ id, email, full_name, mfa_enabled }`). Then authorize with
  `authorize(context.db, context.user, { action })` from `src/server/hospital/access.js` and check
  the records belong to the caller's tenant/branch before reading or changing them.
- Portal actions start with `loadPortal`, name a person only through `requirePerson`, and audit with `auditPortal`
  (`src/server/portal/portal.js`). A patient must never learn that another record exists. See `docs/patient-portal.md`.
- Only `src/server/hospital/settle.js`, called by a verified webhook, turns an online payment into a receipt.
- Routes under `src/app/api/cron/` must check `CRON_SECRET` through `src/server/cron.js`.
- Validate every input with zod (`.validator(...)`), bounding strings and arrays with `.max()`.
- Secrets come from environment variables (`process.env.X`) in server code only. Never prefix a
  secret with `NEXT_PUBLIC_`.
- Webhooks under `src/app/api/public-routes/` must verify a signature or shared key before acting.
- Never log or return request headers or cookies.

## Auth

- `src/server/auth/session.js`: JWT session cookie (`hos_session`), `getSessionUser()`. Bumping a
  user's `session_version` signs them out everywhere.
- `src/server/auth/users.js`: registration, email verification codes, password reset, staff invitations, MFA reset.
- `src/server/auth/mfa.js`: second factors (authenticator app `mfa_secret`, text-message `mfa_phone`);
  `refreshMfaState` keeps `mfa_enabled` and staff profiles' `mfa_enrolled_at` in step. SMS sending: `src/server/sms.js`.
- `src/server/auth/google.js` + `src/app/api/auth/google/[step]/route.js`: Google sign-in (start/callback).
  When MFA is on, the callback parks a 10-minute MFA token in the `hos_mfa` cookie and sends the user to `/login?mfa=1`.
- `src/app/api/auth/[action]/route.js`: the HTTP endpoints the auth pages call (`src/lib/auth-client.js`).
- The first account to sign in becomes the platform super admin (`bootstrapPlatformAdmin` in `access.js`);
  invited staff claim their pre-created `StaffProfile` by signing up with the invited email.

## Working notes

- `npm run dev` for development, `npm run build` to check the production build, `npm run lint` and
  `npm test` before finishing.
- Server and first client render must match: read `window`, `document` and storage only in effects
  and handlers, and format dates and numbers with an explicit locale and time zone.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

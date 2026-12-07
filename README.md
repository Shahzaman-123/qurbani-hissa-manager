# Qurbani Hissa Manager — Cloudflare Workers (Hono + D1)

Real server-side rebuild of Qurbani Hissa Manager. The Siteho version
(https://qurbani-hissa-manager.siteho.app/) is static hosting with no true
server runtime — and its export downloads a raw JSON file, which no customer
would accept. This version runs on Cloudflare Workers with Hono + D1: POST
login, httpOnly session cookie, server-side session + role enforcement on
every route, and **all exports are presentation-quality HTML tables**
(printable reports with clean print CSS and PKR formatting). The only JSON
download in the app is the owner-only backup in Settings, clearly labelled
"Backup (JSON)".

## Layout

- `src/index.js` — the Hono app (all 14 modules, auth, role checks, reports).
- `src/seed.js` — D1 schema + demo seed data (single source of truth).
- `build.mjs` — bundles `src/index.js` with esbuild and generates
  `dist/schema.sql` + `dist/seed.sql` + `dist/migrations.sql` from
  `src/seed.js`.
- `dist/worker.js` — bundled Worker (upload this).
- `dist/schema.sql`, `dist/seed.sql`, `dist/migrations.sql` — generated SQL
  for the D1 REST API.
- `deploy.py` — creates the D1 database, runs schema+migrations+seed,
  uploads the Worker with the D1 binding, enables workers.dev. Usage:
  `python3 deploy.py <account-id>`
- `test-local.mjs` — full end-to-end test against the bundle with a mock D1
  (node:sqlite). Run: `node test-local.mjs` (82 checks, all passing).
- `qa.sh` — same checks against the live URL with curl. Usage:
  `./qa.sh https://qurbani-hissa-manager.<subdomain>.workers.dev`
  (82 checks — run once workers.dev is enabled, see below).
- `reseed.py` — re-runs `dist/seed.sql` against the live D1 database to
  restore clean demo data after QA runs. Usage:
  `python3 reseed.py <account-id> <database-id>`

## Live status (25 Nov 2026)

- Worker deployed: `qurbani-hissa-manager`, D1 database
  `qurbani-hissa-manager` (f8da0f1e-82d6-4423-917f-bb91b41bcd63).
- **BLOCKED: workers.dev is DISABLED for this worker.** The Cloudflare API
  token cannot enable it (PATCH subdomain returns 405 / code 10405) —
  the same limitation as Photo Studio. The owner must toggle it once in
  the dashboard: Workers & Pages → qurbani-hissa-manager → Settings →
  Domains → enable workers.dev. Until then the URL returns 404 and the
  live QA cannot run. Local QA is 82/82 and the D1 seed figures below were
  verified directly against the live database.

## Modules (14)

Dashboard, Groups, Members, Animals, Qasai, Slaughter, Meat Distribution,
Money & P&L, Donations, Madaris, Reminders, Reports & Exports, Settings,
Roles.

- **Groups:** create per animal (cow/goat/camel), shares + rate → total
  auto-computed; status (Forming / Full / Slaughtered / Distributed /
  Closed); cancel (excluded from all money totals); reschedule (moves the
  group's slaughter slots); delete cascades (organiser only).
- **Members:** CNIC required at registration (13 digits, formatted
  35202-1234567-1); shares limited to what the group has left; payment
  status Paid / Partial / Pending; record payment (receipt R-014…);
  printable member statement.
- **Animals:** purchase record per group (mandi/seller/price/weight/breed/
  vet check/transport/feed). Purchase, transport and feed are mirrored
  into the group's costs ledger automatically.
- **Qasai:** roster with rates per cow/goat; per-group fee sheet with
  "Mark paid".
- **Slaughter:** day-wise slots; **conflict check blocks** a qasai
  double-booked at the same date+time (400), warns when the group already
  has a slot that day; status per slot (Scheduled / In progress / Done).
- **Meat:** record total weight per slaughtered group (members + charity
  must equal the total; per-member kg split by shares); per-member
  collection sign-off with receiver name (members mark their own meat
  collected); charity third-share list.
- **Money & P&L:** live totals (see below) + per-group P&L + costs by
  category + extra expenses (full CRUD).
- **Donations:** charity ledger (separate from season money).
- **Madaris:** collective qurbani for an institution — donor list, printable
  donor receipts, animals pooled, meat to kitchen + poor. Runs its own
  account (not mixed into season money).
- **Reminders:** WhatsApp templates (payment due, slot confirmation, meat
  ready) with one-tap copy + wa.me buttons.
- **Reports & Exports (the fix):** per-group sheet, season P&L, qasai
  payment sheet, charity list, member receipt, madrasa report — all as
  polished HTML tables with a Print / Save-as-PDF button. No raw JSON
  export anywhere.
- **Settings:** season, share counts, meat split ratios, qasai rates,
  payment methods, organiser details, Groq chatbot key, owner-only
  "Download backup (JSON)", reset demo data.
- **Roles:** permission matrix, enforced server-side on every route.

## Role matrix (enforced server-side)

| Role | Can do |
|---|---|
| Organiser (organiser / qurbani123) | Everything, incl. Settings, Roles, demo reset, group/member delete |
| Manager (manager / manager123) | Everything except Settings, Roles, demo reset, group & member delete |
| Member (member / member123, Ahmed Iqbal m1) | Own group/share/payment/meat only; mark own meat collected; own reminders; no money, no reports, no settings |

## Demo figures (all reconcile; see `src/seed.js` header)

- Share dues 983,000 (g1 315,000 + g2 308,000 + g3 322,000 + g4 38,000)
- Collected 874,000 (13 payments, one per member)
- Dues outstanding 109,000 (g1 65,000 + g2 44,000)
- Costs 983,000 — animal purchase 905,000 + transport 13,000 + feed
  15,000 + qasai 50,000 — all payable, none settled yet
- **Total outstanding 1,092,000 = dues 109,000 + costs payable 983,000**
- Donations 36,000 (separate charity ledger)
- Cash on hand 874,000
- Season balances exactly when all dues are collected
  (dues 983,000 = costs 983,000)
- Meat: g3 — 168 kg total, members 147 kg (21 kg/share), charity 21 kg
- Madrasa Jamia Ashrafia: 12 donors × 25,000 = 300,000, 2 pooled cows,
  kitchen 90 kg, poor 60 kg

## SaaS lessons applied (standing rules)

Full CRUD on every list; CNIC at member registration; group cancel +
reschedule; slaughter conflict check (qasai double-booking blocked);
visible status actions on every row (status dropdowns, Mark paid, Mark
collected, Record payment); role-divided access enforced server-side;
double-submit protection (client-side disable + "Saving..." AND
server-side single-use idempotency tokens — a reused token gets 409 and
no duplicate row); clean print CSS (@media print hides nav/sidebar/
buttons/links — only the report prints); performance (dashboard/money
queries run in parallel with Promise.all); polish (warm cream + deep
green, real product look); prominent core actions (+ New group, + Add
member, Record payment at the top of each page); Groq "Qurbani Chat"
widget on every page (no key set yet → "Chatbot not connected yet").

## Groq setup (organiser does this once)

1. Go to [console.groq.com/keys](https://console.groq.com/keys), sign up
   (email, no credit card), create an API key.
2. In the app: **Settings → Qurbani chatbot (Groq)** → paste the key →
   Save. The model defaults to `openai/gpt-oss-120b`. The key is never
   shown on the page once saved.

## Build

```sh
npm install
node build.mjs
node test-local.mjs
```

## Deploy

```sh
python3 deploy.py <cloudflare-account-id>
./qa.sh https://qurbani-hissa-manager.<subdomain>.workers.dev
```

The Cloudflare API token lives in the registered connector
`custom.cloudflare` (`~/workspace/custom-connectors/custom.cloudflare/`);
`deploy.py` uses it via the surrogate helper. The token value is never
read, printed or stored in this repo.

## Demo logins

- organiser / qurbani123 — full access, all money
- manager / manager123 — everything except Settings/Roles/demo-reset/group & member delete
- member / member123 — Ahmed Iqbal's own share only

<p align="center">
  <img src="docs/assets/banner.svg" alt="Slotwise" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6366f1?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Google%20Calendar-optional-4285F4?style=flat-square&logo=googlecalendar&logoColor=white" alt="Google Calendar" />
  <img src="https://img.shields.io/badge/webhooks-HMAC%20signed-a855f7?style=flat-square" alt="Signed webhooks" />
  <img src="https://img.shields.io/badge/tests-69-22c55e?style=flat-square" alt="Tests" />
</p>

<h3 align="center">Self-hosted scheduling. Your booking page, your database, your rules.</h3>

<p align="center">
A clean public booking page, an admin to run it, Google Calendar sync, email confirmations and reminders,<br/>
and signed webhooks for everything that happens. One Next.js app and one Postgres database.
</p>

---

## See it in action

<p align="center">
  <img src="docs/assets/hero.png" alt="Slotwise hero" width="100%">
</p>

### Demo video

<p align="center">
  <a href="docs/assets/demo.mp4"><img src="docs/assets/demo.gif" alt="Slotwise demo: the public booking page, then the admin overview, bookings, event types and availability" width="88%"></a>
  <br><sub>Screen recording (20 s). Click for the full-quality MP4. Starts on the public booking page, then signs in to the admin to show bookings, event types and availability.</sub>
</p>

### Animated walkthrough

<p align="center">
  <a href="docs/assets/walkthrough.mp4"><img src="docs/assets/walkthrough.gif" alt="Slotwise animated walkthrough" width="88%"></a>
  <br><sub>Feature walkthrough. Click for the MP4.</sub>
</p>

### Screenshots

<table>
<tr><td width="50%"><a href="docs/assets/01-booking-types.png"><img src="docs/assets/01-booking-types.png" alt="Booking page"></a><br><b>Booking page</b><br><sub>Visitors pick a meeting type on your own branded page.</sub></td><td width="50%"><a href="docs/assets/02-booking-calendar.png"><img src="docs/assets/02-booking-calendar.png" alt="Pick a day and time"></a><br><b>Pick a day and time</b><br><sub>Live availability in the visitor's own time zone.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/03-admin-overview.png"><img src="docs/assets/03-admin-overview.png" alt="Admin overview"></a><br><b>Admin overview</b><br><sub>Bookings, upcoming meetings and event types at a glance.</sub></td><td width="50%"><a href="docs/assets/04-admin-bookings.png"><img src="docs/assets/04-admin-bookings.png" alt="Bookings"></a><br><b>Bookings</b><br><sub>Every booking with its status, guest and notes.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/05-event-types.png"><img src="docs/assets/05-event-types.png" alt="Event types"></a><br><b>Event types</b><br><sub>Durations, buffers, location, questions and confirmation rules.</sub></td><td width="50%"><a href="docs/assets/06-availability.png"><img src="docs/assets/06-availability.png" alt="Availability"></a><br><b>Availability</b><br><sub>Weekly hours per meeting type, with time zones.</sub></td></tr>
</table>

### How it works

A visitor picks a meeting type, Slotwise computes free slots from your weekly availability, buffers and existing bookings, and the booking is stored in your database with reminders and follow-ups sent by email.

```mermaid
flowchart LR
  A[Visitor opens /book] --> B[Choose event type]
  B --> C[Slots API<br/>availability - buffers - existing bookings - min notice]
  C --> D[Pick day + time in own time zone]
  D --> E[Enter details + custom answers]
  E --> F[(Postgres booking)]
  F --> G[Confirmation email]
  F --> H[Cron: reminders + follow-ups]
  F --> I[Admin: bookings, cancel, reschedule]
```

<sub>All media above was captured from a local run against seeded dummy data (fake names, `example.com` addresses). No SMTP server is configured, so no confirmation or reminder emails were sent; the 38 bookings were created by posting dummy guests to the public booking API.</sub>

## Table of contents

- [See it in action](#see-it-in-action)
- [Why Slotwise](#why-slotwise)
- [What you get](#what-you-get)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Time zones, done properly](#time-zones-done-properly)
- [Google Calendar](#google-calendar)
- [Email](#email)
- [Webhooks](#webhooks)
- [Scheduled jobs](#scheduled-jobs)
- [HTTP API](#http-api)
- [Data model](#data-model)
- [Theming the booking page](#theming-the-booking-page)
- [Security](#security)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project layout](#project-layout)
- [Known limits](#known-limits)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credit](#license-and-credit)

---

## Why Slotwise

Hosted schedulers are convenient until you need the data, the branding or the integration they do not sell you. Slotwise is a small, readable codebase you own outright.

| | Hosted scheduling SaaS | Slotwise |
|---|---|---|
| **Where bookings live** | Vendor's cloud | Your Postgres |
| **Branding** | Paid tier, limited | Every colour and word is yours (`app/book/theme.css`) |
| **Integrations** | Marketplace, per-seat pricing | Signed JSON webhooks to anything: Zapier, Make, n8n, your CRM |
| **Double bookings** | Hidden logic | One availability function, checked twice, plus a database lock |
| **Calendar** | OAuth app per user | One Google service account, no OAuth consent screen |
| **Cost** | Per seat, per month | Your server |
| **Code** | Closed | MIT, a few thousand lines of plain TypeScript you can read in an afternoon |

---

## What you get

**Public booking page (`/book`)**
- Four calm steps: meeting type, day and time, details, confirmation. A single meeting type skips straight to the calendar.
- Calendar greys out days the host never works and days beyond the booking horizon.
- Times are shown in the host's zone, with "10:30 PM Wed your time" for visitors elsewhere, read from the browser.
- Custom questions per meeting type (short text or paragraph, required or optional).
- Cancel link in every email (`/book/cancel?ref=…&email=…`), with an optional reason.
- Keyboard and screen-reader friendly: focus moves to each step's heading, `aria-pressed` on picks, reduced-motion respected, light and dark themes.
- UTM tags in the page URL travel with the booking into the database and your webhooks.

**Admin (`/admin`)**
- Dashboard: upcoming, today, completed, cancelled; the next ten meetings at a glance.
- Bookings list with search, status and date filters, and one-click confirm, complete, no-show and cancel.
- Meeting types: duration, buffers before and after, minimum notice, maximum days ahead, daily cap, location (video link, phone, in person, custom), colour, manual approval, custom questions.
- Weekly availability per meeting type plus date overrides (block a day or set special hours).
- Settings: brand name, page title and subtitle, reply-from and host alert addresses, reminder lead time, guest and host email switches, Google Calendar ID with a live connection test, test email.

**Engine**
- `computeSlots()`: one pure, unit-tested function decides which times are offered. The create route calls the same function again, so a time that was never listed can never be booked.
- Bookings of *every* meeting type block each other, with buffers, so a 60-minute call and a 15-minute call cannot overlap.
- A Postgres advisory lock serialises the final insert: two people clicking the same slot in the same second, exactly one wins (tested).
- Google Calendar busy blocks are subtracted when connected; if Google is slow or down, times are still offered from your own bookings.

---

## How it works

```mermaid
flowchart LR
  V[Visitor] -->|/book| P[Booking page]
  P -->|GET event-types, slots| API[(Next.js API)]
  P -->|POST create| API
  API -->|computeSlots twice + advisory lock| DB[(PostgreSQL)]
  API -->|free/busy, create event| G[Google Calendar]
  API -->|confirmation, host alert| M[SMTP]
  API -->|booking.created / cancelled / status_changed| W[Your webhooks]
  C[Scheduler] -->|Bearer CRON_SECRET| R[/api/cron/booking-reminders<br/>/api/cron/booking-followup/]
  R --> M
  A[Admin] -->|/admin| API
```

A booking request goes through four gates: input validation and rate limiting (10 per hour per IP), the same availability function the page used (`resolveSlot`), the daily cap, and finally `withSlotLock`, which takes a transaction-scoped advisory lock and re-checks for any overlap before inserting.

---

## Quick start

New to this? Follow the [step-by-step guide](docs/STEP_BY_STEP.md). It starts from an empty computer.

**Requirements:** Node.js 22+, PostgreSQL 14+ (16 recommended), or Docker.

```bash
git clone https://github.com/Adnanali5454/slotwise.git
cd slotwise
cp .env.example .env          # set ADMIN_PASSWORD, SESSION_SECRET, BOOKING_TIMEZONE
docker compose up -d db       # or point DATABASE_URL at your own Postgres
npm ci
npm run dev                   # http://localhost:3000/book
```

The schema creates itself on the first request, and a "30-Minute Meeting" type with Monday to Friday, 09:00 to 17:00 is seeded so the page works immediately (`BOOKING_SEED_DEFAULT=false` to skip).

Sign in at **http://localhost:3000/admin** with `ADMIN_PASSWORD`.

**Everything in Docker:**

```bash
docker compose --profile full up --build
```

---

## Configuration

All configuration is environment variables; see [`.env.example`](.env.example) for the annotated list. Settings changed in the admin are stored in the `booking_settings` table and override the environment defaults.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | | Postgres connection string (`?sslmode=require` enables TLS) |
| `ADMIN_PASSWORD` | yes | | Admin sign-in |
| `SESSION_SECRET` | yes | | 32+ random characters, signs the admin cookie |
| `NEXT_PUBLIC_APP_URL` | yes | | Public origin for links in emails and canonical URLs |
| `BOOKING_TIMEZONE` | | `UTC` | Host's IANA zone, e.g. `Europe/Berlin`; invalid values fall back to UTC with a warning |
| `BOOKING_TIMEZONE_LABEL` | | | Friendlier zone name in emails, e.g. `CET` |
| `BOOKING_BRAND_NAME` | | `Slotwise` | Default host or brand name |
| `BOOKING_HOST_EMAIL` | | | Where new-booking alerts go |
| `BOOKING_REF_PREFIX` | | `BK` | Reference prefix: `BK-7KQ2` |
| `BOOKING_SEED_DEFAULT` | | `true` | Seed a default meeting type on first boot |
| `BOOKING_FOLLOWUP_ENABLED` | | `true` | Thank-you email the day after a completed meeting |
| `NEXT_PUBLIC_BOOKING_NEWSLETTER_OPTION` | | `false` | Show an opt-in checkbox; the answer is sent in the webhook |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | | | Outgoing mail; without `SMTP_HOST` emails are logged, not sent |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | | | Default sender |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID` | | | Calendar sync |
| `BOOKING_WEBHOOK_URL`, `BOOKING_WEBHOOK_SECRET` | | | Outbound webhooks |
| `CRON_SECRET` | | | 16+ characters; protects the cron endpoints |
| `DATABASE_POOL_MAX` | | `10` | Connection pool size |

---

## Time zones, done properly

Scheduling bugs are almost always time-zone bugs, so Slotwise keeps one rule: **availability is wall-clock time in the host's zone** (`BOOKING_TIMEZONE`).

- "09:00 to 17:00 on Mondays" means 09:00 in Berlin, also across daylight-saving changes. `wallTimeToInstant()` converts with a two-pass offset correction and is tested against half-hour and DST zones.
- Bookings store real instants (`timestamptz`) plus the zone they were listed in.
- The page shows each slot in the host's zone and, when different, the visitor's own time from their browser.
- Emails format times in the booking's zone; set `BOOKING_TIMEZONE_LABEL` if you prefer "CET" to "GMT+1".

---

## Google Calendar

Optional. When connected, busy blocks on your calendar remove times from the page, and every confirmed booking becomes an event on it with the guest's name, email, reference and notes in the description (guests are not added as attendees, since a service account cannot invite outside people without Workspace domain-wide delegation; they get the confirmation email instead). For a video link, set a static Zoom or Meet link on the meeting type; it goes into the event and the emails.

1. Google Cloud Console → IAM → Service Accounts → create one, then **Keys → Add key → JSON**.
2. Put `client_email` in `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `private_key` in `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (literal `\n` sequences are fine).
3. In Google Calendar, share your calendar with the service-account address, permission **Make changes to events**.
4. Set the calendar ID (usually your email) in `GOOGLE_CALENDAR_ID` or in **Admin → Bookings → Settings**, then press **Test Calendar Connection**.

Authentication is a signed JWT exchanged for a one-hour token; no OAuth consent screen, no refresh tokens to store.

---

## Email

Slotwise sends four messages, all HTML with a plain layout you can restyle in `lib/booking-emails.ts`:

| Email | To | When |
|---|---|---|
| Confirmation | Guest | Booking confirmed (instantly, or when you approve a pending one) |
| New booking alert | Host | Every confirmed booking; reply-to is the guest |
| Cancellation | Guest | Guest cancels, or you cancel from the admin |
| Reminder | Guest | `reminder_hours` before the meeting (default 24) |
| Follow-up | Guest | The day after a meeting you mark completed |

Every guest-supplied value is HTML-escaped in the body, and display names are stripped of quotes, angle brackets and line breaks before they reach a header. Without `SMTP_HOST`, mail is rendered and logged so development needs no mail server.

---

## Webhooks

Set `BOOKING_WEBHOOK_URL` (one URL or several, comma-separated) to receive a JSON `POST` for every booking event.

```json
{
  "event": "booking.created",
  "sent_at": "2027-01-05T08:15:00.000Z",
  "data": {
    "booking_ref": "BK-7KQ2",
    "status": "confirmed",
    "event_type": "30-Minute Meeting",
    "event_type_slug": "30min",
    "start_time": "2027-01-05T08:45:00.000Z",
    "end_time": "2027-01-05T09:15:00.000Z",
    "timezone": "Europe/Berlin",
    "duration": 30,
    "guest_name": "Ada Example",
    "guest_email": "ada@example.com",
    "guest_phone": "",
    "guest_notes": "",
    "custom_answers": [],
    "newsletter_opt_in": false,
    "utm": { "utm_source": "newsletter" }
  }
}
```

Events: `booking.created`, `booking.cancelled` (with `reason` and `cancelled_by`: `guest` or `host`) and `booking.status_changed` (with `previous_status` and `status`).

**Verifying a request.** With `BOOKING_WEBHOOK_SECRET` set, each request carries `X-Slotwise-Signature: sha256=<hex>`, an HMAC-SHA256 of the raw body, plus `X-Slotwise-Event` and `X-Slotwise-Timestamp`:

```js
import crypto from "node:crypto"

function verify(rawBody, header, secret) {
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex")
  return header && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected))
}
```

Delivery is best effort with a 5-second timeout and no retries; a failing receiver never breaks a booking. Pipe it into a queue (n8n, Make, a serverless function) if you need guaranteed delivery.

---

## Scheduled jobs

Two endpoints, both requiring `Authorization: Bearer $CRON_SECRET` (they fail closed when the secret is missing or shorter than 16 characters):

| Endpoint | Suggested schedule | Does |
|---|---|---|
| `GET /api/cron/booking-reminders` | hourly, `0 * * * *` | Reminds guests whose meeting starts in `reminder_hours` (±1 h), once |
| `GET /api/cron/booking-followup` | daily, `0 10 * * *` | Thanks guests 20 to 28 hours after a meeting marked completed, once |

Any scheduler works: system cron with `curl`, GitHub Actions, Vercel Cron, Cloud Scheduler.

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://book.example.com/api/cron/booking-reminders
```

---

## HTTP API

**Public**

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/bookings/event-types` | Active types with `open_days`, host zone and brand name |
| `GET` | `/api/bookings/slots?eventTypeId=1&date=2027-01-05` | Slots for a day in the host's zone |
| `POST` | `/api/bookings/create` | `{ eventTypeSlug, date, time, guestName, guestEmail, guestPhone?, guestNotes?, customAnswers?, utm? }`; 409 when the time is gone; 10/hour/IP |
| `GET` | `/api/bookings/cancel?ref=&email=` | Look up a booking (reference and email must both match); 30/15 min/IP |
| `POST` | `/api/bookings/cancel` | `{ bookingRef, email, reason? }`; 10/15 min/IP |

**Admin** (signed `admin_session` cookie)

| Method | Path | Notes |
|---|---|---|
| `GET`, `PATCH` | `/api/admin/bookings` | List with filters; `PATCH { bookingId, action: confirm \| complete \| no_show \| cancel, reason? }` |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/admin/bookings/event-types` | Meeting types |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/admin/bookings/availability` | Weekly hours and date overrides |
| `GET`, `POST` | `/api/admin/bookings/settings` | `action: save \| google_disconnect \| test_calendar \| test_email` |

---

## Data model

| Table | Holds |
|---|---|
| `booking_event_types` | Meeting types: slug, duration, buffers, notice, horizon, daily cap, location, colour, approval, custom questions |
| `booking_availability` | Weekly hours per type (`day_of_week` 0 = Sunday, `HH:MM` wall-clock) |
| `booking_date_overrides` | Blocked dates or special hours per type |
| `bookings` | Guest, instants, zone, location, status (`confirmed`, `pending`, `cancelled`, `completed`, `no_show`), calendar ids, reminder and follow-up flags, UTM |
| `booking_settings` | Key/value settings edited in the admin |
| `rate_limits` | Fixed-window counters for the public endpoints |

The schema is created idempotently by `lib/schema.ts` before the first query; there is no migration step to remember.

---

## Theming the booking page

The public page uses plain CSS, scoped to `.bk-page`, so it never fights the admin's Tailwind:

- `app/book/theme.css`: every colour, font and radius as a CSS variable, with a dark variant under `prefers-color-scheme`.
- `app/book/book.css`: layout of the panel, calendar and slots.

Change `--accent`, `--accent-rgb` and `--accent-fill` to rebrand in one minute. Page title, subtitle and brand name come from the admin settings.

The booking flow is a single client component (`components/booking/booking-flow.tsx`) that you can drop into any page, with `prefill`, `firstEvent` and `thanksHref` props for landing pages.

---

## Security

- **Admin:** single owner, password from the environment, HttpOnly `SameSite=Lax` cookie holding an expiry signed with HMAC-SHA256; compared in constant time. The proxy turns unauthenticated `/admin` visits into a redirect and every admin route re-verifies the signature.
- **Public endpoints:** per-IP rate limits, strict date and time formats, email validation, and cancellation that requires both the reference and the guest's email.
- **Double booking:** availability re-checked server-side with the listing function, then a transaction-scoped advisory lock with a final overlap query.
- **Email:** guest text HTML-escaped; header names sanitised.
- **Cron:** bearer secret, constant-time comparison, fails closed.
- **SQL:** every value is a bind parameter; there is no string-built SQL.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

---

## Testing

```bash
npm run typecheck
npm test                                                     # unit tests
TEST_DATABASE_URL=postgres://app:app@localhost:5432/app_test npm test   # plus Postgres integration tests
```

69 tests cover slot computation (buffers, notice, overlaps, half-hour and DST zones), wall-time conversion, the calendar helpers, Google free/busy parsing, email escaping and headers, webhook signing and delivery failures, settings precedence, and a concurrent-booking race where exactly one of three simultaneous requests must win. CI runs typecheck, both suites against a Postgres service, and a production build.

---

## Deployment

Slotwise is a standard Next.js server (`output: "standalone"`).

- **Docker:** `docker build -t slotwise .` then run with your `.env`; the image serves on port 3000.
- **Any Node host:** `npm ci && npm run build && npm start`.
- **Vercel or similar:** works as is with a managed Postgres (Neon, Supabase, RDS); add the cron calls in your platform's scheduler.

Put it behind HTTPS, set `NEXT_PUBLIC_APP_URL` to the public origin, and point a subdomain such as `book.example.com` at it.

---

## Project layout

```
app/
  book/                 public booking page, cancel page, theme.css, book.css
  admin/bookings/       admin dashboard
  api/bookings/         public API: event types, slots, create, cancel
  api/admin/bookings/   admin API: bookings, event types, availability, settings
  api/cron/             reminders and follow-ups
components/
  booking/              booking flow, cancel flow, page hero
  admin/                admin client
  ui/                   shadcn/ui primitives
lib/
  booking-availability.ts   computeSlots(): the one source of truth for offered times
  booking-time.ts           wall-clock to instant conversion across zones
  booking-db.ts             schema, settings, day plans, slot lock
  booking-ui.ts             calendar and label helpers for the page
  booking-emails.ts         the five emails
  google-calendar.ts        service-account auth, events, free/busy
  webhooks.ts               signed outbound webhooks
  db.ts, schema.ts          tiny pg client and self-creating schema
tests/                  Vitest: unit and Postgres integration
```

---

## Known limits

Being upfront saves you time:

- **Needs Node.js 22+ and PostgreSQL 14+** (or Docker).
- **Without `SMTP_HOST`, emails are logged, not sent.** Set up SMTP before using it for real guests.
- **Google Calendar sync needs a Google Cloud service account** that you create.
- **Not built yet:** rescheduling from the guest's link, multiple hosts and round-robin, paid bookings, `.ics` attachments without Google Calendar, webhook retries with a delivery log, and an embeddable widget script.

Found a gap? [Open an issue](https://github.com/Adnanali5454/slotwise/issues).

## Roadmap

- [ ] Rescheduling from the guest's link (cancel and rebook in one step)
- [ ] Multiple hosts and round-robin assignment
- [ ] Paid bookings (Stripe Checkout before confirmation)
- [ ] `.ics` attachment on confirmations without Google Calendar
- [ ] Webhook retries with a delivery log in the admin
- [ ] Embeddable widget script for third-party sites

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Keep `npm run typecheck` and `npm test` green, add a test beside any change to slot logic, and never commit real guest data.

---

## License and credit

Released under the [MIT License](LICENSE). Copyright © 2026 **Syed Ali Adnan**.

You are free to use, modify and distribute this software, including commercially. If you use Slotwise or build on it, please credit **Syed Ali Adnan** with a link to [github.com/Adnanali5454](https://github.com/Adnanali5454) and keep the copyright notice in copies of the code.

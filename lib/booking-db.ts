import { sql } from "@/lib/db"
import { SITE_TZ } from "@/lib/timezone"
import { computeSlots, isOffered, type Interval, type Slot, type SlotRules } from "@/lib/booking-availability"
import { getBusyIntervals } from "@/lib/google-calendar"
import crypto from "crypto"
import { isGoogleConfigured } from "@/lib/google-calendar"
import { wallTimeToInstant } from "./booking-time"

/**
 * Initialize all booking-related database tables.
 * Call this from the health/init endpoint or on first admin load.
 */
export async function initializeBookingDatabase() {
  // Key/value settings edited from the admin (brand name, page copy, calendar id, ...).
  await sql`
    CREATE TABLE IF NOT EXISTS booking_settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `
  // ── Booking Event Types ────────────────────────────────────────────────────
  // Like Calendly "event types" — each defines a type of meeting
  await sql`
    CREATE TABLE IF NOT EXISTS booking_event_types (
      id              SERIAL PRIMARY KEY,
      slug            TEXT UNIQUE NOT NULL,
      name            TEXT NOT NULL,
      description     TEXT NOT NULL DEFAULT '',
      duration        INTEGER NOT NULL DEFAULT 30,          -- minutes
      buffer_before   INTEGER NOT NULL DEFAULT 0,           -- minutes
      buffer_after    INTEGER NOT NULL DEFAULT 15,          -- minutes
      max_per_day     INTEGER NOT NULL DEFAULT 10,          -- max bookings/day
      location_type   TEXT NOT NULL DEFAULT 'meeting_link', -- 'meeting_link' | 'phone' | 'in_person' | 'custom'
      location_value  TEXT NOT NULL DEFAULT '',             -- URL, phone, address, or custom text
      meeting_link    TEXT NOT NULL DEFAULT '',             -- optional Google Meet / Zoom link
      color           TEXT NOT NULL DEFAULT '#6366F1',
      active          BOOLEAN NOT NULL DEFAULT true,
      requires_confirmation BOOLEAN NOT NULL DEFAULT false, -- manual approval required
      min_notice      INTEGER NOT NULL DEFAULT 60,          -- min minutes before booking
      max_advance     INTEGER NOT NULL DEFAULT 60,          -- max days in advance
      custom_questions JSONB NOT NULL DEFAULT '[]',         -- [{label, required, type}]
      redirect_url    TEXT NOT NULL DEFAULT '',             -- after booking redirect
      sort_order      INTEGER NOT NULL DEFAULT 0,
      created_at      TIMESTAMP DEFAULT NOW(),
      updated_at      TIMESTAMP DEFAULT NOW()
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_event_types_active ON booking_event_types(active)`
  await sql`CREATE INDEX IF NOT EXISTS idx_event_types_slug ON booking_event_types(slug)`

  // ── Availability Rules ─────────────────────────────────────────────────────
  // Weekly recurring availability per event type (or global)
  await sql`
    CREATE TABLE IF NOT EXISTS booking_availability (
      id              SERIAL PRIMARY KEY,
      event_type_id   INTEGER REFERENCES booking_event_types(id) ON DELETE CASCADE,
      day_of_week     INTEGER NOT NULL,                     -- 0=Sun, 1=Mon ... 6=Sat
      start_time      TEXT NOT NULL DEFAULT '09:00',        -- HH:MM
      end_time        TEXT NOT NULL DEFAULT '17:00',        -- HH:MM
      is_available    BOOLEAN NOT NULL DEFAULT true,
      timezone        TEXT NOT NULL DEFAULT 'UTC',
      created_at      TIMESTAMP DEFAULT NOW()
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_availability_event ON booking_availability(event_type_id)`

  // ── Date Overrides ─────────────────────────────────────────────────────────
  // Block specific dates or set custom hours
  await sql`
    CREATE TABLE IF NOT EXISTS booking_date_overrides (
      id              SERIAL PRIMARY KEY,
      event_type_id   INTEGER REFERENCES booking_event_types(id) ON DELETE CASCADE,
      date            DATE NOT NULL,
      is_available    BOOLEAN NOT NULL DEFAULT false,       -- false = blocked
      start_time      TEXT,                                 -- custom hours if available
      end_time        TEXT,
      reason          TEXT NOT NULL DEFAULT '',
      created_at      TIMESTAMP DEFAULT NOW(),
      UNIQUE(event_type_id, date)
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_overrides_event ON booking_date_overrides(event_type_id, date)`

  // ── Bookings ───────────────────────────────────────────────────────────────
  await sql`
    CREATE TABLE IF NOT EXISTS bookings (
      id              SERIAL PRIMARY KEY,
      booking_ref     TEXT UNIQUE NOT NULL,                 -- human-readable ref e.g. BK-8F3K
      event_type_id   INTEGER NOT NULL REFERENCES booking_event_types(id),
      event_type_name TEXT NOT NULL,
      
      -- Guest info
      guest_name      TEXT NOT NULL,
      guest_email     TEXT NOT NULL,
      guest_phone     TEXT NOT NULL DEFAULT '',
      guest_notes     TEXT NOT NULL DEFAULT '',
      custom_answers  JSONB NOT NULL DEFAULT '[]',          -- [{label, answer}]
      
      -- Timing
      start_time      TIMESTAMP WITH TIME ZONE NOT NULL,
      end_time        TIMESTAMP WITH TIME ZONE NOT NULL,
      timezone        TEXT NOT NULL DEFAULT 'UTC',
      duration        INTEGER NOT NULL DEFAULT 30,
      
      -- Location
      location_type   TEXT NOT NULL DEFAULT 'meeting_link',
      location_value  TEXT NOT NULL DEFAULT '',
      meeting_link    TEXT NOT NULL DEFAULT '',
      
      -- Status
      status          TEXT NOT NULL DEFAULT 'confirmed',    -- 'confirmed' | 'pending' | 'cancelled' | 'completed' | 'no_show'
      cancellation_reason TEXT NOT NULL DEFAULT '',
      
      -- Google Calendar
      google_event_id TEXT,
      google_meet_link TEXT,
      
      -- Notifications
      confirmation_sent BOOLEAN NOT NULL DEFAULT false,
      reminder_sent   BOOLEAN NOT NULL DEFAULT false,
      
      created_at      TIMESTAMP DEFAULT NOW(),
      updated_at      TIMESTAMP DEFAULT NOW()
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_bookings_ref ON bookings(booking_ref)`
  await sql`CREATE INDEX IF NOT EXISTS idx_bookings_email ON bookings(guest_email)`
  await sql`CREATE INDEX IF NOT EXISTS idx_bookings_start ON bookings(start_time)`
  await sql`CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status)`
  await sql`CREATE INDEX IF NOT EXISTS idx_bookings_event_type ON bookings(event_type_id)`
  await sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS followup_sent_at TIMESTAMP`
  await sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS revenue DECIMAL(10,2) DEFAULT 0`
  await sql`UPDATE bookings SET revenue = 0 WHERE revenue IS NULL`

  await migrateBookingColumns()
}

export async function seedDefaultEventType() {
  const existing = await sql`SELECT id FROM booking_event_types LIMIT 1`
  if (existing.length > 0) return

  await sql`
    INSERT INTO booking_event_types (slug, name, description, duration, color, location_type, location_value, min_notice, max_advance)
    VALUES (
      '30min',
      '30-Minute Meeting',
      'A short introductory call. Pick a time that suits you.',
      30,
      '#6366F1',
      'meeting_link',
      '',
      60,
      60
    )
  `

  // Seed default availability (Mon-Fri 09:00-17:00 in BOOKING_TIMEZONE)
  const eventType = await sql`SELECT id FROM booking_event_types WHERE slug = '30min'`
  const etId = eventType[0].id

  for (const day of [1, 2, 3, 4, 5]) {
    await sql`
      INSERT INTO booking_availability (event_type_id, day_of_week, start_time, end_time, timezone)
      VALUES (${etId}, ${day}, '09:00', '17:00', ${SITE_TZ})
    `
  }
}

/** Columns added after the first version of the bookings table. Idempotent. */
export async function migrateBookingColumns() {
  await sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS utm JSONB NOT NULL DEFAULT '{}'`
}

export function generateBookingRef(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  const prefix = (process.env.BOOKING_REF_PREFIX || "BK").replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6) || "BK"
  let ref = `${prefix}-`
  const randomBytes = crypto.getRandomValues(new Uint8Array(4))
  for (let i = 0; i < 4; i++) {
    ref += chars[randomBytes[i] % chars.length]
  }
  return ref
}

/** Defaults come from the environment; anything saved in the admin overrides them. */
function defaultSettings() {
  return {
    emailFrom: process.env.MAIL_FROM_EMAIL || "no-reply@example.com",
    brandName: process.env.BOOKING_BRAND_NAME || "Slotwise",
    bookingPageTitle: "Schedule a Meeting",
    bookingPageSubtitle: "Choose a time that works for you",
    confirmationMessage: "Your meeting has been confirmed! Check your email for details.",
  }
}

export type BookingSettings = Awaited<ReturnType<typeof getBookingSettings>>

export async function getBookingSettings() {
  const d = defaultSettings()
  let settings: Record<string, string> = {}
  try {
    const rows = (await sql`SELECT key, value FROM booking_settings`) as { key: string; value: string }[]
    settings = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  } catch {
    // table not created yet: fall back to defaults
  }
  const calId = settings.google_calendar_id || process.env.GOOGLE_CALENDAR_ID || ""
  return {
    timezone: SITE_TZ,
    googleConnected: isGoogleConfigured() && !!calId,
    googleCalendarId: calId || "primary",
    emailFrom: settings.email_from || d.emailFrom,
    hostEmail: settings.host_email || process.env.BOOKING_HOST_EMAIL || "",
    brandName: settings.brand_name || d.brandName,
    bookingPageTitle: settings.booking_page_title || d.bookingPageTitle,
    bookingPageSubtitle: settings.booking_page_subtitle || d.bookingPageSubtitle,
    confirmationMessage: settings.confirmation_message || d.confirmationMessage,
    reminderHours: parseInt(settings.reminder_hours || "24") || 24,
    sendGuestEmail: settings.send_guest_email !== "false",
    sendHostEmail: settings.send_host_email !== "false",
  }
}

export async function saveBookingSetting(key: string, value: string) {
  await sql`
    INSERT INTO booking_settings (key, value, updated_at)
    VALUES (${key}, ${value}, NOW())
    ON CONFLICT (key) DO UPDATE SET value = ${value}, updated_at = NOW()
  `
}

/** The working window for an event type on a date, in the host's zone, or null when the day is closed. */
export interface DayPlan {
  dateStr: string
  startTime: string
  endTime: string
  hostTimezone: string
  eventType: { id: number; duration: number; buffer_before: number; buffer_after: number; min_notice: number }
}


/**
 * Which window the host works on this date for this event type, and in which zone. The zone of the
 * availability rule is the host's zone for that day; the booking create route uses the same answer, so a
 * slot is booked in the same zone it was listed in.
 */
export async function getDayPlan(eventTypeId: number, dateStr: string): Promise<DayPlan | null> {
  const dayOfWeek = new Date(`${dateStr}T12:00:00Z`).getUTCDay()
  const overrides = await sql`SELECT * FROM booking_date_overrides WHERE event_type_id = ${eventTypeId} AND date = ${dateStr}`
  if (overrides.length > 0 && !overrides[0].is_available) return null // day is blocked

  const avail = await sql`
    SELECT * FROM booking_availability WHERE event_type_id = ${eventTypeId} AND day_of_week = ${dayOfWeek} AND is_available = true`
  const dayOverridden = overrides.length > 0 && overrides[0].is_available && overrides[0].start_time

  let hostTimezone: string
  let startTime: string
  let endTime: string
  if (avail.length === 0) {
    const [{ count }] = (await sql`SELECT COUNT(*)::int AS count FROM booking_availability WHERE event_type_id = ${eventTypeId}`) as { count: number }[]
    if (count > 0 && !dayOverridden) return null // configured, but closed this day
    if (!dayOverridden && (dayOfWeek === 0 || dayOfWeek === 6)) return null // not configured at all: weekdays only
    hostTimezone = SITE_TZ
    startTime = "09:00"
    endTime = "17:00"
  } else {
    hostTimezone = SITE_TZ // one host zone (BOOKING_TIMEZONE), whatever zone an old availability rule was saved in
    startTime = avail[0].start_time
    endTime = avail[0].end_time
  }
  if (dayOverridden) {
    startTime = overrides[0].start_time
    endTime = overrides[0].end_time
  }

  const [eventType] = await sql`SELECT * FROM booking_event_types WHERE id = ${eventTypeId}`
  if (!eventType) return null
  return {
    dateStr,
    startTime: String(startTime).slice(0, 5),
    endTime: String(endTime).slice(0, 5),
    hostTimezone,
    eventType: {
      id: eventType.id,
      duration: eventType.duration,
      buffer_before: eventType.buffer_before || 0,
      buffer_after: eventType.buffer_after || 0,
      min_notice: eventType.min_notice || 60,
    },
  }
}

/** Everything that is already taking the host's time that day: bookings of ANY type, and Google Calendar busy blocks. */
export async function getBusyForPlan(plan: DayPlan): Promise<Interval[]> {
  const from = wallTimeToInstant(plan.dateStr, "00:00", plan.hostTimezone)
  const to = new Date(wallTimeToInstant(plan.dateStr, "23:59", plan.hostTimezone).getTime() + 60_000)
  // A day's worth of margin either side catches a booking that begins the evening before and runs over midnight.
  const rows = await sql`
    SELECT start_time, end_time FROM bookings
     WHERE status NOT IN ('cancelled') AND start_time < ${to.toISOString()} AND end_time > ${from.toISOString()}`
  const busy: Interval[] = (rows as { start_time: string; end_time: string }[]).map((b) => ({ start: new Date(b.start_time), end: new Date(b.end_time) }))
  try {
    const settings = await getBookingSettings()
    if (settings.googleConnected) {
      for (const b of await getBusyIntervals(settings.googleCalendarId, from, to)) busy.push(b)
    }
  } catch (err) {
    // Google is down or slow: offer times from our own bookings alone rather than none at all.
    console.warn("[booking] calendar busy times unavailable:", err instanceof Error ? err.message : err)
  }
  return busy
}

function slotRules(plan: DayPlan): SlotRules {
  return {
    dateStr: plan.dateStr,
    startTime: plan.startTime,
    endTime: plan.endTime,
    hostTimezone: plan.hostTimezone,
    duration: plan.eventType.duration,
    bufferBefore: plan.eventType.buffer_before,
    bufferAfter: plan.eventType.buffer_after,
    minNoticeMinutes: plan.eventType.min_notice,
  }
}

/** Time slots for an event type on a date ("YYYY-MM-DD" via a Date at midnight), as the booking page lists them. */
export async function getAvailableSlots(eventTypeId: number, date: Date, _timezone?: string): Promise<Slot[]> {
  const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  const plan = await getDayPlan(eventTypeId, dateStr)
  if (!plan) return []
  return computeSlots(slotRules(plan), await getBusyForPlan(plan), new Date())
}

export type ResolvedSlot = { ok: true; plan: DayPlan } | { ok: false; reason: "closed" | "taken" }

/**
 * The booking route's check, made with the same function the page used to list the slots: is this time
 * still offered? Returns the plan too, so the booking is stored in the zone the slot was listed in.
 */
export async function resolveSlot(eventTypeId: number, dateStr: string, timeStr: string): Promise<ResolvedSlot> {
  const plan = await getDayPlan(eventTypeId, dateStr)
  if (!plan) return { ok: false, reason: "closed" }
  const slots = computeSlots(slotRules(plan), await getBusyForPlan(plan), new Date())
  return isOffered(slots, timeStr) ? { ok: true, plan } : { ok: false, reason: slots.some((s) => s.time === timeStr) ? "taken" : "closed" }
}

/** Thrown when another booking took the time between the check and the insert. */
export class SlotTakenError extends Error {
  constructor() {
    super("That time was just taken")
  }
}

/**
 * Runs `insert` while holding a lock that serialises bookings, after checking again that nothing of ANY
 * event type overlaps the window (with its buffers). Two people booking the same time at once cannot both win.
 */
export async function withSlotLock<T>(window: { start: Date; end: Date; bufferBefore: number; bufferAfter: number }, insert: (tx: (s: TemplateStringsArray, ...v: any[]) => Promise<any[]>) => Promise<T>): Promise<T> {
  return sql.transaction(async (tx: (s: TemplateStringsArray, ...v: any[]) => Promise<any[]>) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('bookings'))`
    const from = new Date(window.start.getTime() - window.bufferBefore * 60_000)
    const to = new Date(window.end.getTime() + window.bufferAfter * 60_000)
    const clash = await tx`SELECT id FROM bookings WHERE status NOT IN ('cancelled') AND start_time < ${to.toISOString()} AND end_time > ${from.toISOString()} LIMIT 1`
    if (clash.length > 0) throw new SlotTakenError()
    return insert(tx)
  })
}

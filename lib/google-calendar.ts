/**
 * Google Calendar integration — Service Account authentication.
 *
 * Required env vars (in .env or your host's environment settings):
 *   GOOGLE_SERVICE_ACCOUNT_EMAIL       — e.g. my-sa@project.iam.gserviceaccount.com
 *   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY — the PEM key from the JSON key file
 *                                        (paste the full -----BEGIN PRIVATE KEY----- block;
 *                                         escaped \n newlines are handled below)
 *
 * Setup steps:
 *   1. Google Cloud Console → IAM → Service Accounts → create or select your SA
 *   2. Keys tab → Add Key → JSON → download the file
 *   3. Copy "client_email" to GOOGLE_SERVICE_ACCOUNT_EMAIL
 *   4. Copy "private_key" to GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
 *   5. Open Google Calendar → share your calendar with the SA email
 *      (give "Make changes to events" permission)
 *   6. In Admin → Bookings → Settings, set the Calendar ID to your email address
 *      or the specific calendar ID from Google Calendar settings
 */

import { createSign } from "crypto"

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
const GOOGLE_CALENDAR_BASE = "https://www.googleapis.com/calendar/v3"

function serviceAccount() {
  return {
    service_account_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "",
    service_account_private_key: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "",
  }
}

export function isGoogleConfigured(): boolean {
  const { service_account_email, service_account_private_key } = serviceAccount()
  return !!(service_account_email && service_account_private_key)
}

export async function getServiceAccountEmail(): Promise<string> {
  return serviceAccount().service_account_email
}

async function getServiceAccountToken(): Promise<string> {
  const { service_account_email, service_account_private_key } = serviceAccount()
  if (!service_account_email || !service_account_private_key) {
    throw new Error("Google Calendar service account not configured")
  }
  const email = service_account_email
  // Hosts often store the key with literal \n: convert to real newlines
  const privateKey = service_account_private_key.replace(/\\n/g, "\n")

  const now = Math.floor(Date.now() / 1000)
  const header  = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")
  const payload = Buffer.from(JSON.stringify({
    iss:   email,
    scope: "https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/calendar.events",
    aud:   GOOGLE_TOKEN_URL,
    iat:   now,
    exp:   now + 3600,
  })).toString("base64url")

  const unsigned = `${header}.${payload}`
  const sign = createSign("RSA-SHA256")
  sign.update(unsigned)
  const signature = sign.sign(privateKey, "base64url")
  const jwt = `${unsigned}.${signature}`

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion:  jwt,
    }),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Service account token failed: ${err}`)
  }

  const data = await res.json()
  return data.access_token
}

// ─── Calendar Event Types ──────────────────────────────────────────────────────

export interface CalendarEventInput {
  summary:       string
  description:   string
  startTime:     string   // ISO 8601
  endTime:       string   // ISO 8601
  timezone:      string
  attendeeEmail?: string  // not used — service accounts can't invite externals without Domain-Wide Delegation
  attendeeName?:  string
  location?:     string
  meetingLink?:  string
}

// ─── Calendar Operations ───────────────────────────────────────────────────────

export async function createCalendarEvent(
  calendarId: string,
  event: CalendarEventInput
) {
  const accessToken = await getServiceAccountToken()

  const eventBody: any = {
    summary:     event.summary,
    description: event.description,
    start: { dateTime: event.startTime, timeZone: event.timezone },
    end:   { dateTime: event.endTime,   timeZone: event.timezone },
    // No attendees — service accounts cannot invite external users without Domain-Wide Delegation.
    // No conferenceData — hangoutsMeet only works with Google Workspace, not personal Gmail.
    // Use a static meeting link in the event type settings instead.
    reminders: {
      useDefault: true,
    },
  }

  if (event.location)    eventBody.location = event.location
  if (event.meetingLink)
    eventBody.description = `${event.description}\n\nMeeting Link: ${event.meetingLink}`

  const url = `${GOOGLE_CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events`

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(eventBody),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Calendar event creation failed: ${err}`)
  }

  return res.json()
}

export async function deleteCalendarEvent(
  calendarId: string,
  eventId: string
) {
  const accessToken = await getServiceAccountToken()

  const res = await fetch(
    `${GOOGLE_CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${eventId}?sendUpdates=all`,
    { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } }
  )

  if (!res.ok && res.status !== 404) {
    const err = await res.text()
    throw new Error(`Calendar event deletion failed: ${err}`)
  }

  return true
}

export async function updateCalendarEvent(
  calendarId: string,
  eventId: string,
  event: Partial<CalendarEventInput>
) {
  const accessToken = await getServiceAccountToken()

  const res = await fetch(
    `${GOOGLE_CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${eventId}?sendUpdates=all`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(event.summary   && { summary: event.summary }),
        ...(event.startTime && event.timezone && { start: { dateTime: event.startTime, timeZone: event.timezone } }),
        ...(event.endTime   && event.timezone && { end:   { dateTime: event.endTime,   timeZone: event.timezone } }),
      }),
    }
  )

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Calendar event update failed: ${err}`)
  }

  return res.json()
}


// ─── Busy times ────────────────────────────────────────────────────────────────

export interface BusyInterval {
  start: Date
  end: Date
}

/** The busy blocks Google reports for one calendar, from a freeBusy response. Pure, so it can be tested without Google. */
export function parseFreeBusy(json: unknown, calendarId: string): BusyInterval[] {
  const cal = (json as { calendars?: Record<string, { busy?: { start: string; end: string }[] }> } | null)?.calendars?.[calendarId]
  const out: BusyInterval[] = []
  for (const b of cal?.busy ?? []) {
    const start = new Date(b.start)
    const end = new Date(b.end)
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start) out.push({ start, end })
  }
  return out
}

const busyCache = new Map<string, { at: number; busy: BusyInterval[] }>()
const BUSY_TTL_MS = 60_000

/**
 * Busy blocks on the host's calendar between two instants, so a time that is taken on the calendar is not
 * offered. Held for 60 seconds per range. Throws when Google cannot be reached; the caller decides what to do
 * (the booking pages fall back to the bookings table alone).
 */
export async function getBusyIntervals(calendarId: string, from: Date, to: Date): Promise<BusyInterval[]> {
  const key = `${calendarId}|${from.toISOString()}|${to.toISOString()}`
  const hit = busyCache.get(key)
  if (hit && Date.now() - hit.at < BUSY_TTL_MS) return hit.busy
  if (busyCache.size > 200) busyCache.clear()

  const accessToken = await getServiceAccountToken()
  const res = await fetch(`${GOOGLE_CALENDAR_BASE}/freeBusy`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: calendarId }] }),
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) throw new Error(`freeBusy failed: ${res.status} ${await res.text()}`)
  const busy = parseFreeBusy(await res.json(), calendarId)
  busyCache.set(key, { at: Date.now(), busy })
  return busy
}

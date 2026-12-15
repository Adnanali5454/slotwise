import { sameClock, timeIn, wallTimeToInstant } from "@/lib/booking-time"

/**
 * Pure helpers for the booking page (app/book): the calendar, which
 * days can be picked, and how times are labelled for the host and the
 * visitor. Unit-tested.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** A calendar day as "2026-10-01" (the day as the visitor sees it, not UTC). */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** "Thu, October 1, 2026". */
export function longDate(d: Date): string {
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

/** The day an instant falls on in a given zone, as "Thu, October 1, 2026". */
export function longDateIn(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "long", day: "numeric", year: "numeric" }).format(instant)
}

/** "9:30 AM" for an instant in a given zone. */
export function clockIn(instant: Date, timeZone: string): string {
  return instant.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
}

/** The visitor's own IANA zone from the browser, or the fallback when it can't be read. */
export function browserTimeZone(fallback = "UTC"): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback
  } catch {
    return fallback
  }
}

/** "October 2026". */
export function monthTitle(year: number, month: number): string {
  return `${MONTHS[month]} ${year}`
}

/** "09:00" → "9:00 AM"; anything that isn't HH:MM comes back as written. */
export function slotLabel(time: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!m) return time
  const h = Number(m[1])
  if (h > 23 || Number(m[2]) > 59) return time
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`
}

/** The month's days, with nulls before the 1st so it starts on its weekday (Sunday first). */
export function monthCells(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  return [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1))]
}

/** Midnight at the start of `d`. */
function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/**
 * Whether a day can be picked: not in the past, not further ahead than the
 * meeting allows, and on one of the weekdays the host opens (0 = Sunday;
 * Monday to Friday by default). The server has the final word on hours.
 */
export function isBookableDay(day: Date, today: Date, maxAdvanceDays = 60, openDays: readonly number[] = [1, 2, 3, 4, 5]): boolean {
  const d = startOfDay(day)
  const t = startOfDay(today)
  if (d < t) return false
  const last = new Date(t.getFullYear(), t.getMonth(), t.getDate() + Math.max(0, maxAdvanceDays))
  if (d > last) return false
  return openDays.includes(d.getDay())
}

/** Which way the calendar can page from the month shown: never before this month, never past the last bookable day. */
export function monthNav(year: number, month: number, today: Date, maxAdvanceDays = 60): { prev: boolean; next: boolean } {
  const shown = year * 12 + month
  const now = today.getFullYear() * 12 + today.getMonth()
  const lastDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + Math.max(0, maxAdvanceDays))
  const last = lastDay.getFullYear() * 12 + lastDay.getMonth()
  return { prev: shown > now, next: shown < last }
}

/** "Europe/Berlin" → "Berlin (GMT+1)"; an unknown zone comes back as written. */
export function tzLabel(tz: string, at: Date = new Date()): string {
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value
    const city = tz.split("/").pop()!.replace(/_/g, " ")
    return offset ? `${city} (${offset})` : city
  } catch {
    return tz
  }
}

/**
 * The slot in the visitor's own time, when that differs from the host's:
 * "10:30 PM your time", with the day when it falls on another one ("10:30 PM
 * Wed your time"). Empty when both read the same.
 */
export function visitorTime(dateStr: string, time: string, hostTz: string, visitorTz: string): string {
  try {
    const at = wallTimeToInstant(dateStr, time, hostTz)
    if (Number.isNaN(at.getTime()) || sameClock(at, hostTz, visitorTz)) return ""
    const theirDay = new Intl.DateTimeFormat("en-CA", { timeZone: visitorTz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at)
    const weekday = theirDay !== dateStr ? ` ${new Intl.DateTimeFormat("en-US", { timeZone: visitorTz, weekday: "short" }).format(at)}` : ""
    return `${timeIn(at, visitorTz)}${weekday} your time`
  } catch {
    return ""
  }
}

export type LocationType = "meeting_link" | "phone" | "in_person" | string

/** How the meeting happens, in two words: "Video call", "Phone", "In person". */
export function locationKind(type: LocationType): string {
  return type === "meeting_link" ? "Video call" : type === "phone" ? "Phone" : "In person"
}

/** Where, for the summary: a video link is sent later; a phone or place shows its detail. */
export function locationDetail(type: LocationType, value?: string | null): string {
  if (type === "meeting_link") return "A video link comes with the confirmation"
  const v = value?.trim()
  if (type === "phone") return v || "Phone call"
  return v || "In person"
}

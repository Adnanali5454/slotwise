/**
 * Which times on a day can be booked. One pure function, so the page that lists
 * slots and the route that creates a booking cannot disagree: the first calls it
 * to draw the list, the second calls it again to check that the chosen time is
 * still on it.
 *
 * Times are wall-clock times in the HOST's time zone (the zone of the day's
 * availability rule), turned into instants with wallTimeToInstant, which does
 * not depend on the server's own zone.
 *
 * A slot is unavailable when it, plus the event's buffer before and after, would
 * touch anything that is already busy: a booking of ANY event type (the host can
 * only be in one meeting) or a busy block on the host's Google Calendar.
 */
import { wallTimeToInstant } from "@/lib/booking-time"

export interface Interval {
  start: Date
  end: Date
}

export interface SlotRules {
  /** "YYYY-MM-DD", the date in the host's time zone. */
  dateStr: string
  /** Working window as "HH:MM" in the host's zone. */
  startTime: string
  endTime: string
  hostTimezone: string
  /** Minutes. */
  duration: number
  bufferBefore: number
  bufferAfter: number
  /** A slot starting sooner than this from `now` is not offered at all. */
  minNoticeMinutes: number
}

export interface Slot {
  time: string
  available: boolean
}

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}
const pad = (n: number) => n.toString().padStart(2, "0")

export function computeSlots(rules: SlotRules, busy: Interval[], now: Date): Slot[] {
  const startMinutes = toMinutes(rules.startTime)
  const endMinutes = toMinutes(rules.endTime)
  const step = Math.max(5, rules.duration + rules.bufferAfter)
  const slots: Slot[] = []
  for (let m = startMinutes; m + rules.duration <= endMinutes; m += step) {
    const time = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
    const start = wallTimeToInstant(rules.dateStr, time, rules.hostTimezone)
    if (start.getTime() - now.getTime() < rules.minNoticeMinutes * 60_000) continue
    const end = new Date(start.getTime() + rules.duration * 60_000)
    const windowStart = start.getTime() - rules.bufferBefore * 60_000
    const windowEnd = end.getTime() + rules.bufferAfter * 60_000
    const taken = busy.some((b) => windowStart < b.end.getTime() && windowEnd > b.start.getTime())
    slots.push({ time, available: !taken })
  }
  return slots
}

/** True when `time` is on the list and free. */
export const isOffered = (slots: Slot[], time: string): boolean => slots.some((s) => s.time === time && s.available)

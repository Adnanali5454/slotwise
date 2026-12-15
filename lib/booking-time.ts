/**
 * Booking times. Availability is set as the host's wall-clock times
 * ("09:00" in Europe/Berlin), so every slot has to be turned into a real
 * instant in the host's timezone: for the server (slots, bookings) and for
 * the booking page (showing a visitor the slot in their own time). Pure,
 * built on Intl, so it runs the same in Node and every browser, and is
 * unit-tested across daylight-saving changes.
 */

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

/** How far `tz` is ahead of UTC at `instant`, in milliseconds. */
export function tzOffsetMs(instant: Date, tz: string): number {
  let f = partsFormatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
    partsFormatters.set(tz, f)
  }
  const get: Record<string, number> = {}
  for (const p of f.formatToParts(instant)) if (p.type !== "literal") get[p.type] = Number(p.value)
  const wallAsUtc = Date.UTC(get.year, get.month - 1, get.day, get.hour % 24, get.minute, get.second)
  return wallAsUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/**
 * "2026-10-01" + "09:00" read as a wall-clock time in `tz`, as an instant.
 * Two passes, so a time near a daylight-saving change uses the offset in
 * force at that time. A time that a change skips or repeats resolves to a
 * neighbouring valid instant (which one depends on the zone; the tests pin
 * them); availability windows don't sit in those small-hours gaps.
 *
 * Unlike the version it replaces, this never parses a formatted string
 * with new Date(), so it doesn't depend on the process's own timezone (the
 * site sets TZ=UTC, but tests and scripts may not).
 */
export function wallTimeToInstant(dateStr: string, timeStr: string, tz: string): Date {
  const guess = Date.parse(`${dateStr}T${timeStr}:00Z`)
  const first = guess - tzOffsetMs(new Date(guess), tz)
  return new Date(guess - tzOffsetMs(new Date(first), tz))
}

/** A slot's time as the visitor will read it ("11:30 PM"), in their timezone. */
export function timeIn(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(instant)
}

/** Whether two timezones show the same clock time at `instant` (no need to show both). */
export function sameClock(instant: Date, a: string, b: string): boolean {
  return tzOffsetMs(instant, a) === tzOffsetMs(instant, b)
}

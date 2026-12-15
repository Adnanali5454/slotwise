/**
 * Shared timezone for the whole site: configured with BOOKING_TIMEZONE (IANA name, default UTC).
 * Used for server-side "today" calculations and date display.
 */
function resolveZone(value: string | undefined): string {
  const tz = (value || "").trim()
  if (!tz) return "UTC"
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return tz
  } catch {
    console.warn(`[timezone] BOOKING_TIMEZONE "${tz}" is not a valid IANA zone; using UTC`)
    return "UTC"
  }
}

export const SITE_TZ = resolveZone(process.env.BOOKING_TIMEZONE)

/**
 * Get the start and end of "today" in the site's timezone.
 * Returns ISO strings suitable for SQL comparisons against UTC timestamps.
 */
export function getTodayBounds(): { todayStart: string; todayEnd: string } {
  const now = new Date()
  // Get current date string in site timezone (e.g. "2/23/2026")
  const dateInTz = now.toLocaleDateString("en-US", { timeZone: SITE_TZ })
  // Parse back to get midnight in site timezone
  const [month, day, year] = dateInTz.split("/").map(Number)

  // Build start/end in site timezone using two-pass DST correction
  const startLocal = new Date(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00`)
  const endLocal = new Date(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T23:59:59.999`)

  // Get the UTC offset for the site timezone on this date
  const refStr = startLocal.toLocaleString("en-US", { timeZone: SITE_TZ })
  const refDate = new Date(refStr)
  const offsetMs = startLocal.getTime() - refDate.getTime()

  const todayStart = new Date(startLocal.getTime() + offsetMs).toISOString()
  const todayEnd = new Date(endLocal.getTime() + offsetMs).toISOString()

  return { todayStart, todayEnd }
}

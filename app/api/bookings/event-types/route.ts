import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { getBookingSettings } from "@/lib/booking-db"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/bookings/event-types  — returns active event types for public booking page
export async function GET() {
  try {
    const [eventTypes, availability, settings] = await Promise.all([
      sql`
        SELECT id, slug, name, description, duration, color, location_type, location_value, meeting_link,
               min_notice, max_advance, custom_questions, requires_confirmation
        FROM booking_event_types
        WHERE active = true
        ORDER BY sort_order ASC, id ASC
      `,
      sql`SELECT event_type_id, day_of_week FROM booking_availability WHERE is_available = true`,
      getBookingSettings(),
    ])
    // Weekdays each type is open on, so the calendar greys out closed days. No rules: Monday to Friday.
    const openDays = new Map<number, Set<number>>()
    for (const a of availability as { event_type_id: number; day_of_week: number }[]) {
      if (!openDays.has(a.event_type_id)) openDays.set(a.event_type_id, new Set())
      openDays.get(a.event_type_id)!.add(a.day_of_week)
    }
    const withDays = (eventTypes as { id: number }[]).map((et) => ({
      ...et,
      open_days: openDays.has(et.id) ? [...openDays.get(et.id)!].sort() : [1, 2, 3, 4, 5],
    }))
    return NextResponse.json({
      eventTypes: withDays,
      hostTimezone: settings.timezone,
      brandName: settings.brandName,
      page: { title: settings.bookingPageTitle, subtitle: settings.bookingPageSubtitle },
    })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

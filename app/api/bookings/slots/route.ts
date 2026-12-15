import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { SITE_TZ } from "@/lib/timezone"
import { getAvailableSlots } from "@/lib/booking-db"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/bookings/slots?eventTypeId=1&date=2026-02-20&timezone=Europe/Berlin
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const eventTypeSlug = searchParams.get("slug")
    const eventTypeId = searchParams.get("eventTypeId")
    const dateStr = searchParams.get("date")
    const timezone = searchParams.get("timezone") || SITE_TZ

    if (!dateStr) {
      return NextResponse.json({ error: "date is required" }, { status: 400 })
    }

    // Resolve event type
    let etId: number
    if (eventTypeId) {
      etId = parseInt(eventTypeId)
    } else if (eventTypeSlug) {
      const rows = await sql`
        SELECT id FROM booking_event_types WHERE slug = ${eventTypeSlug} AND active = true
      `
      if (rows.length === 0) return NextResponse.json({ error: "Event type not found" }, { status: 404 })
      etId = rows[0].id
    } else {
      return NextResponse.json({ error: "eventTypeId or slug required" }, { status: 400 })
    }

    const date = new Date(dateStr + "T00:00:00")
    const slots = await getAvailableSlots(etId, date, timezone)

    return NextResponse.json({ slots, date: dateStr })
  } catch (err: any) {
    console.error("Slots API error:", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

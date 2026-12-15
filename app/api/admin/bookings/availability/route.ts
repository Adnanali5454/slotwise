import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { SITE_TZ } from "@/lib/timezone"
import { requireAdmin } from "@/lib/admin-auth"
import { validateInt } from "@/lib/validation"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/admin/bookings/availability?eventTypeId=1
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  const { searchParams } = new URL(request.url)
  const eventTypeIdParam = searchParams.get("eventTypeId")

  if (!eventTypeIdParam) {
    return NextResponse.json({ error: "eventTypeId required" }, { status: 400 })
  }

  const eventTypeId = validateInt(eventTypeIdParam, 0, 0)

  try {
    const avail = await sql`
      SELECT * FROM booking_availability
      WHERE event_type_id = ${eventTypeId}
      ORDER BY day_of_week ASC
    `
    const overrides = await sql`
      SELECT * FROM booking_date_overrides
      WHERE event_type_id = ${eventTypeId}
      ORDER BY date ASC
    `
    return NextResponse.json({ availability: avail, overrides })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// POST /api/admin/bookings/availability
// Replaces all availability for an event type
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { eventTypeId, availability, timezone } = await request.json()
    // availability: [{dayOfWeek: 0-6, startTime: "09:00", endTime: "17:00", isAvailable: bool}]

    if (!eventTypeId) return NextResponse.json({ error: "eventTypeId required" }, { status: 400 })

    // Delete existing
    await sql`DELETE FROM booking_availability WHERE event_type_id = ${eventTypeId}`

    // Insert new
    for (const a of availability) {
      await sql`
        INSERT INTO booking_availability (event_type_id, day_of_week, start_time, end_time, is_available, timezone)
        VALUES (${eventTypeId}, ${a.dayOfWeek}, ${a.startTime || "09:00"}, ${a.endTime || "17:00"}, ${a.isAvailable !== false}, ${timezone || SITE_TZ})
      `
    }

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// POST /api/admin/bookings/availability/overrides
export async function PUT(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { eventTypeId, date, isAvailable, startTime, endTime, reason } = await request.json()

    if (!eventTypeId || !date) {
      return NextResponse.json({ error: "eventTypeId and date required" }, { status: 400 })
    }

    await sql`
      INSERT INTO booking_date_overrides (event_type_id, date, is_available, start_time, end_time, reason)
      VALUES (${eventTypeId}, ${date}, ${isAvailable !== false}, ${startTime || null}, ${endTime || null}, ${reason || ""})
      ON CONFLICT (event_type_id, date) DO UPDATE SET
        is_available = ${isAvailable !== false},
        start_time = ${startTime || null},
        end_time = ${endTime || null},
        reason = ${reason || ""}
    `
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// DELETE /api/admin/bookings/availability/overrides?id=1
export async function DELETE(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })
    await sql`DELETE FROM booking_date_overrides WHERE id = ${validateInt(id, 0, 0)}`
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

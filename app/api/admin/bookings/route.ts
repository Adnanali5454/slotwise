import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { getBookingSettings } from "@/lib/booking-db"
import { deleteCalendarEvent } from "@/lib/google-calendar"
import { sendCancellationEmail } from "@/lib/booking-emails"
import { validateInt } from "@/lib/validation"
import { sendBookingWebhook } from "@/lib/webhooks"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/admin/bookings — list all bookings with filters
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { searchParams } = new URL(request.url)
    const statusVal = searchParams.get("status") || null
    const eventTypeIdVal = searchParams.get("eventTypeId") ? validateInt(searchParams.get("eventTypeId"), 0, 0) : null
    const searchLike = searchParams.get("search") ? `%${searchParams.get("search")}%` : null
    const fromVal = searchParams.get("from") ? new Date(searchParams.get("from")!).toISOString() : null
    const toVal = searchParams.get("to") ? new Date(searchParams.get("to")!).toISOString() : null
    const limit = validateInt(searchParams.get("limit"), 50, 1, 200)
    const offset = validateInt(searchParams.get("offset"), 0, 0)

    // Use IS NULL trick so each filter is optional — compatible with neon tagged template literals
    const bookings = await sql`
      SELECT b.*, et.name AS et_name, et.color AS et_color, et.duration AS et_duration
      FROM bookings b
      JOIN booking_event_types et ON b.event_type_id = et.id
      WHERE (${statusVal}::text IS NULL OR b.status = ${statusVal}::text)
        AND (${eventTypeIdVal}::int IS NULL OR b.event_type_id = ${eventTypeIdVal}::int)
        AND (${searchLike}::text IS NULL
             OR b.guest_name ILIKE ${searchLike}
             OR b.guest_email ILIKE ${searchLike}
             OR b.booking_ref ILIKE ${searchLike})
        AND (${fromVal}::timestamptz IS NULL OR b.start_time >= ${fromVal}::timestamptz)
        AND (${toVal}::timestamptz IS NULL OR b.start_time <= ${toVal}::timestamptz)
      ORDER BY b.start_time DESC
      LIMIT ${limit} OFFSET ${offset}
    `

    const countResult = await sql`
      SELECT COUNT(*) as total
      FROM bookings b
      WHERE (${statusVal}::text IS NULL OR b.status = ${statusVal}::text)
        AND (${eventTypeIdVal}::int IS NULL OR b.event_type_id = ${eventTypeIdVal}::int)
        AND (${searchLike}::text IS NULL
             OR b.guest_name ILIKE ${searchLike}
             OR b.guest_email ILIKE ${searchLike}
             OR b.booking_ref ILIKE ${searchLike})
        AND (${fromVal}::timestamptz IS NULL OR b.start_time >= ${fromVal}::timestamptz)
        AND (${toVal}::timestamptz IS NULL OR b.start_time <= ${toVal}::timestamptz)
    `
    const total = parseInt(countResult[0].total)

    return NextResponse.json({ bookings, total, limit, offset })
  } catch (err: any) {
    console.error("Admin bookings GET error:", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// PATCH /api/admin/bookings — update booking status
export async function PATCH(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { bookingId, action, reason } = await request.json()

    if (!bookingId || !action) {
      return NextResponse.json({ error: "bookingId and action required" }, { status: 400 })
    }

    const bookings = await sql`SELECT * FROM bookings WHERE id = ${bookingId}`
    if (bookings.length === 0) return NextResponse.json({ error: "Booking not found" }, { status: 404 })
    const booking = bookings[0]

    if (action === "cancel") {
      await sql`
        UPDATE bookings SET status = 'cancelled', cancellation_reason = ${reason || "Cancelled by host"}, updated_at = NOW()
        WHERE id = ${bookingId}
      `
      const settings = await getBookingSettings()
      if (settings.googleConnected && booking.google_event_id) {
        try { await deleteCalendarEvent(settings.googleCalendarId, booking.google_event_id) } catch (e) { console.error("[bookings] calendar delete error:", e) }
      }
      try {
        await sendCancellationEmail(
          booking.guest_email, booking.guest_name, settings.brandName, settings.emailFrom,
          booking.event_type_name, new Date(booking.start_time), booking.timezone, booking.booking_ref, true
        )
      } catch (e) {
        console.error("[bookings] cancellation email error:", e)
      }
    } else if (action === "confirm") {
      await sql`UPDATE bookings SET status = 'confirmed', updated_at = NOW() WHERE id = ${bookingId}`
    } else if (action === "complete") {
      await sql`UPDATE bookings SET status = 'completed', updated_at = NOW() WHERE id = ${bookingId}`
    } else if (action === "no_show") {
      await sql`UPDATE bookings SET status = 'no_show', updated_at = NOW() WHERE id = ${bookingId}`
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }

    sendBookingWebhook(action === "cancel" ? "booking.cancelled" : "booking.status_changed", {
      booking_ref: booking.booking_ref,
      event_type: booking.event_type_name,
      start_time: new Date(booking.start_time).toISOString(),
      guest_name: booking.guest_name,
      guest_email: booking.guest_email,
      previous_status: booking.status,
      status: { cancel: "cancelled", confirm: "confirmed", complete: "completed", no_show: "no_show" }[action as string],
      ...(action === "cancel" ? { reason: reason || "Cancelled by host", cancelled_by: "host" } : {}),
    }).catch(() => {})

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

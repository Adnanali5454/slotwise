import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { getBookingSettings } from "@/lib/booking-db"
import { deleteCalendarEvent } from "@/lib/google-calendar"
import { sendCancellationEmail } from "@/lib/booking-emails"
import { sendBookingWebhook } from "@/lib/webhooks"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { getClientIp, rateLimit } from "@/lib/rate-limit"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// POST /api/bookings/cancel
export async function POST(request: Request) {
  try {
    const limit = await rateLimit(`booking-cancel:${getClientIp(request)}`, 10, 15 * 60 * 1000)
    if (!limit.success) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 })

    const { bookingRef, email, reason } = await request.json()
    if (typeof bookingRef !== "string" || typeof email !== "string") return NextResponse.json({ error: "bookingRef and email required" }, { status: 400 })

    if (!bookingRef || !email) {
      return NextResponse.json({ error: "bookingRef and email required" }, { status: 400 })
    }

    // Find booking
    const bookings = await sql`
      SELECT * FROM bookings
      WHERE booking_ref = ${bookingRef}
        AND LOWER(guest_email) = ${email.toLowerCase()}
    `

    if (bookings.length === 0) {
      return NextResponse.json({ error: "Booking not found or email doesn't match" }, { status: 404 })
    }

    const booking = bookings[0]

    if (booking.status === "cancelled") {
      return NextResponse.json({ error: "Booking is already cancelled" }, { status: 400 })
    }

    if (booking.status === "completed") {
      return NextResponse.json({ error: "Cannot cancel a completed meeting" }, { status: 400 })
    }

    // Check if meeting is in the past
    if (new Date(booking.start_time) < new Date()) {
      return NextResponse.json({ error: "Cannot cancel a meeting that has already started" }, { status: 400 })
    }

    // Update status
    await sql`
      UPDATE bookings
      SET status = 'cancelled', cancellation_reason = ${reason || "Cancelled by guest"}, updated_at = NOW()
      WHERE id = ${booking.id}
    `

    sendBookingWebhook("booking.cancelled", {
      booking_ref: booking.booking_ref,
      event_type: booking.event_type_name,
      start_time: new Date(booking.start_time).toISOString(),
      guest_name: booking.guest_name,
      guest_email: booking.guest_email,
      reason: reason || "Cancelled by guest",
      cancelled_by: "guest",
    }).catch(() => {})

    // Remove from Google Calendar
    const settings = await getBookingSettings()

    if (settings.googleConnected && booking.google_event_id) {
      try {
        await deleteCalendarEvent(settings.googleCalendarId, booking.google_event_id)
      } catch (err) {
        console.error("Failed to delete Google Calendar event (non-fatal):", err)
      }
    }

    // Send cancellation email
    try {
      await sendCancellationEmail(
        booking.guest_email,
        booking.guest_name,
        settings.brandName,
        settings.emailFrom,
        booking.event_type_name,
        new Date(booking.start_time),
        booking.timezone,
        booking.booking_ref,
        false
      )
    } catch (err) {
      console.error("Failed to send cancellation email (non-fatal):", err)
    }

    return NextResponse.json({ success: true })
  } catch (err: any) {
    console.error("Cancellation error:", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// GET /api/bookings/cancel?ref=BK-XXXX&email=...
export async function GET(request: Request) {
  const limit = await rateLimit(`booking-lookup:${getClientIp(request)}`, 30, 15 * 60 * 1000)
  if (!limit.success) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 })
  const { searchParams } = new URL(request.url)
  const bookingRef = searchParams.get("ref")
  const email = searchParams.get("email")

  if (!bookingRef || !email) {
    return NextResponse.json({ error: "ref and email required" }, { status: 400 })
  }

  try {
    const bookings = await sql`
      SELECT b.*, et.name as event_type_name_full
      FROM bookings b
      JOIN booking_event_types et ON b.event_type_id = et.id
      WHERE b.booking_ref = ${bookingRef}
        AND LOWER(b.guest_email) = ${email.toLowerCase()}
    `

    if (bookings.length === 0) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 })
    }

    const b = bookings[0]
    return NextResponse.json({
      booking: {
        ref: b.booking_ref,
        status: b.status,
        eventType: b.event_type_name,
        startTime: b.start_time,
        endTime: b.end_time,
        guestName: b.guest_name,
        guestEmail: b.guest_email,
        timezone: b.timezone,
      }
    })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

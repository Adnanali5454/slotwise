import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { getBookingSettings } from "@/lib/booking-db"
import { sendReminderEmail } from "@/lib/booking-emails"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { cronAuthorized } from "@/lib/cron-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization")
  if (!cronAuthorized(authHeader)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const settings = await getBookingSettings()
    const reminderHours = settings.reminderHours || 24

    if (reminderHours === 0) {
      return NextResponse.json({ skipped: true, reason: "Reminders disabled" })
    }

    const now = new Date()
    const windowStart = new Date(now.getTime() + (reminderHours - 1) * 60 * 60 * 1000)
    const windowEnd = new Date(now.getTime() + (reminderHours + 1) * 60 * 60 * 1000)

    // Find confirmed bookings in the reminder window that haven't had a reminder sent
    const bookings = await sql`
      SELECT b.*, et.name as et_name, et.location_type, et.location_value, et.meeting_link as et_meeting_link
      FROM bookings b
      JOIN booking_event_types et ON b.event_type_id = et.id
      WHERE b.status = 'confirmed'
        AND b.reminder_sent = false
        AND b.start_time >= ${windowStart.toISOString()}
        AND b.start_time <= ${windowEnd.toISOString()}
    `

    let sent = 0
    let failed = 0

    for (const booking of bookings) {
      try {
        const startTime = new Date(booking.start_time)
        const endTime = new Date(booking.end_time)
        const cancelUrl = `${process.env.NEXT_PUBLIC_APP_URL}/book/cancel?ref=${booking.booking_ref}&email=${encodeURIComponent(booking.guest_email)}`

        await sendReminderEmail({
          guestName: booking.guest_name,
          guestEmail: booking.guest_email,
          hostName: settings.brandName,
          hostEmail: settings.emailFrom,
          eventTypeName: booking.event_type_name,
          startTime,
          endTime,
          timezone: booking.timezone,
          duration: booking.duration,
          bookingRef: booking.booking_ref,
          locationType: booking.location_type,
          locationValue: booking.location_value,
          meetingLink: booking.meeting_link || booking.et_meeting_link || "",
          googleMeetLink: booking.google_meet_link || undefined,
          cancelUrl,
        })

        await sql`
          UPDATE bookings SET reminder_sent = true WHERE id = ${booking.id}
        `
        sent++
      } catch (err) {
        console.error(`Failed to send reminder for booking ${booking.booking_ref}:`, err)
        failed++
      }
    }

    return NextResponse.json({ success: true, sent, failed, total: bookings.length })
  } catch (err: any) {
    console.error('[booking-reminders]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

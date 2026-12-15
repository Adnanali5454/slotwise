import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { getBookingSettings, saveBookingSetting } from "@/lib/booking-db"
import { isGoogleConfigured, getServiceAccountEmail, createCalendarEvent, deleteCalendarEvent } from "@/lib/google-calendar"
import { sql } from "@/lib/db"
import { getTodayBounds } from "@/lib/timezone"
import { getMailTransporter, getFromAddress, isMailConfigured } from "@/lib/mailer"
import { escapeHtml } from "@/lib/utils"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/admin/bookings/settings
export async function GET() {
  const auth = await requireAdmin()
  if (auth) return auth

  const settings = await getBookingSettings()

  // Get stats
  let stats = { total: 0, upcoming: 0, today: 0, cancelled: 0 }
  try {
    const now = new Date().toISOString()
    const { todayStart, todayEnd } = getTodayBounds()

    const [total, upcoming, today, cancelled] = await Promise.all([
      sql`SELECT COUNT(*) as c FROM bookings WHERE status NOT IN ('cancelled')`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE status IN ('confirmed','pending') AND start_time > ${now}`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE start_time >= ${todayStart} AND start_time <= ${todayEnd} AND status NOT IN ('cancelled')`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE status = 'cancelled'`,
    ])
    stats = {
      total: parseInt(total[0].c),
      upcoming: parseInt(upcoming[0].c),
      today: parseInt(today[0].c),
      cancelled: parseInt(cancelled[0].c),
    }
  } catch (e) {
    console.error("[bookings/settings] stats error:", e)
  }

  return NextResponse.json({
    settings,
    googleConfigured: await isGoogleConfigured(),
    serviceAccountEmail: await getServiceAccountEmail(),
    stats,
  })
}

// POST /api/admin/bookings/settings  — save individual setting
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const body = await request.json()
    const { action } = body

    if (action === "save") {
      const { settings } = body
      const allowedKeys = [
        "google_calendar_id", "email_from", "host_email", "brand_name",
        "booking_page_title", "booking_page_subtitle", "confirmation_message",
        "reminder_hours", "send_guest_email", "send_host_email",
      ]
      for (const key of allowedKeys) {
        if (settings[key] !== undefined) {
          await saveBookingSetting(key, String(settings[key]))
        }
      }
      return NextResponse.json({ success: true })
    }

    if (action === "google_disconnect") {
      await saveBookingSetting("google_calendar_id", "")
      return NextResponse.json({ success: true })
    }

    if (action === "test_calendar") {
      if (!(await isGoogleConfigured())) {
        return NextResponse.json({ success: false, error: "Service account credentials not configured" })
      }
      const { calendarId } = body
      if (!calendarId) {
        return NextResponse.json({ success: false, error: "No Calendar ID provided — enter your calendar ID first" })
      }
      // Create a test event 1 hour from now, then immediately delete it
      const start = new Date(Date.now() + 60 * 60 * 1000)
      const end   = new Date(Date.now() + 90 * 60 * 1000)
      try {
        const ev = await createCalendarEvent(calendarId, {
          summary:     "[Test] Booking system connection test",
          description: "This event was created to verify the calendar connection and will be deleted immediately.",
          startTime:   start.toISOString(),
          endTime:     end.toISOString(),
          timezone:    "UTC",
        })
        // Delete the test event right away
        try { await deleteCalendarEvent(calendarId, ev.id) } catch (e) { console.error("[settings] test event delete error:", e) }
        return NextResponse.json({ success: true, eventId: ev.id })
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err.message })
      }
    }

    if (action === "test_email") {
      const { toEmail } = body
      if (!toEmail) return NextResponse.json({ success: false, error: "No recipient email provided" })

      if (!isMailConfigured()) {
        return NextResponse.json({ success: false, error: "SMTP_HOST is not set, so emails are only logged. Add your SMTP settings to the environment." })
      }
      const transporter = getMailTransporter()
      const settings = await getBookingSettings()
      const fromAddr = settings.emailFrom || getFromAddress()

      try {
        await transporter.sendMail({
          from: `"${(settings.brandName || "Booking System").replace(/["<>\r\n]/g, "")}" <${fromAddr}>`,
          to: toEmail,
          subject: "Test: booking email is working",
          html: `<p>This is a test email from your booking system. If you received this, confirmation emails are working correctly.</p><p style="color:#999;font-size:12px;">Sent from: ${escapeHtml(fromAddr)} via ${escapeHtml(process.env.SMTP_HOST)}</p>`,
        })
        return NextResponse.json({ success: true, sentFrom: fromAddr })
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err.message, sentFrom: fromAddr })
      }
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

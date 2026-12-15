// Cron: daily. Sends one thank-you email the day after a meeting marked "completed".
// Schedule suggestion: 0 10 * * * (call with Authorization: Bearer $CRON_SECRET)
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { sendMail } from "@/lib/mailer"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { cronAuthorized } from "@/lib/cron-auth"
import { getBookingSettings } from "@/lib/booking-db"
import { escapeHtml } from "@/lib/utils"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (process.env.BOOKING_FOLLOWUP_ENABLED === "false") {
    return NextResponse.json({ ok: true, sent: 0, reason: "Follow-ups disabled" })
  }

  try {
    // Meetings that started 20 to 28 hours ago, are marked completed, and have had no follow-up yet.
    const since = new Date(Date.now() - 28 * 60 * 60 * 1000).toISOString()
    const until = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString()
    const bookings = (await sql`
      SELECT b.id, b.guest_name, b.guest_email, b.event_type_name
      FROM bookings b
      WHERE b.status = 'completed'
        AND b.start_time >= ${since}
        AND b.start_time <= ${until}
        AND b.followup_sent_at IS NULL
    `) as { id: number; guest_name: string; guest_email: string; event_type_name: string }[]

    const settings = await getBookingSettings()
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || ""
    let sent = 0
    for (const booking of bookings) {
      const first = escapeHtml(booking.guest_name?.split(" ")[0] || "there")
      try {
        await sendMail({
          to: booking.guest_email,
          subject: `Thanks for meeting, ${booking.guest_name?.split(" ")[0] || "there"}`,
          html: `<p>Hi ${first},</p>
<p>Thank you for your time yesterday. It was good to connect.</p>
<p>If you have follow-up questions or would like another conversation${appUrl ? `, you can <a href="${appUrl}/book">book a new time here</a>` : ", just reply to this email"}.</p>
<p>Best regards,<br><strong>${escapeHtml(settings.brandName)}</strong></p>`,
          replyTo: settings.hostEmail || undefined,
        })
        await sql`UPDATE bookings SET followup_sent_at = NOW() WHERE id = ${booking.id}`
        sent++
      } catch (err) {
        console.error(`[booking-followup] failed for booking ${booking.id}:`, err instanceof Error ? err.message : err)
      }
    }
    return NextResponse.json({ ok: true, sent, total: bookings.length })
  } catch (err) {
    console.error("[booking-followup cron]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

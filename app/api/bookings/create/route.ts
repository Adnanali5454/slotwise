import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { rateLimit, getClientIp } from "@/lib/rate-limit"
import { isValidEmail } from "@/lib/utils"
import { generateBookingRef, getBookingSettings } from "@/lib/booking-db"
import { wallTimeToInstant } from "@/lib/booking-time"
import { createCalendarEvent } from "@/lib/google-calendar"
import { sendGuestConfirmationEmail, sendHostNotificationEmail } from "@/lib/booking-emails"
import { isMailConfigured } from "@/lib/mailer"
import { SlotTakenError, resolveSlot, withSlotLock } from "@/lib/booking-db"
import { sendBookingWebhook } from "@/lib/webhooks"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const

/** UTM tags the booking page passed along, trimmed and capped. */
function pickUtm(body: Record<string, unknown>): Record<string, string> {
  const source = (body.utm && typeof body.utm === "object" ? body.utm : body) as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const k of UTM_KEYS) {
    const v = source[k]
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200)
  }
  return out
}


// POST /api/bookings/create
export async function POST(request: Request) {
  try {
    // Rate limit: 10 bookings per hour per IP
    const ip = getClientIp(request)
    const { success } = await rateLimit(`booking_create:${ip}`, 10, 60 * 60 * 1000)
    if (!success) {
      return NextResponse.json(
        { error: "Too many booking attempts. Please try again later." },
        { status: 429 }
      )
    }

    const body = await request.json()
    const {
      eventTypeSlug,
      date,        // "2026-02-20"
      time,        // "09:30"
      guestName,
      guestEmail,
      guestPhone,
      guestNotes,
      customAnswers, // [{label, answer}]
    } = body

    // Validate required fields
    if (!eventTypeSlug || !date || !time || !guestName || !guestEmail) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    // Validate date format (YYYY-MM-DD)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Invalid date format. Expected YYYY-MM-DD." }, { status: 400 })
    }

    // Validate time format (HH:MM)
    if (!/^\d{2}:\d{2}$/.test(time)) {
      return NextResponse.json({ error: "Invalid time format. Expected HH:MM." }, { status: 400 })
    }

    // Validate email
    if (!isValidEmail(guestEmail)) {
      return NextResponse.json({ error: "Invalid email address" }, { status: 400 })
    }

    // Get event type
    const eventTypes = await sql`
      SELECT * FROM booking_event_types
      WHERE slug = ${eventTypeSlug} AND active = true
    `
    if (eventTypes.length === 0) {
      return NextResponse.json({ error: "Event type not found" }, { status: 404 })
    }
    const et = eventTypes[0]

    const settings = await getBookingSettings()
    const utm = pickUtm(body)

    // Is this time still on the list the booking page showed? Same function, same working hours, notice,
    // buffers, bookings of every meeting type and calendar busy blocks. It also says which zone the slot was
    // listed in, and the booking is stored in that zone.
    const slot = await resolveSlot(et.id, date, time)
    if (!slot.ok) {
      return NextResponse.json({ error: "This time slot is no longer available. Please choose another time." }, { status: 409 })
    }
    const hostTimezone = slot.plan.hostTimezone
    const startDateTime = wallTimeToInstant(date, time, hostTimezone)
    const endDateTime = new Date(startDateTime.getTime() + et.duration * 60 * 1000)

    // Check max bookings per day (the day in the host's zone)
    const sameDayBookings = await sql`
      SELECT COUNT(*) as count FROM bookings
      WHERE event_type_id = ${et.id}
        AND status NOT IN ('cancelled')
        AND DATE(start_time AT TIME ZONE ${hostTimezone}) = ${date}
    `
    if (parseInt(sameDayBookings[0].count) >= et.max_per_day) {
      return NextResponse.json({ error: "No more bookings available for this day." }, { status: 409 })
    }

    // Generate booking reference
    let bookingRef = generateBookingRef()
    // Ensure uniqueness
    let attempts = 0
    while (attempts < 10) {
      const existing = await sql`SELECT id FROM bookings WHERE booking_ref = ${bookingRef}`
      if (existing.length === 0) break
      bookingRef = generateBookingRef()
      attempts++
    }

    // Determine location
    const locationValue = et.location_value || ""
    const meetingLink = et.meeting_link || ""

    // Create booking record
    const status = et.requires_confirmation ? "pending" : "confirmed"

    // The check above and this insert are not one step: two people can choose the same time within the same
    // second. The insert takes a lock and checks again, so only one of them gets it.
    let booking: Record<string, any>
    try {
      booking = await withSlotLock(
        { start: startDateTime, end: endDateTime, bufferBefore: et.buffer_before || 0, bufferAfter: et.buffer_after || 0 },
        async (tx) =>
          (
            await tx`
              INSERT INTO bookings (
                booking_ref, event_type_id, event_type_name,
                guest_name, guest_email, guest_phone, guest_notes, custom_answers,
                start_time, end_time, timezone, duration,
                location_type, location_value, meeting_link,
                status, utm
              ) VALUES (
                ${bookingRef}, ${et.id}, ${et.name},
                ${guestName}, ${guestEmail.toLowerCase()}, ${guestPhone || ""}, ${guestNotes || ""}, ${JSON.stringify(customAnswers || [])},
                ${startDateTime.toISOString()}, ${endDateTime.toISOString()}, ${hostTimezone}, ${et.duration},
                ${et.location_type}, ${locationValue}, ${meetingLink},
                ${status}, ${JSON.stringify(utm)}
              )
              RETURNING *
            `
          )[0],
      )
    } catch (e) {
      if (e instanceof SlotTakenError) return NextResponse.json({ error: "This time slot is no longer available. Please choose another time." }, { status: 409 })
      throw e
    }

    // Google Calendar integration
    let googleEventId: string | null = null
    let googleMeetLink: string | null = null


    if (settings.googleConnected && status === "confirmed") {
      try {
        const calEvent = await createCalendarEvent(
          settings.googleCalendarId,
          {
            summary: `${et.name} with ${guestName}`,
            description: `Guest: ${guestName} (${guestEmail})\nReference: ${bookingRef}${guestNotes ? `\nNotes: ${guestNotes}` : ""}`,
            startTime: startDateTime.toISOString(),
            endTime: endDateTime.toISOString(),
            timezone: hostTimezone,
            attendeeEmail: guestEmail,
            attendeeName: guestName,
            location: et.location_type === "in_person" ? locationValue : undefined,
            meetingLink: meetingLink || undefined,
          }
        )
        googleEventId = calEvent.id
        googleMeetLink = calEvent.hangoutLink || null

        await sql`
          UPDATE bookings
          SET google_event_id = ${googleEventId}, google_meet_link = ${googleMeetLink}
          WHERE id = ${booking.id}
        `
      } catch (calErr: any) {
        console.error("[booking-create] Google Calendar error:", calErr?.message || calErr)
      }
    }

    // Send emails
    const cancelUrl = `${process.env.NEXT_PUBLIC_APP_URL}/book/cancel?ref=${bookingRef}&email=${encodeURIComponent(guestEmail)}`

    const emailData = {
      guestName,
      guestEmail,
      hostName: settings.brandName,
      hostEmail: settings.emailFrom,
      notifyEmail: settings.hostEmail || undefined,
      eventTypeName: et.name,
      startTime: startDateTime,
      endTime: endDateTime,
      timezone: hostTimezone,
      duration: et.duration,
      bookingRef,
      locationType: et.location_type,
      locationValue,
      meetingLink,
      googleMeetLink: googleMeetLink || undefined,
      cancelUrl,
    }

    let guestEmailSent = false
    let hostEmailSent = false

    if (status === "confirmed") {
      if (settings.sendGuestEmail) {
        try {
          guestEmailSent = await sendGuestConfirmationEmail(emailData)
          if (guestEmailSent) {
            await sql`UPDATE bookings SET confirmation_sent = true WHERE id = ${booking.id}`
          }
        } catch (emailErr: any) {
          console.error("[booking-create] guest email error:", emailErr?.message || emailErr)
        }
      }
      if (settings.sendHostEmail) {
        try {
          hostEmailSent = await sendHostNotificationEmail(emailData)
        } catch (hostEmailErr: any) {
          console.error("[booking-create] host email error:", hostEmailErr?.message || hostEmailErr)
        }
      }
    }

    // Outbound webhook (CRM, Zapier, n8n, ...). Never blocks or fails the booking.
    sendBookingWebhook("booking.created", {
      booking_ref: bookingRef,
      status,
      event_type: et.name,
      event_type_slug: et.slug,
      start_time: startDateTime.toISOString(),
      end_time: endDateTime.toISOString(),
      timezone: hostTimezone,
      duration: et.duration,
      guest_name: guestName,
      guest_email: guestEmail.toLowerCase(),
      guest_phone: guestPhone || "",
      guest_notes: guestNotes || "",
      custom_answers: customAnswers || [],
      newsletter_opt_in: body.newsletterOptIn === true,
      utm,
    }).catch(() => {})

    return NextResponse.json({
      success: true,
      booking: {
        ref: bookingRef,
        status,
        eventType: et.name,
        startTime: startDateTime.toISOString(),
        endTime: endDateTime.toISOString(),
        timezone: hostTimezone,
        meetingLink: googleMeetLink || meetingLink || null,
      },
      emailSent: guestEmailSent && isMailConfigured(),
    })
  } catch (err: any) {
    console.error("Booking creation error:", err)
    return NextResponse.json({ error: "Failed to create booking. Please try again." }, { status: 500 })
  }
}

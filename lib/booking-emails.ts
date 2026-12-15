import { getMailTransporter } from "@/lib/mailer"
import { escapeHtml } from "@/lib/utils"

function getTransporter() {
  return getMailTransporter()
}

interface BookingEmailData {
  guestName: string
  guestEmail: string
  hostName: string
  hostEmail: string
  eventTypeName: string
  startTime: Date
  endTime: Date
  timezone: string
  duration: number
  bookingRef: string
  locationType: string
  locationValue: string
  meetingLink: string
  googleMeetLink?: string
  cancelUrl: string
  rescheduleUrl?: string
  /** Where host notifications go; defaults to hostEmail. */
  notifyEmail?: string
}

/** Optional friendlier zone label, e.g. BOOKING_TIMEZONE_LABEL="IST" instead of "GMT+5:30". */
const withZoneLabel = (text: string): string => {
  const label = process.env.BOOKING_TIMEZONE_LABEL
  return label ? text.replace(/(GMT|UTC)[+-]\d{1,2}(:\d{2})?$/, label) : text
}

function formatDateTime(date: Date, timezone: string): string {
  const text = date.toLocaleString("en-US", {
    timeZone: timezone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  })
  return withZoneLabel(text)
}

function formatTime(date: Date, timezone: string): string {
  const text = date.toLocaleString("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  })
  return withZoneLabel(text)
}


/** Copy with every string field HTML-escaped, for use inside the email body. Headers use the raw values. */
function escaped(data: BookingEmailData): BookingEmailData {
  const out = { ...data } as Record<string, unknown>
  for (const [k, v] of Object.entries(out)) if (typeof v === "string") out[k] = escapeHtml(v)
  return out as unknown as BookingEmailData
}

/** Header-safe display name: no quotes, angle brackets or line breaks. */
const headerName = (v: string) => v.replace(/["<>\r\n]/g, "").trim()

function getLocationDisplay(data: BookingEmailData): string {
  const meetLink = data.googleMeetLink || data.meetingLink
  if (data.locationType === "meeting_link" && meetLink) {
    return `<a href="${meetLink}" style="color:#6366F1;">${meetLink}</a>`
  }
  if (data.locationType === "phone") return `Phone: ${data.locationValue}`
  if (data.locationType === "in_person") return `In Person: ${data.locationValue}`
  if (data.locationValue) return data.locationValue
  return "Details will be shared closer to the meeting"
}

function emailWrapper(content: string, rawBrandName: string): string {
  const brandName = escapeHtml(rawBrandName)
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 20px rgba(0,0,0,0.08);max-width:600px;width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:#111827;padding:32px 40px;text-align:center;">
              <div style="font-family:Georgia,serif;font-size:24px;font-weight:600;color:#fff;">${brandName}</div>
              <div style="width:40px;height:3px;background:linear-gradient(to right,#6366F1,#818CF8);margin:12px auto 0;border-radius:2px;"></div>
            </td>
          </tr>
          <!-- Content -->
          <tr>
            <td style="padding:40px;">
              ${content}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#f8f8f8;padding:24px 40px;text-align:center;border-top:1px solid #eee;">
              <p style="margin:0;font-size:12px;color:#999;">
                ${brandName}<br>
                ${process.env.NEXT_PUBLIC_APP_URL ? `<a href="${process.env.NEXT_PUBLIC_APP_URL}" style="color:#6366F1;text-decoration:none;">${process.env.NEXT_PUBLIC_APP_URL.replace(/^https?:\/\//, "")}</a>` : ""}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendGuestConfirmationEmail(raw: BookingEmailData): Promise<boolean> {
  const data = escaped(raw)
  const transporter = getTransporter()
  if (!transporter) {
    console.warn("No email transporter configured — skipping guest confirmation email")
    return false
  }

  const locationHtml = getLocationDisplay(data)
  const dateFormatted = formatDateTime(data.startTime, data.timezone)
  const endFormatted = formatTime(data.endTime, data.timezone)

  const content = `
    <div style="text-align:center;margin-bottom:32px;">
      <div style="width:64px;height:64px;background:#f0f9f0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
        <span style="font-size:32px;">✅</span>
      </div>
      <h1 style="margin:0;font-size:28px;font-weight:700;color:#111827;font-family:Georgia,serif;">Meeting Confirmed!</h1>
      <p style="margin:8px 0 0;color:#666;font-size:16px;">Your booking is all set, ${data.guestName}.</p>
    </div>

    <!-- Booking Card -->
    <div style="background:#f8f9fa;border-radius:12px;padding:24px;margin-bottom:24px;border:1px solid #e5e7eb;">
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">
            <div style="font-size:12px;color:#999;text-transform:uppercase;letter-spacing:0.05em;">Event</div>
            <div style="font-size:16px;font-weight:600;color:#111827;margin-top:4px;">${data.eventTypeName}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
            <div style="font-size:12px;color:#999;text-transform:uppercase;letter-spacing:0.05em;">Date & Time</div>
            <div style="font-size:16px;font-weight:600;color:#111827;margin-top:4px;">${dateFormatted}</div>
            <div style="font-size:14px;color:#666;">to ${endFormatted} · ${data.duration} minutes</div>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
            <div style="font-size:12px;color:#999;text-transform:uppercase;letter-spacing:0.05em;">Location</div>
            <div style="font-size:15px;color:#111827;margin-top:4px;">${locationHtml}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 0;">
            <div style="font-size:12px;color:#999;text-transform:uppercase;letter-spacing:0.05em;">Booking Reference</div>
            <div style="font-family:monospace;font-size:18px;font-weight:700;color:#6366F1;margin-top:4px;">${data.bookingRef}</div>
          </td>
        </tr>
      </table>
    </div>

    ${(data.googleMeetLink || data.meetingLink) ? `
    <div style="text-align:center;margin-bottom:24px;">
      <a href="${data.googleMeetLink || data.meetingLink}" style="display:inline-block;background:linear-gradient(to right,#6366F1,#818CF8);color:#ffffff;font-weight:700;font-size:16px;padding:14px 32px;border-radius:50px;text-decoration:none;">
        Join Meeting
      </a>
    </div>` : ""}

    <div style="text-align:center;margin-top:24px;">
      <a href="${data.cancelUrl}" style="color:#999;font-size:13px;text-decoration:none;">Need to cancel? Click here</a>
    </div>

    <p style="margin:32px 0 0;font-size:14px;color:#888;text-align:center;">
      A calendar invite has been sent to <strong>${data.guestEmail}</strong>.
    </p>

  `

  try {
    await transporter.sendMail({
      from: `"${headerName(raw.hostName)}" <${raw.hostEmail}>`,
      to: raw.guestEmail,
      subject: `Confirmed: ${raw.eventTypeName} with ${raw.hostName} · ${raw.bookingRef}`,
      html: emailWrapper(content, raw.hostName),
    })
    return true
  } catch (err) {
    console.error("Failed to send guest confirmation email:", err)
    return false
  }
}

export async function sendHostNotificationEmail(raw: BookingEmailData): Promise<boolean> {
  const data = escaped(raw)
  const transporter = getTransporter()
  if (!transporter) return false

  const dateFormatted = formatDateTime(data.startTime, data.timezone)
  const locationHtml = getLocationDisplay(data)

  const content = `
    <h2 style="margin:0 0 8px;color:#111827;font-family:Georgia,serif;">New Booking: ${data.eventTypeName}</h2>
    <p style="margin:0 0 24px;color:#666;">You have a new meeting booked.</p>

    <div style="background:#f8f9fa;border-radius:12px;padding:24px;margin-bottom:24px;border:1px solid #e5e7eb;">
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="padding:6px 0;"><strong style="color:#111827;">Guest:</strong> <span style="color:#333;">${data.guestName} &lt;${data.guestEmail}&gt;</span></td></tr>
        <tr><td style="padding:6px 0;"><strong style="color:#111827;">Event:</strong> <span style="color:#333;">${data.eventTypeName} (${data.duration} min)</span></td></tr>
        <tr><td style="padding:6px 0;"><strong style="color:#111827;">Date:</strong> <span style="color:#333;">${dateFormatted}</span></td></tr>
        <tr><td style="padding:6px 0;"><strong style="color:#111827;">Location:</strong> <span style="color:#333;">${locationHtml}</span></td></tr>
        <tr><td style="padding:6px 0;"><strong style="color:#111827;">Ref:</strong> <span style="font-family:monospace;color:#6366F1;">${data.bookingRef}</span></td></tr>
      </table>
    </div>

    <a href="${process.env.NEXT_PUBLIC_APP_URL}/admin/bookings" style="display:inline-block;background:#111827;color:#6366F1;font-weight:600;padding:12px 24px;border-radius:8px;text-decoration:none;">
      View in Admin Panel →
    </a>
  `

  try {
    await transporter.sendMail({
      from: `"Booking System" <${raw.hostEmail}>`,
      to: raw.notifyEmail || raw.hostEmail,
      replyTo: raw.guestEmail,
      subject: `New Booking: ${headerName(raw.guestName)} · ${raw.eventTypeName} · ${raw.bookingRef}`,
      html: emailWrapper(content, raw.hostName),
    })
    return true
  } catch (err) {
    console.error("Failed to send host notification email:", err)
    return false
  }
}

export async function sendCancellationEmail(
  guestEmail: string,
  guestName: string,
  hostName: string,
  hostEmail: string,
  eventTypeName: string,
  startTime: Date,
  timezone: string,
  bookingRef: string,
  cancelledByHost: boolean = false
): Promise<boolean> {
  const transporter = getTransporter()
  if (!transporter) return false

  const dateFormatted = formatDateTime(startTime, timezone)
  const h = { guestName: escapeHtml(guestName), hostName: escapeHtml(hostName), eventTypeName: escapeHtml(eventTypeName), bookingRef: escapeHtml(bookingRef) }

  const content = `
    <div style="text-align:center;margin-bottom:32px;">
      <h1 style="margin:0;font-size:24px;color:#111827;font-family:Georgia,serif;">Meeting Cancelled</h1>
      <p style="color:#666;margin-top:8px;">
        ${cancelledByHost
          ? `Your meeting with ${h.hostName} on ${dateFormatted} has been cancelled.`
          : `Your booking (${h.bookingRef}) has been successfully cancelled.`
        }
      </p>
    </div>
    <div style="background:#fef2f2;border-radius:8px;padding:16px;border:1px solid #fecaca;text-align:center;">
      <strong style="color:#dc2626;">${h.eventTypeName}</strong><br>
      <span style="color:#666;font-size:14px;">${dateFormatted}</span><br>
      <span style="font-family:monospace;color:#999;font-size:13px;">${h.bookingRef}</span>
    </div>
    <p style="text-align:center;margin-top:24px;color:#666;font-size:14px;">
      Want to reschedule? <a href="${process.env.NEXT_PUBLIC_APP_URL}/book" style="color:#6366F1;">Book a new time</a>
    </p>
  `

  try {
    await transporter.sendMail({
      from: `"${headerName(hostName)}" <${hostEmail}>`,
      to: guestEmail,
      subject: `Cancelled: ${eventTypeName} · ${bookingRef}`,
      html: emailWrapper(content, hostName),
    })
    return true
  } catch (err) {
    console.error("Failed to send cancellation email:", err)
    return false
  }
}

export async function sendReminderEmail(raw: BookingEmailData): Promise<boolean> {
  const data = escaped(raw)
  const transporter = getTransporter()
  if (!transporter) return false

  const dateFormatted = formatDateTime(data.startTime, data.timezone)
  const locationHtml = getLocationDisplay(data)
  const meetLink = data.googleMeetLink || data.meetingLink

  const content = `
    <div style="text-align:center;margin-bottom:24px;">
      <h1 style="margin:0;font-size:24px;color:#111827;font-family:Georgia,serif;">Reminder: Upcoming Meeting</h1>
      <p style="color:#666;margin-top:8px;">Just a friendly reminder about your upcoming meeting.</p>
    </div>
    <div style="background:#f8f9fa;border-radius:12px;padding:24px;margin-bottom:24px;border:1px solid #e5e7eb;">
      <table width="100%">
        <tr><td style="padding:6px 0;"><strong>Event:</strong> ${data.eventTypeName}</td></tr>
        <tr><td style="padding:6px 0;"><strong>Date:</strong> ${dateFormatted}</td></tr>
        <tr><td style="padding:6px 0;"><strong>Location:</strong> ${locationHtml}</td></tr>
        <tr><td style="padding:6px 0;"><strong>Reference:</strong> <span style="font-family:monospace;color:#6366F1;">${data.bookingRef}</span></td></tr>
      </table>
    </div>
    ${meetLink ? `
    <div style="text-align:center;">
      <a href="${meetLink}" style="display:inline-block;background:linear-gradient(to right,#6366F1,#818CF8);color:#ffffff;font-weight:700;padding:14px 32px;border-radius:50px;text-decoration:none;">
        Join Meeting
      </a>
    </div>` : ""}
  `

  try {
    await transporter.sendMail({
      from: `"${headerName(raw.hostName)}" <${raw.hostEmail}>`,
      to: raw.guestEmail,
      subject: `Reminder: ${raw.eventTypeName} coming up · ${raw.bookingRef}`,
      html: emailWrapper(content, raw.hostName),
    })
    return true
  } catch (err) {
    console.error("Failed to send reminder email:", err)
    return false
  }
}

import crypto from "crypto"

/**
 * Outbound booking webhooks.
 *
 * Set BOOKING_WEBHOOK_URL (one URL, or several separated by commas) to receive a JSON POST for every
 * booking event: booking.created, booking.cancelled, booking.status_changed. With BOOKING_WEBHOOK_SECRET
 * set, each request carries `X-Slotwise-Signature: sha256=<hex HMAC of the raw body>` and
 * `X-Slotwise-Timestamp`, so the receiver can verify it came from this app.
 *
 * Delivery is best effort: a 5 second timeout, no retries, and a failure never breaks the booking.
 * Point it at Zapier, Make, n8n, a CRM or your own endpoint.
 */

export type BookingWebhookEvent = "booking.created" | "booking.cancelled" | "booking.status_changed"

export function webhookTargets(): string[] {
  return (process.env.BOOKING_WEBHOOK_URL || "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
}

export function signWebhookBody(body: string, secret: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex")
}

export async function sendBookingWebhook(event: BookingWebhookEvent, data: Record<string, unknown>): Promise<void> {
  const targets = webhookTargets()
  if (targets.length === 0) return
  const body = JSON.stringify({ event, sent_at: new Date().toISOString(), data })
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Slotwise-Webhook/1.0",
    "X-Slotwise-Event": event,
    "X-Slotwise-Timestamp": String(Math.floor(Date.now() / 1000)),
  }
  const secret = process.env.BOOKING_WEBHOOK_SECRET
  if (secret) headers["X-Slotwise-Signature"] = signWebhookBody(body, secret)

  await Promise.all(
    targets.map(async (url) => {
      try {
        const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(5000) })
        if (!res.ok) console.warn(`[webhook] ${event} -> ${new URL(url).host}: HTTP ${res.status}`)
      } catch (err) {
        console.warn(`[webhook] ${event} -> ${new URL(url).host} failed:`, err instanceof Error ? err.message : err)
      }
    }),
  )
}

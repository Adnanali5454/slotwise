"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { clockIn, longDateIn, tzLabel } from "@/lib/booking-ui"

type Booking = { ref: string; status: string; startTime: string; eventType: string; timezone?: string }

/**
 * Cancelling from the link in the confirmation email (?ref=…&email=…):
 * shows the booking, takes an optional reason, and cancels it through
 * /api/bookings/cancel. A link without both parts, or for a booking that
 * isn't found, says so instead of showing an empty form.
 */
export function CancelBooking() {
  const params = useSearchParams()
  const ref = params.get("ref") || ""
  const email = params.get("email") || ""
  const [booking, setBooking] = useState<Booking | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "sending" | "done" | "error">("loading")
  const [error, setError] = useState("")
  const [reason, setReason] = useState("")

  useEffect(() => {
    if (!ref || !email) {
      setError("This cancellation link is incomplete. Use the link in your confirmation email.")
      setState("error")
      return
    }
    fetch(`/api/bookings/cancel?ref=${encodeURIComponent(ref)}&email=${encodeURIComponent(email)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error || !d.booking) {
          setError(d.error || "That booking wasn't found.")
          setState("error")
        } else {
          setBooking(d.booking)
          setState("ready")
        }
      })
      .catch(() => {
        setError("The booking didn't load. Please try the link again.")
        setState("error")
      })
  }, [ref, email])

  async function cancel() {
    setState("sending")
    try {
      const res = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingRef: ref, email, reason: reason.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) setState("done")
      else {
        setError(data.error || "It didn't cancel. Please try again.")
        setState("ready")
      }
    } catch {
      setError("Network error. Please try again.")
      setState("ready")
    }
  }

  if (state === "loading") return <p className="bk__quiet">Loading your booking…</p>

  if (state === "done")
    return (
      <div className="bk__main bk__solo">
        <h2 className="bk__title">It&apos;s cancelled.</h2>
        <p className="bk__lede">A note confirming it is on its way to your inbox.</p>
        <div className="bk__after">
          <Link href="/book" className="btn btn--primary btn--lg">
            Find another time
          </Link>
        </div>
      </div>
    )

  if (state === "error" && !booking)
    return (
      <div className="bk__main bk__solo">
        <h2 className="bk__title">Something&apos;s not right.</h2>
        <p className="bk__problem" role="alert">
          {error}
        </p>
        <div className="bk__after">
          <Link href="/contact" className="tlink">
            Get in touch instead <span className="arr" aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    )

  if (!booking) return null
  const start = new Date(booking.startTime)
  const tz = booking.timezone || "UTC"

  return (
    <div className="bk__main bk__solo">
      <h2 className="bk__title">Cancel this booking?</h2>
      <dl className="bk__receipt">
        <div>
          <dt>Meeting</dt>
          <dd>{booking.eventType}</dd>
        </div>
        <div>
          <dt>When</dt>
          <dd>
            {longDateIn(start, tz)}, {clockIn(start, tz)} <span className="bk__tz">{tzLabel(tz)}</span>
          </dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd className="bk__ref">{booking.ref}</dd>
        </div>
      </dl>
      {booking.status === "cancelled" ? (
        <p className="bk__quiet bk__gap">This booking is already cancelled.</p>
      ) : (
        <div className="bk__form bk__gap">
          <label className="field">
            <span>
              Why? <em>(optional)</em>
            </span>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && (
            <p className="bk__problem" role="alert">
              {error}
            </p>
          )}
          <div className="bk__after">
            <button type="button" className="btn btn--lg" onClick={cancel} disabled={state === "sending"}>
              {state === "sending" ? "Cancelling…" : "Cancel the booking"}
            </button>
            <Link href="/book" className="tlink">
              Keep it <span className="arr" aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

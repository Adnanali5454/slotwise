import { Suspense } from "react"
import type { Metadata } from "next"
import { PageHero } from "@/components/booking/page-hero"
import { CancelBooking } from "@/components/booking/cancel-booking"

export const metadata: Metadata = { title: "Cancel a booking", robots: { index: false, follow: false } }

/** Cancelling a booking from the link in its confirmation email. */
export default function CancelPage() {
  return (
    <>
      <PageHero
        className="bk-hero"
        eyebrow="Your booking"
        title={
          <>
            Change of <em>plans.</em>
          </>
        }
      />
      <section className="section section--tight bk-section" aria-label="Your booking">
        <div className="wrap">
          <div className="bk bk--solo" data-js-only>
            <Suspense fallback={<p className="bk__quiet bk__main">Loading your booking…</p>}>
              <CancelBooking />
            </Suspense>
          </div>
          <noscript>
            <p className="empty-note bk-noscript">Cancelling needs JavaScript. You can also reply to your confirmation email and ask for the booking to be cancelled.</p>
          </noscript>
        </div>
      </section>
    </>
  )
}

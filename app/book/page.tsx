import { getBookingSettings } from "@/lib/booking-db"
import { PageHero } from "@/components/booking/page-hero"
import { BookingFlow } from "@/components/booking/booking-flow"

/**
 * Book a meeting: the page's headline, then the booking flow (meeting type,
 * day and time, details, confirmation). The flow needs JavaScript; without
 * it the page says so. Metadata and theme live in ./layout.tsx.
 */
export default async function BookPage() {
  const s = await getBookingSettings()
  return (
    <>
      <PageHero
        className="bk-hero"
        eyebrow={s.brandName}
        title={s.bookingPageTitle}
        lede={`${s.bookingPageSubtitle}. Pick a day and a time; the confirmation comes by email.`}
      />
      <section className="section section--tight bk-section" aria-label="Booking">
        <div className="wrap">
          <BookingFlow newsletterOption={process.env.NEXT_PUBLIC_BOOKING_NEWSLETTER_OPTION === "true"} />
          <noscript>
            <p className="empty-note bk-noscript">Booking needs JavaScript. Please enable it and reload this page.</p>
          </noscript>
        </div>
      </section>
    </>
  )
}

import type { Metadata } from "next"
import { getBookingSettings } from "@/lib/booking-db"
import "./theme.css"
import "./book.css"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const s = await getBookingSettings()
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  const title = `${s.bookingPageTitle} | ${s.brandName}`
  return {
    title,
    description: `${s.bookingPageSubtitle}. Book a meeting with ${s.brandName}; the confirmation comes by email.`,
    openGraph: { title, description: s.bookingPageSubtitle, type: "website", ...(appUrl ? { url: `${appUrl}/book` } : {}) },
    twitter: { card: "summary", title, description: s.bookingPageSubtitle },
    ...(appUrl ? { alternates: { canonical: `${appUrl}/book` } } : {}),
    robots: { index: true, follow: true },
  }
}

export default async function BookLayout({ children }: { children: React.ReactNode }) {
  const s = await getBookingSettings()
  return (
    <div className="bk-page">
      {children}
      <footer className="bk-footer">
        {s.brandName} · Scheduling by <a href="https://github.com/Adnanali5454" className="tlink">Slotwise</a>
      </footer>
    </div>
  )
}

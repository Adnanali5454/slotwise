import { AdminBookingsClient } from "@/components/admin/AdminBookingsClient"
import { sql } from "@/lib/db"
import { getBookingSettings } from "@/lib/booking-db"
import { isGoogleConfigured, getServiceAccountEmail } from "@/lib/google-calendar"

export const dynamic = "force-dynamic"
export const revalidate = 0

async function getInitialData() {
  try {
    const [eventTypes, settings, upcomingBookings, recentBookings] = await Promise.all([
      sql`SELECT * FROM booking_event_types ORDER BY sort_order ASC`,
      getBookingSettings(),
      sql`
        SELECT b.*, et.color as et_color
        FROM bookings b
        JOIN booking_event_types et ON b.event_type_id = et.id
        WHERE b.status IN ('confirmed', 'pending')
          AND b.start_time > NOW()
        ORDER BY b.start_time ASC
        LIMIT 10
      `,
      sql`
        SELECT b.*, et.color as et_color
        FROM bookings b
        JOIN booking_event_types et ON b.event_type_id = et.id
        ORDER BY b.created_at DESC
        LIMIT 20
      `,
    ])

    // Stats
    const statsResults = await Promise.all([
      sql`SELECT COUNT(*) as c FROM bookings WHERE status NOT IN ('cancelled')`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE status IN ('confirmed','pending') AND start_time > NOW()`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE status = 'cancelled'`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE status = 'completed'`,
      sql`SELECT COUNT(*) as c FROM bookings WHERE DATE(created_at) = CURRENT_DATE`,
    ])

    const stats = {
      total: parseInt(statsResults[0][0].c),
      upcoming: parseInt(statsResults[1][0].c),
      cancelled: parseInt(statsResults[2][0].c),
      completed: parseInt(statsResults[3][0].c),
      today: parseInt(statsResults[4][0].c),
    }

    const googleConfigured = await isGoogleConfigured()
    return {
      eventTypes,
      settings,
      upcomingBookings,
      recentBookings,
      stats,
      googleConfigured,
      serviceAccountEmail: googleConfigured ? await getServiceAccountEmail() : "",
    }
  } catch (error: any) {
    const googleConfigured = await isGoogleConfigured()
    return {
      eventTypes: [],
      settings: await getBookingSettings().catch(() => null),
      upcomingBookings: [],
      recentBookings: [],
      stats: { total: 0, upcoming: 0, cancelled: 0, completed: 0, today: 0 },
      googleConfigured,
      serviceAccountEmail: googleConfigured ? await getServiceAccountEmail() : "",
      error: error.message,
    }
  }
}

export default async function AdminBookingsPage() {
  const data = await getInitialData()
  return <AdminBookingsClient initialData={data} />
}

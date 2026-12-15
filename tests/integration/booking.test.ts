/**
 * Booking availability, the check made when a booking is created, and the lock
 * that stops two people taking the same time, against a real Postgres.
 */
import { beforeAll, describe, expect } from "vitest"

import { describif, hasIntegrationDb, itif } from "./setup"

const ON = hasIntegrationDb()
const u = () => Math.random().toString(36).slice(2, 8)

// A weekday far enough ahead that minimum notice never applies.
const nextMonday = (): string => {
  const d = new Date(Date.UTC(2027, 5, 7)) // Monday 7 June 2027
  return d.toISOString().slice(0, 10)
}
const MON = nextMonday()

describif(ON)("bookings", () => {
  let short: number
  let long: number

  beforeAll(async () => {
    const { sql } = await import("@/lib/db") // the schema is created before the first query
    await sql`DELETE FROM bookings`
    const mk = async (slug: string, duration: number, before: number, after: number) => {
      const [et] = await sql`INSERT INTO booking_event_types (slug, name, duration, buffer_before, buffer_after, min_notice, max_per_day) VALUES (${slug + u()}, ${slug}, ${duration}, ${before}, ${after}, 0, 20) RETURNING id`
      await sql`INSERT INTO booking_availability (event_type_id, day_of_week, start_time, end_time, timezone) VALUES (${et.id}, 1, '09:00', '12:00', 'Asia/Tokyo')`
      return et.id as number
    }
    short = await mk("quick", 30, 0, 0)
    long = await mk("deep", 60, 0, 0)
  })

  const book = async (eventTypeId: number, time: string, durationMin: number) => {
    const { sql } = await import("@/lib/db")
    const { wallTimeToInstant } = await import("@/lib/booking-time")
    const { withSlotLock } = await import("@/lib/booking-db")
    const start = wallTimeToInstant(MON, time, "Asia/Tokyo")
    const end = new Date(start.getTime() + durationMin * 60_000)
    return withSlotLock({ start, end, bufferBefore: 0, bufferAfter: 0 }, async (tx) =>
      (
        await tx`INSERT INTO bookings (booking_ref, event_type_id, event_type_name, guest_name, guest_email, start_time, end_time, timezone, duration, status)
                 VALUES (${"T-" + u()}, ${eventTypeId}, 'x', 'Guest', ${"g-" + u() + "@example.com"}, ${start.toISOString()}, ${end.toISOString()}, 'Asia/Tokyo', ${durationMin}, 'confirmed') RETURNING id`
      )[0],
    )
  }

  itif(ON)("lists slots across the window in the host's zone", async () => {
    const { getAvailableSlots } = await import("@/lib/booking-db")
    const slots = await getAvailableSlots(short, new Date(`${MON}T00:00:00`))
    expect(slots.map((s) => s.time)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"])
    expect(slots.every((s) => s.available)).toBe(true)
  })

  itif(ON)("a closed day (a weekend, or a date override) has no slots", async () => {
    const { sql } = await import("@/lib/db")
    const { getAvailableSlots } = await import("@/lib/booking-db")
    expect(await getAvailableSlots(short, new Date("2027-06-06T00:00:00"))).toEqual([]) // Sunday
    await sql`INSERT INTO booking_date_overrides (event_type_id, date, is_available, reason) VALUES (${short}, '2027-06-14', false, 'away')`
    expect(await getAvailableSlots(short, new Date("2027-06-14T00:00:00"))).toEqual([])
    await sql`INSERT INTO booking_date_overrides (event_type_id, date, is_available, start_time, end_time) VALUES (${short}, '2027-06-21', true, '14:00', '15:00')`
    expect((await getAvailableSlots(short, new Date("2027-06-21T00:00:00"))).map((s) => s.time)).toEqual(["14:00", "14:30"])
  })

  itif(ON)("a booking of one meeting type takes the time from every other type", async () => {
    const { getAvailableSlots, resolveSlot } = await import("@/lib/booking-db")
    await book(long, "10:00", 60) // 10:00 to 11:00, the long meeting
    const quick = await getAvailableSlots(short, new Date(`${MON}T00:00:00`))
    expect(quick.filter((s) => !s.available).map((s) => s.time)).toEqual(["10:00", "10:30"])
    expect(await resolveSlot(short, MON, "10:30")).toEqual({ ok: false, reason: "taken" })
    const free = await resolveSlot(short, MON, "11:00")
    expect(free.ok).toBe(true)
    if (free.ok) expect(free.plan.hostTimezone).toBe("Asia/Tokyo")
  })

  itif(ON)("resolveSlot refuses a time that was never on the list", async () => {
    const { resolveSlot } = await import("@/lib/booking-db")
    expect(await resolveSlot(short, MON, "13:00")).toEqual({ ok: false, reason: "closed" }) // after hours
    expect(await resolveSlot(short, MON, "09:10")).toEqual({ ok: false, reason: "closed" }) // off the grid
    expect(await resolveSlot(short, "2027-06-06", "09:00")).toEqual({ ok: false, reason: "closed" }) // Sunday
    expect(await resolveSlot(999999, MON, "09:00")).toEqual({ ok: false, reason: "closed" }) // no such event type
  })

  itif(ON)("two people booking the same time at once: exactly one gets it", async () => {
    const { SlotTakenError } = await import("@/lib/booking-db")
    const results = await Promise.allSettled([book(short, "09:00", 30), book(short, "09:00", 30), book(long, "09:00", 60)])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(SlotTakenError)
  })

  itif(ON)("a cancelled booking frees its time", async () => {
    const { sql } = await import("@/lib/db")
    const { resolveSlot } = await import("@/lib/booking-db")
    expect((await resolveSlot(short, MON, "09:00")).ok).toBe(false)
    await sql`UPDATE bookings SET status = 'cancelled' WHERE start_time = ${new Date(`${MON}T00:00:00Z`).toISOString()}`
    expect((await resolveSlot(short, MON, "09:00")).ok).toBe(true)
  })

  itif(ON)("buffers keep meetings apart", async () => {
    const { sql } = await import("@/lib/db")
    const { getAvailableSlots } = await import("@/lib/booking-db")
    const [buffered] = await sql`INSERT INTO booking_event_types (slug, name, duration, buffer_before, buffer_after, min_notice) VALUES (${"buf" + u()}, 'buf', 30, 15, 15, 0) RETURNING id`
    await sql`INSERT INTO booking_availability (event_type_id, day_of_week, start_time, end_time, timezone) VALUES (${buffered.id}, 1, '09:00', '12:00', 'Asia/Tokyo')`
    const slots = await getAvailableSlots(buffered.id, new Date("2027-06-28T00:00:00")) // a Monday with nothing booked
    expect(slots.map((s) => s.time)).toEqual(["09:00", "09:45", "10:30", "11:15"])
    // On MON the long meeting holds 10:00 to 11:00 and the 09:00 booking was cancelled. Book 11:30 to 12:00 as well.
    await book(short, "11:30", 30)
    const monday = await getAvailableSlots(buffered.id, new Date(`${MON}T00:00:00`))
    const at = (t: string) => monday.find((x) => x.time === t)?.available
    expect(at("09:00")).toBe(true) // 08:45 to 09:45 is clear
    expect(at("09:45")).toBe(false) // its 15 minute buffer after reaches the 10:00 meeting
    expect(at("11:15")).toBe(false) // its 15 minute buffer after reaches the 11:30 booking
  })
})

describif(ON)("booking settings", () => {
  itif(ON)("default from the environment and can be overridden from the admin", async () => {
    const { sql } = await import("@/lib/db")
    const { getBookingSettings, saveBookingSetting } = await import("@/lib/booking-db")
    await sql`DELETE FROM booking_settings`
    const before = await getBookingSettings()
    expect(before.brandName).toBe(process.env.BOOKING_BRAND_NAME || "Slotwise")
    expect(before.timezone).toBe("Asia/Tokyo")
    expect(before.googleConnected).toBe(false)
    await saveBookingSetting("brand_name", "Acme Consulting")
    await saveBookingSetting("brand_name", "Acme Advisory") // upsert, not a duplicate
    await saveBookingSetting("send_guest_email", "false")
    const after = await getBookingSettings()
    expect(after.brandName).toBe("Acme Advisory")
    expect(after.sendGuestEmail).toBe(false)
    expect(after.sendHostEmail).toBe(true)
  })
})

import { describe, expect, it } from "vitest"
import { sameClock, timeIn, tzOffsetMs, wallTimeToInstant } from "@/lib/booking-time"

const iso = (d: Date) => d.toISOString()

describe("wallTimeToInstant", () => {
  it("reads a time in a zone without daylight saving", () => {
    expect(iso(wallTimeToInstant("2026-10-01", "09:00", "Asia/Kolkata"))).toBe("2026-10-01T03:30:00.000Z")
    expect(iso(wallTimeToInstant("2026-01-01", "00:00", "Asia/Kolkata"))).toBe("2025-12-31T18:30:00.000Z")
  })
  it("uses standard time in winter and daylight time in summer", () => {
    expect(iso(wallTimeToInstant("2026-01-15", "09:00", "America/Chicago"))).toBe("2026-01-15T15:00:00.000Z")
    expect(iso(wallTimeToInstant("2026-07-01", "09:00", "America/Chicago"))).toBe("2026-07-01T14:00:00.000Z")
    expect(iso(wallTimeToInstant("2026-07-01", "09:00", "Europe/London"))).toBe("2026-07-01T08:00:00.000Z")
  })
  it("gets the first morning after each change right", () => {
    expect(iso(wallTimeToInstant("2026-03-08", "09:00", "America/Chicago"))).toBe("2026-03-08T14:00:00.000Z")
    expect(iso(wallTimeToInstant("2026-11-01", "09:00", "America/Chicago"))).toBe("2026-11-01T15:00:00.000Z")
  })
  it("resolves skipped and repeated small-hours times to a neighbouring instant (pinned)", () => {
    expect(iso(wallTimeToInstant("2026-03-08", "02:30", "America/Chicago"))).toBe("2026-03-08T07:30:00.000Z")
    expect(iso(wallTimeToInstant("2026-11-01", "01:30", "America/Chicago"))).toBe("2026-11-01T06:30:00.000Z")
    expect(iso(wallTimeToInstant("2026-03-29", "01:30", "Europe/London"))).toBe("2026-03-29T01:30:00.000Z")
    expect(iso(wallTimeToInstant("2026-10-25", "01:30", "Europe/London"))).toBe("2026-10-25T01:30:00.000Z")
  })
  it("handles a zone ahead of UTC across midnight", () => {
    expect(iso(wallTimeToInstant("2026-07-01", "08:00", "Australia/Sydney"))).toBe("2026-06-30T22:00:00.000Z")
  })
})

describe("tzOffsetMs", () => {
  it("is the zone's lead over UTC", () => {
    const t = new Date("2026-07-01T12:00:00Z")
    expect(tzOffsetMs(t, "Asia/Kolkata")).toBe(5.5 * 3600_000)
    expect(tzOffsetMs(t, "America/Chicago")).toBe(-5 * 3600_000)
    expect(tzOffsetMs(t, "UTC")).toBe(0)
  })
  it("ignores milliseconds on the instant", () => {
    expect(tzOffsetMs(new Date("2026-07-01T12:00:00.999Z"), "UTC")).toBe(0)
  })
})

describe("timeIn and sameClock", () => {
  const slot = wallTimeToInstant("2026-10-01", "09:00", "Asia/Kolkata")
  it("shows the slot in another zone", () => {
    expect(timeIn(slot, "Asia/Kolkata")).toBe("9:00 AM")
    expect(timeIn(slot, "America/Chicago")).toBe("10:30 PM")
  })
  it("knows when two zones read the same", () => {
    expect(sameClock(slot, "Asia/Kolkata", "Asia/Calcutta")).toBe(true)
    expect(sameClock(slot, "Asia/Kolkata", "Europe/London")).toBe(false)
  })
})

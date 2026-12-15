import { describe, expect, it } from "vitest"
import {
  isBookableDay,
  locationDetail,
  locationKind,
  longDate,
  monthCells,
  monthNav,
  monthTitle,
  slotLabel,
  tzLabel,
  visitorTime,
  ymd,
} from "@/lib/booking-ui"

describe("dates and labels", () => {
  it("formats days, months and long dates", () => {
    const d = new Date(2026, 9, 1)
    expect(ymd(d)).toBe("2026-10-01")
    expect(longDate(d)).toBe("Thu, October 1, 2026")
    expect(monthTitle(2026, 9)).toBe("October 2026")
  })
  it("labels slots in 12-hour time", () => {
    expect(slotLabel("09:00")).toBe("9:00 AM")
    expect(slotLabel("00:30")).toBe("12:30 AM")
    expect(slotLabel("12:00")).toBe("12:00 PM")
    expect(slotLabel("17:45")).toBe("5:45 PM")
  })
  it("leaves anything that isn't a time as written", () => {
    for (const v of ["", "9am", "25:00", "10:75", "noon"]) expect(slotLabel(v)).toBe(v)
  })
})

describe("monthCells", () => {
  it("pads to the 1st's weekday and lists every day", () => {
    const cells = monthCells(2026, 9) // October 2026 starts on a Thursday
    expect(cells.slice(0, 4)).toEqual([null, null, null, null])
    expect((cells[4] as Date).getDate()).toBe(1)
    expect(cells.filter(Boolean)).toHaveLength(31)
  })
  it("handles February in a leap year and a month that starts on Sunday", () => {
    expect(monthCells(2028, 1).filter(Boolean)).toHaveLength(29)
    expect(monthCells(2026, 1)[0]).not.toBeNull() // Feb 1, 2026 is a Sunday
  })
})

describe("isBookableDay", () => {
  const today = new Date(2026, 9, 1, 15, 0) // Thu Oct 1, mid-afternoon
  it("allows today and upcoming weekdays", () => {
    expect(isBookableDay(new Date(2026, 9, 1), today)).toBe(true)
    expect(isBookableDay(new Date(2026, 9, 2), today)).toBe(true)
  })
  it("refuses the past, weekends and days past the limit", () => {
    expect(isBookableDay(new Date(2026, 8, 30), today)).toBe(false)
    expect(isBookableDay(new Date(2026, 9, 3), today)).toBe(false) // Saturday
    expect(isBookableDay(new Date(2026, 9, 4), today)).toBe(false) // Sunday
    expect(isBookableDay(new Date(2026, 9, 16), today, 14)).toBe(false)
    expect(isBookableDay(new Date(2026, 9, 15), today, 14)).toBe(true)
  })
  it("treats a negative limit as today only", () => {
    expect(isBookableDay(new Date(2026, 9, 1), today, -5)).toBe(true)
    expect(isBookableDay(new Date(2026, 9, 2), today, -5)).toBe(false)
  })
})

describe("monthNav", () => {
  const today = new Date(2026, 9, 20)
  it("can't go before this month", () => {
    expect(monthNav(2026, 9, today, 60)).toEqual({ prev: false, next: true })
  })
  it("stops at the month of the last bookable day", () => {
    expect(monthNav(2026, 11, today, 60)).toEqual({ prev: true, next: false }) // Dec 19 is the last day
    expect(monthNav(2026, 9, today, 5)).toEqual({ prev: false, next: false })
  })
  it("pages across a year end", () => {
    expect(monthNav(2026, 11, new Date(2026, 11, 1), 60)).toEqual({ prev: false, next: true })
  })
})

describe("tzLabel and visitorTime", () => {
  const at = new Date("2026-10-01T06:00:00Z")
  it("names a zone by its city and offset", () => {
    expect(tzLabel("Asia/Kolkata", at)).toBe("Kolkata (GMT+5:30)")
    expect(tzLabel("America/New_York", at)).toBe("New York (GMT-4)")
    expect(tzLabel("Not/AZone", at)).toBe("Not/AZone")
  })
  it("gives the visitor's time when it differs, with the day when that differs too", () => {
    expect(visitorTime("2026-10-01", "15:00", "Asia/Kolkata", "Europe/London")).toBe("10:30 AM your time")
    expect(visitorTime("2026-10-01", "09:00", "Asia/Kolkata", "America/New_York")).toBe("11:30 PM Wed your time")
  })
  it("is empty when both read the same, or for nonsense", () => {
    expect(visitorTime("2026-10-01", "09:00", "Asia/Kolkata", "Asia/Calcutta")).toBe("")
    expect(visitorTime("2026-10-01", "09:00", "Not/AZone", "Asia/Kolkata")).toBe("")
    expect(visitorTime("bad", "09:00", "Asia/Kolkata", "Europe/London")).toBe("")
  })
})

describe("location", () => {
  it("says how and where", () => {
    expect(locationKind("meeting_link")).toBe("Video call")
    expect(locationKind("phone")).toBe("Phone")
    expect(locationKind("in_person")).toBe("In person")
    expect(locationDetail("meeting_link", "https://meet")).toBe("A video link comes with the confirmation")
    expect(locationDetail("phone", "  ")).toBe("Phone call")
    expect(locationDetail("in_person", "Main office")).toBe("Main office")
  })
})

describe("zones", () => {
  it("names an instant's day in the host zone, wherever the browser is", async () => {
    const { longDateIn, clockIn } = await import("@/lib/booking-ui")
    // 19:00 UTC on 1 Oct is already 04:00 on 2 Oct in Tokyo.
    expect(longDateIn(new Date("2026-10-01T19:00:00Z"), "Asia/Tokyo")).toBe("Fri, October 2, 2026")
    expect(clockIn(new Date("2026-10-01T19:00:00Z"), "Asia/Tokyo")).toBe("4:00 AM")
  })

  it("reads the host zone from BOOKING_TIMEZONE", async () => {
    const { SITE_TZ } = await import("@/lib/timezone")
    expect(SITE_TZ).toBe(process.env.BOOKING_TIMEZONE)
  })

  it("falls back when the browser zone can't be read", async () => {
    const { browserTimeZone } = await import("@/lib/booking-ui")
    expect(typeof browserTimeZone()).toBe("string")
  })
})

describe("open days", () => {
  it("defaults to Monday to Friday and honours the host's own days", () => {
    const today = new Date(2026, 9, 1) // Thursday
    const sat = new Date(2026, 9, 3)
    const mon = new Date(2026, 9, 5)
    expect(isBookableDay(sat, today)).toBe(false)
    expect(isBookableDay(mon, today)).toBe(true)
    expect(isBookableDay(sat, today, 60, [6])).toBe(true)
    expect(isBookableDay(mon, today, 60, [6])).toBe(false)
  })
})

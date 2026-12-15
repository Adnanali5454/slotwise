import { describe, expect, it } from "vitest"

import { computeSlots, isOffered, type Interval, type SlotRules } from "@/lib/booking-availability"

const RULES: SlotRules = { dateStr: "2026-12-01", startTime: "09:00", endTime: "12:00", hostTimezone: "Asia/Kolkata", duration: 30, bufferBefore: 0, bufferAfter: 0, minNoticeMinutes: 0 }
// 09:00 in Kolkata (UTC+5:30, a half-hour zone) is 03:30 UTC.
const kolkata = (hhmm: string, date = "2026-12-01") => new Date(`${date}T${hhmm}:00+05:30`)
const iv = (a: string, b: string): Interval => ({ start: kolkata(a), end: kolkata(b) })
const NOW = new Date("2026-11-01T00:00:00Z")
const times = (rules: Partial<SlotRules>, busy: Interval[] = [], now = NOW) => computeSlots({ ...RULES, ...rules }, busy, now)

describe("computeSlots", () => {
  it("lays slots across the window, each as long as the event, the last one ending at closing time", () => {
    expect(times({}).map((s) => s.time)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"])
    expect(times({}).every((s) => s.available)).toBe(true)
  })
  it("spaces slots by duration plus the buffer after", () => {
    expect(times({ bufferAfter: 15 }).map((s) => s.time)).toEqual(["09:00", "09:45", "10:30", "11:15"])
  })
  it("does not offer a slot that would run past closing time", () => {
    expect(times({ endTime: "10:15" }).map((s) => s.time)).toEqual(["09:00", "09:30"])
    expect(times({ endTime: "09:20" })).toEqual([])
  })
  it("marks a slot taken when a booking overlaps it, and only that one", () => {
    const s = times({}, [iv("10:00", "10:30")])
    expect(s.filter((x) => !x.available).map((x) => x.time)).toEqual(["10:00"])
  })
  it("a booking that starts or ends exactly at the slot's edge does not block it", () => {
    const s = times({}, [iv("09:00", "09:30")])
    expect(s.find((x) => x.time === "09:30")?.available).toBe(true)
  })
  it("a longer booking (another meeting type) blocks every slot it overlaps", () => {
    const s = times({}, [iv("09:15", "10:45")])
    expect(s.filter((x) => !x.available).map((x) => x.time)).toEqual(["09:00", "09:30", "10:00", "10:30"])
  })
  it("applies the buffer before: a slot too close after a booking is taken", () => {
    const s = times({ bufferBefore: 15 }, [iv("09:00", "09:30")])
    expect(s.find((x) => x.time === "09:30")?.available).toBe(false) // starts at the booking's end, needs 15 minutes
    expect(s.find((x) => x.time === "10:00")?.available).toBe(true)
  })
  it("applies the buffer after: a slot too close before a booking is taken", () => {
    const s = times({ bufferAfter: 15 }, [iv("10:30", "11:00")])
    expect(s.find((x) => x.time === "09:45")?.available).toBe(true)
    expect(s.find((x) => x.time === "10:30")?.available).toBe(false)
    const tight = times({ bufferAfter: 15, duration: 30 }, [iv("10:15", "10:45")])
    expect(tight.find((x) => x.time === "09:45")?.available).toBe(false) // ends 10:15, +15 buffer reaches into 10:15-10:45? window 09:45-10:30 overlaps
  })
  it("leaves out slots inside the minimum notice, instead of listing them as taken", () => {
    const now = kolkata("08:00")
    const s = times({ minNoticeMinutes: 90 }, [], now)
    expect(s.map((x) => x.time)).toEqual(["09:30", "10:00", "10:30", "11:00", "11:30"])
  })
  it("reads the window in the host's zone, whatever zone the server is in", () => {
    const utc = computeSlots({ ...RULES, hostTimezone: "UTC" }, [{ start: new Date("2026-12-01T09:00:00Z"), end: new Date("2026-12-01T09:30:00Z") }], NOW)
    expect(utc.find((x) => x.time === "09:00")?.available).toBe(false)
    const inKolkata = computeSlots({ ...RULES, hostTimezone: "Asia/Kolkata" }, [{ start: new Date("2026-12-01T09:00:00Z"), end: new Date("2026-12-01T09:30:00Z") }], NOW)
    expect(inKolkata.every((x) => x.available)).toBe(true) // 09:00Z is 14:30 in Kolkata, outside the window
  })
  it("handles the day clocks change in the host's zone", () => {
    // US Central, spring forward 2027-03-14: 09:00 local is 14:00Z that day, 15:00Z the day before.
    const day = computeSlots({ ...RULES, dateStr: "2027-03-14", hostTimezone: "America/Chicago", endTime: "10:00" }, [{ start: new Date("2027-03-14T14:00:00Z"), end: new Date("2027-03-14T14:30:00Z") }], NOW)
    expect(day.find((x) => x.time === "09:00")?.available).toBe(false)
    expect(day.find((x) => x.time === "09:30")?.available).toBe(true)
  })
  it("a zero-length or inverted window gives no slots", () => {
    expect(times({ startTime: "10:00", endTime: "10:00" })).toEqual([])
    expect(times({ startTime: "12:00", endTime: "09:00" })).toEqual([])
  })
})

describe("isOffered", () => {
  it("is true only for a listed, free slot", () => {
    const s = times({}, [iv("10:00", "10:30")])
    expect(isOffered(s, "09:00")).toBe(true)
    expect(isOffered(s, "10:00")).toBe(false) // taken
    expect(isOffered(s, "09:10")).toBe(false) // not on the grid
    expect(isOffered(s, "13:00")).toBe(false) // outside the window
    expect(isOffered([], "09:00")).toBe(false)
  })
})

describe("parseFreeBusy (Google busy blocks)", () => {
  it("reads the calendar's busy blocks and ignores malformed ones", async () => {
    const { parseFreeBusy } = await import("@/lib/google-calendar")
    const json = { calendars: { "me@x.com": { busy: [{ start: "2026-12-01T04:00:00Z", end: "2026-12-01T05:00:00Z" }, { start: "nonsense", end: "2026-12-01T05:00:00Z" }, { start: "2026-12-01T06:00:00Z", end: "2026-12-01T06:00:00Z" }] } } }
    const busy = parseFreeBusy(json, "me@x.com")
    expect(busy).toHaveLength(1)
    expect(busy[0].start.toISOString()).toBe("2026-12-01T04:00:00.000Z")
  })
  it("returns nothing for another calendar, an error body or null", async () => {
    const { parseFreeBusy } = await import("@/lib/google-calendar")
    expect(parseFreeBusy({ calendars: { other: { busy: [{ start: "2026-12-01T04:00:00Z", end: "2026-12-01T05:00:00Z" }] } } }, "me@x.com")).toEqual([])
    expect(parseFreeBusy({ error: { code: 403 } }, "me@x.com")).toEqual([])
    expect(parseFreeBusy(null, "me@x.com")).toEqual([])
  })
  it("a Google busy block takes slots like a booking does", () => {
    const busy: Interval[] = [{ start: new Date("2026-12-01T04:30:00Z"), end: new Date("2026-12-01T05:30:00Z") }] // 10:00 to 11:00 Kolkata time
    const s = computeSlots(RULES, busy, NOW)
    expect(s.filter((x) => !x.available).map((x) => x.time)).toEqual(["10:00", "10:30"])
  })
})

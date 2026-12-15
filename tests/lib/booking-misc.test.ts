import { afterEach, describe, expect, it, vi } from "vitest"
import { escapeHtml } from "@/lib/utils"

afterEach(() => vi.unstubAllEnvs())

describe("escapeHtml", () => {
  it("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<b onmouseover="x">Tom & 'Jerry'</b>`)).toBe("&lt;b onmouseover=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/b&gt;")
  })
  it("turns null and undefined into an empty string", () => {
    expect(escapeHtml(null)).toBe("")
    expect(escapeHtml(undefined)).toBe("")
  })
})

describe("booking references", () => {
  it("use the default BK prefix and an unambiguous alphabet", async () => {
    vi.stubEnv("BOOKING_REF_PREFIX", "")
    const { generateBookingRef } = await import("@/lib/booking-db")
    for (let i = 0; i < 50; i++) expect(generateBookingRef()).toMatch(/^BK-[A-HJ-NP-Z2-9]{4}$/)
  })
  it("take a cleaned, upper-cased custom prefix", async () => {
    vi.stubEnv("BOOKING_REF_PREFIX", "acme co!")
    const { generateBookingRef } = await import("@/lib/booking-db")
    expect(generateBookingRef()).toMatch(/^ACMECO-[A-Z2-9]{4}$/)
  })
})

describe("google calendar configuration", () => {
  it("needs both the service account email and key", async () => {
    const { isGoogleConfigured } = await import("@/lib/google-calendar")
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "sa@example.iam.gserviceaccount.com")
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", "")
    expect(isGoogleConfigured()).toBe(false)
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", "not-a-real-key")
    expect(isGoogleConfigured()).toBe(true)
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"

const sent: Record<string, any>[] = []
vi.mock("@/lib/mailer", () => ({
  getMailTransporter: () => ({ sendMail: async (m: Record<string, any>) => (sent.push(m), { messageId: "x" }) }),
}))

const base = {
  guestName: `Eve <script>alert(1)</script>`,
  guestEmail: "eve@example.com",
  hostName: `Acme "Co"`,
  hostEmail: "hello@example.com",
  eventTypeName: "Intro & chat",
  startTime: new Date("2027-01-05T10:00:00Z"),
  endTime: new Date("2027-01-05T10:30:00Z"),
  timezone: "Europe/London",
  duration: 30,
  bookingRef: "BK-ABCD",
  locationType: "meeting_link",
  locationValue: "",
  meetingLink: "https://meet.example/abc?x=1&y=2",
  cancelUrl: "https://app.example/book/cancel?ref=BK-ABCD&email=eve%40example.com",
}

beforeEach(() => {
  sent.length = 0
})

describe("booking emails", () => {
  it("escape guest-supplied text in the HTML body", async () => {
    const { sendHostNotificationEmail } = await import("@/lib/booking-emails")
    expect(await sendHostNotificationEmail(base)).toBe(true)
    const [mail] = sent
    expect(mail.html).not.toContain("<script>")
    expect(mail.html).toContain("Eve &lt;script&gt;")
    expect(mail.html).toContain("Intro &amp; chat")
    expect(mail.replyTo).toBe("eve@example.com")
  })

  it("keep headers clean: no quotes or angle brackets in the display name", async () => {
    const { sendGuestConfirmationEmail } = await import("@/lib/booking-emails")
    await sendGuestConfirmationEmail(base)
    const [mail] = sent
    expect(mail.from).toBe(`"Acme Co" <hello@example.com>`)
    expect(mail.to).toBe("eve@example.com")
    expect(mail.subject).toBe("Confirmed: Intro & chat with Acme \"Co\" · BK-ABCD")
  })

  it("send host alerts to the notification address when one is set", async () => {
    const { sendHostNotificationEmail } = await import("@/lib/booking-emails")
    await sendHostNotificationEmail({ ...base, notifyEmail: "owner@example.com" })
    expect(sent[0].to).toBe("owner@example.com")
  })

  it("escape names in cancellation emails", async () => {
    const { sendCancellationEmail } = await import("@/lib/booking-emails")
    await sendCancellationEmail("eve@example.com", base.guestName, "<b>Host</b>", "hello@example.com", "Intro & chat", base.startTime, "UTC", "BK-ABCD", true)
    expect(sent[0].html).toContain("&lt;b&gt;Host&lt;/b&gt;")
    expect(sent[0].html).not.toContain("<b>Host</b>")
  })

  it("carry no personal branding", async () => {
    const { sendGuestConfirmationEmail, sendReminderEmail } = await import("@/lib/booking-emails")
    await sendGuestConfirmationEmail(base)
    await sendReminderEmail(base)
    for (const m of sent) expect(m.html).not.toMatch(/portal|C9A227|0C2340/i)
  })
})

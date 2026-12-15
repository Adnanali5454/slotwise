"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import {
  browserTimeZone,
  clockIn,
  isBookableDay,
  locationDetail,
  locationKind,
  longDate,
  longDateIn,
  monthCells,
  monthNav,
  monthTitle,
  slotLabel,
  tzLabel,
  visitorTime,
  ymd,
} from "@/lib/booking-ui"

type Question = { label: string; required: boolean; type: string }
type EventType = {
  id: number
  slug: string
  name: string
  description: string
  duration: number
  location_type: string
  location_value: string
  max_advance: number
  custom_questions: Question[] | null
  requires_confirmation: boolean
  open_days?: number[]
}
type Slot = { time: string; available: boolean }
type Booked = { ref: string; status: string; startTime: string; eventType: string; meetingLink?: string | null }
type Step = "event" | "datetime" | "form" | "confirm"

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/**
 * Booking a call, in four steps: the kind of meeting (skipped when there is
 * only one, or with firstEvent), the day and time, your details, and the confirmation. The
 * summary on the left keeps what you've chosen in view, with the time in
 * the host's zone and in yours. Talks to /api/bookings/*; slot times are
 * the host's wall-clock times.
 */
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const

/** UTM tags from the page address, passed along with the booking (and on to your webhook). */
function utmFromUrl(): Record<string, string> {
  if (typeof window === "undefined") return {}
  const q = new URLSearchParams(window.location.search)
  const out: Record<string, string> = {}
  for (const k of UTM_KEYS) {
    const v = q.get(k)
    if (v) out[k] = v
  }
  return out
}

export function BookingFlow({ prefill, thanksHref, firstEvent = false, newsletterOption = false }: { prefill?: { name?: string; email?: string; notes?: string }; thanksHref?: string; firstEvent?: boolean; newsletterOption?: boolean } = {}) {
  const router = useRouter()
  const [types, setTypes] = useState<EventType[]>([])
  const [typesState, setTypesState] = useState<"loading" | "ready" | "error">("loading")
  const [hostTz, setHostTz] = useState("UTC")
  const [brandName, setBrandName] = useState("")
  const [visitorTz, setVisitorTz] = useState("UTC")
  useEffect(() => setVisitorTz(browserTimeZone()), [])
  const [event, setEvent] = useState<EventType | null>(null)
  const [step, setStep] = useState<Step>("event")
  const [month, setMonth] = useState(() => {
    const t = new Date()
    return { year: t.getFullYear(), month: t.getMonth() }
  })
  const [day, setDay] = useState<Date | null>(null)
  const [slots, setSlots] = useState<Slot[]>([])
  const [slotsState, setSlotsState] = useState<"idle" | "loading" | "ready" | "error">("idle")
  const [time, setTime] = useState<string | null>(null)
  const [form, setForm] = useState({ name: prefill?.name ?? "", email: prefill?.email ?? "", phone: "", notes: prefill?.notes ?? "" })
  // Never ticked for them: a booking is not a newsletter signup.
  const [newsletter, setNewsletter] = useState(false)
  const [answers, setAnswers] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [booked, setBooked] = useState<Booked | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const moveFocus = useRef(false)
  const slotRequest = useRef(0)

  // The panel is hidden until the page says scripts are running (html.js). That class is set by an inline script in the
  // layout, which does not run when the visitor arrives by a client-side link (home, then "Book a call"), leaving the
  // calendar in the page but invisible. This component only mounts with scripts running, so it sets the class itself.
  useEffect(() => document.documentElement.classList.add("js"), [])

  const loadTypes = useCallback(() => {
    setTypesState("loading")
    fetch("/api/bookings/event-types")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((d) => {
        const list: EventType[] = d.eventTypes || []
        setTypes(list)
        if (d.hostTimezone) setHostTz(d.hostTimezone)
        if (d.brandName) setBrandName(d.brandName)
        // One meeting type, or the caller wants the first (the main call) without asking: straight to the calendar.
        if (list.length === 1 || (firstEvent && list.length > 1)) {
          setEvent(list[0])
          setStep("datetime")
        }
        setTypesState("ready")
      })
      .catch(() => setTypesState("error"))
  }, [firstEvent])
  useEffect(loadTypes, [loadTypes])

  // When the visitor moves to another step, its heading takes focus, so
  // keyboard and screen-reader users land on it. Not when the page itself
  // moves on (a single meeting type skips step one): that would steal focus.
  const go = (next: Step) => {
    moveFocus.current = true
    setStep(next)
  }
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    const h = heading.current
    if (!h) return
    h.focus({ preventScroll: true })
    // Bring the whole panel (summary and Back included) up under the nav
    // when the step starts above the screen; scroll-padding keeps it clear.
    const panel = h.closest(".bk")
    if (panel && panel.getBoundingClientRect().top < 0) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      panel.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" })
    }
  }, [step])

  // Slots for the chosen day. A newer request wins: a slow answer for a day
  // the visitor has already moved on from is ignored.
  useEffect(() => {
    if (!day || !event) return
    const id = ++slotRequest.current
    setSlotsState("loading")
    setSlots([])
    fetch(`/api/bookings/slots?eventTypeId=${event.id}&date=${ymd(day)}&timezone=${encodeURIComponent(visitorTz)}`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((d) => {
        if (id !== slotRequest.current) return
        setSlots(d.slots || [])
        setSlotsState("ready")
      })
      .catch(() => {
        if (id === slotRequest.current) setSlotsState("error")
      })
  }, [day, event, visitorTz])

  const today = useMemo(() => new Date(), [])
  const maxAdvance = event?.max_advance || 60
  const nav = monthNav(month.year, month.month, today, maxAdvance)
  const open = slots.filter((s) => s.available)
  const questions = event?.custom_questions ?? []
  const steps: Step[] = types.length > 1 ? ["event", "datetime", "form", "confirm"] : ["datetime", "form", "confirm"]
  const stepNo = steps.indexOf(step) + 1

  function chooseEvent(et: EventType) {
    setEvent(et)
    setDay(null)
    setTime(null)
    go("datetime")
  }

  function toForm() {
    if (!day || !time) return
    setAnswers(questions.map((_, i) => answers[i] ?? ""))
    setError("")
    go("form")
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!event || !day || !time || sending) return
    setSending(true)
    setError("")
    try {
      const res = await fetch("/api/bookings/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          utm: utmFromUrl(),
          eventTypeSlug: event.slug,
          date: ymd(day),
          time,
          timezone: visitorTz,
          guestName: form.name.trim(),
          guestEmail: form.email.trim(),
          guestPhone: form.phone.trim(),
          guestNotes: form.notes.trim(),
          newsletterOptIn: newsletter,
          customAnswers: questions.map((q, i) => ({ label: q.label, answer: (answers[i] ?? "").trim() })),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) {
        setBooked(data.booking)
        if (thanksHref) {
          // An embedding page can end on its own thank-you page; the time is kept for it in sessionStorage.
          try {
            sessionStorage.setItem("slotwise:booked", when || `${ymd(day)} ${time}`)
          } catch {}
          router.push(thanksHref)
        } else go("confirm")
      } else {
        setError(data.error || "That didn't go through. Please try again.")
      }
    } catch {
      setError("Network error. Check your connection and try again.")
    } finally {
      setSending(false)
    }
  }

  const back = step === "form" ? () => go("datetime") : step === "datetime" && types.length > 1 ? () => go("event") : null
  const when = day && time ? visitorTime(ymd(day), time, hostTz, visitorTz) : ""

  return (
    <div className="bk" data-js-only>
      <aside className="bk__summary" aria-label="Your booking">
        {back && (
          <button type="button" className="bk__back" onClick={back}>
            <span aria-hidden="true">←</span> Back
          </button>
        )}
        {brandName && <p className="bk__with">With {brandName}</p>}
        <p className="bk__event">{event?.name ?? "Choose a meeting"}</p>
        {event && (
          <dl className="bk__facts">
            <div>
              <dt>Length</dt>
              <dd>{event.duration} minutes</dd>
            </div>
            <div>
              <dt>{locationKind(event.location_type)}</dt>
              <dd>{locationDetail(event.location_type, event.location_value)}</dd>
            </div>
            {day && time && (
              <div className="bk__when">
                <dt>When</dt>
                <dd>
                  {longDate(day)}
                  <br />
                  {slotLabel(time)} <span className="bk__tz">{tzLabel(hostTz)}</span>
                  {when && <span className="bk__local">{when}</span>}
                </dd>
              </div>
            )}
          </dl>
        )}
      </aside>

      <section className="bk__main" aria-labelledby="bk-step">
        {step !== "confirm" && typesState === "ready" && stepNo > 0 && (
          <p className="bk__stepno">
            Step {stepNo} of {steps.length - 1}
          </p>
        )}

        {step === "event" && (
          <>
            <h2 className="bk__title" id="bk-step" ref={heading} tabIndex={-1}>
              What would you like to talk about?
            </h2>
            {typesState === "loading" && <p className="bk__quiet">Loading the meeting types…</p>}
            {typesState === "error" && (
              <div className="bk__problem" role="alert">
                <p>The booking options didn&apos;t load.</p>
                <button type="button" className="btn" onClick={loadTypes}>
                  Try again
                </button>
              </div>
            )}
            {typesState === "ready" && types.length === 0 && (
              <p className="bk__quiet">
                No meeting types are open right now. Please check back soon.
              </p>
            )}
            {typesState === "ready" && types.length > 0 && (
              <ul className="bk__types">
                {types.map((et) => (
                  <li key={et.id}>
                    <button type="button" className="bk__type" onClick={() => chooseEvent(et)}>
                      <span className="bk__type-name">{et.name}</span>
                      {et.description && <span className="bk__type-desc">{et.description}</span>}
                      <span className="bk__type-meta">
                        {et.duration} min · {locationKind(et.location_type)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {step === "datetime" && event && (
          <>
            <h2 className="bk__title" id="bk-step" ref={heading} tabIndex={-1}>
              Pick a day and a time
            </h2>
            <div className="cal">
              <div className="cal__head">
                <button
                  type="button"
                  className="cal__nav"
                  aria-label="Previous month"
                  disabled={!nav.prev}
                  onClick={() => setMonth((m) => (m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 }))}
                >
                  ←
                </button>
                <p className="cal__month" aria-live="polite">
                  {monthTitle(month.year, month.month)}
                </p>
                <button
                  type="button"
                  className="cal__nav"
                  aria-label="Next month"
                  disabled={!nav.next}
                  onClick={() => setMonth((m) => (m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 }))}
                >
                  →
                </button>
              </div>
              <div className="cal__grid" role="group" aria-label={monthTitle(month.year, month.month)}>
                {WEEKDAYS.map((w) => (
                  <span key={w} className="cal__dow" aria-hidden="true">
                    {w}
                  </span>
                ))}
                {monthCells(month.year, month.month).map((d, i) => {
                  if (!d) return <span key={`x${i}`} aria-hidden="true" />
                  const ok = isBookableDay(d, today, maxAdvance, event.open_days)
                  const picked = day ? ymd(day) === ymd(d) : false
                  const isToday = ymd(d) === ymd(today)
                  return (
                    <button
                      key={ymd(d)}
                      type="button"
                      className={`cal__day${picked ? " is-picked" : ""}${isToday ? " is-today" : ""}`}
                      disabled={!ok}
                      aria-pressed={picked}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={longDate(d)}
                      onClick={() => {
                        setDay(d)
                        setTime(null)
                      }}
                    >
                      {d.getDate()}
                    </button>
                  )
                })}
              </div>
            </div>

            {day && (
              <div className="slots">
                <p className="slots__title">
                  {longDate(day)} <span className="bk__tz">{tzLabel(hostTz)}</span>
                </p>
                {slotsState === "loading" && <p className="bk__quiet">Finding open times…</p>}
                {slotsState === "error" && (
                  <p className="bk__quiet" role="alert">
                    The times didn&apos;t load. Pick the day again to retry.
                  </p>
                )}
                {slotsState === "ready" && open.length === 0 && <p className="bk__quiet">Nothing open that day. Try another.</p>}
                {slotsState === "ready" && open.length > 0 && (
                  <div className="slots__grid" role="group" aria-label="Open times">
                    {open.map((s) => (
                      <button key={s.time} type="button" className={`slot${time === s.time ? " is-picked" : ""}`} aria-pressed={time === s.time} onClick={() => setTime(s.time)}>
                        {slotLabel(s.time)}
                      </button>
                    ))}
                  </div>
                )}
                {slotsState === "ready" && open.length > 0 && (
                  <button disabled={!time} type="button" className="btn btn--primary btn--lg bk__go" onClick={toForm}>
                    {time ? "Continue" : "Choose a time to continue"}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {step === "form" && event && day && time && (
          <>
            <h2 className="bk__title" id="bk-step" ref={heading} tabIndex={-1}>
              Your details
            </h2>
            <form className="bk__form" onSubmit={submit}>
              <label className="field">
                <span>Name</span>
                <input required autoComplete="name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </label>
              <label className="field">
                <span>Email</span>
                <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </label>
              <label className="field">
                <span>
                  Phone <em>(optional)</em>
                </span>
                <input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
              </label>
              {questions.map((q, i) => (
                <label key={`${q.label}-${i}`} className="field">
                  <span>
                    {q.label} {!q.required && <em>(optional)</em>}
                  </span>
                  {q.type === "textarea" ? (
                    <textarea
                      rows={3}
                      required={q.required}
                      value={answers[i] ?? ""}
                      onChange={(e) => setAnswers((a) => Object.assign([...a], { [i]: e.target.value }))}
                    />
                  ) : (
                    <input required={q.required} value={answers[i] ?? ""} onChange={(e) => setAnswers((a) => Object.assign([...a], { [i]: e.target.value }))} />
                  )}
                </label>
              ))}
              <label className="field">
                <span>
                  Anything to share before the meeting? <em>(optional)</em>
                </span>
                <textarea rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
              </label>
              {newsletterOption && (
                <label className="bk__check">
                  <input type="checkbox" checked={newsletter} onChange={(e) => setNewsletter(e.target.checked)} />
                  <span>Send me the newsletter too (optional)</span>
                </label>
              )}
              {error && (
                <p className="bk__problem" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" className="btn btn--primary btn--lg" disabled={sending}>
                {sending ? "Booking…" : event.requires_confirmation ? "Request this time" : "Book this time"}
              </button>
              <p className="bk__quiet">The confirmation goes to {form.email.trim() || "your email"}.</p>
            </form>
          </>
        )}

        {step === "confirm" && booked && (
          <>
            <h2 className="bk__title" id="bk-step" ref={heading} tabIndex={-1}>
              {booked.status === "pending" ? "Request sent." : "You're booked."}
            </h2>
            <p className="bk__lede">
              {booked.status === "pending"
                ? "You'll get an email as soon as it is confirmed."
                : `The confirmation is on its way to ${form.email.trim()}.`}
            </p>
            <dl className="bk__receipt">
              <div>
                <dt>Meeting</dt>
                <dd>{booked.eventType}</dd>
              </div>
              <div>
                <dt>When</dt>
                <dd>
                  {longDateIn(new Date(booked.startTime), hostTz)}, {clockIn(new Date(booked.startTime), hostTz)}{" "}
                  <span className="bk__tz">{tzLabel(hostTz)}</span>
                </dd>
              </div>
              <div>
                <dt>Reference</dt>
                <dd className="bk__ref">{booked.ref}</dd>
              </div>
            </dl>
            <div className="bk__after">
              {booked.meetingLink && (
                <a href={booked.meetingLink} target="_blank" rel="noopener noreferrer" className="btn btn--primary btn--lg">
                  Join link
                </a>
              )}
              <a href={`/book/cancel?ref=${encodeURIComponent(booked.ref)}&email=${encodeURIComponent(form.email.trim())}`} className="tlink">
                Need to cancel? <span className="arr" aria-hidden="true">→</span>
              </a>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

"use client"

import { useState, useEffect, useCallback, type ComponentType } from "react"
import {
  Calendar, Clock, Users, Settings, Plus, Trash2, Edit3, Check, X, ExternalLink,
  ChevronRight, AlertCircle, Loader2, Video, Phone, MapPin, Link as LinkIcon,
  Eye, Filter, Search, RefreshCw, CheckCircle, XCircle, AlertTriangle,
  ToggleLeft, ToggleRight, Copy, Globe, Mail, Bell, CalendarDays, Ban,
  BarChart3, TrendingUp, UserCheck, CalendarCheck,
  type LucideIcon,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"

type Tab = "overview" | "bookings" | "event-types" | "availability" | "settings"

// ─── Shape types ────────────────────────────────────────────────────────────
// These mirror what the admin page server-component currently hands in
// (app/admin/bookings/page.tsx). Kept loose on the edges (unknown) so
// fields we don't explicitly read don't need to be listed.

interface EventType {
  id: number
  name: string
  slug: string
  description?: string | null
  duration: number
  color?: string | null
  location_type?: string | null
  location_value?: string | null
  meeting_link?: string | null
  buffer_before?: number | null
  buffer_after?: number | null
  min_notice?: number | null
  max_advance?: number | null
  max_per_day?: number | null
  is_active?: boolean | null
  active?: boolean | null
  requires_confirmation?: boolean | null
  custom_questions?: unknown
  redirect_url?: string | null
  sort_order?: number | null
  [k: string]: unknown
}

interface BookingRow {
  id: number
  event_type_id: number
  event_type_name?: string | null
  guest_name: string
  guest_email: string
  start_time: string
  end_time: string
  status: string
  timezone?: string | null
  notes?: string | null
  meeting_link?: string | null
  google_meet_link?: string | null
  google_event_id?: string | null
  et_color?: string | null
  duration?: number | null
  booking_ref?: string | null
  guest_notes?: string | null
  [k: string]: unknown
}

interface AvailabilityOverride {
  id: number
  date: string
  is_available: boolean
  start_time?: string | null
  end_time?: string | null
  reason?: string | null
}

interface BookingSettings {
  timezone: string
  brandName: string
  hostEmail?: string
  bookingPageTitle: string
  bookingPageSubtitle: string
  confirmationMessage: string
  reminderHours: number
  sendGuestEmail: boolean
  sendHostEmail: boolean
  googleConnected: boolean
  googleCalendarId: string
  emailFrom: string
  [k: string]: unknown
}

interface AdminBookingsInitialData {
  eventTypes: EventType[]
  settings: BookingSettings | null
  upcomingBookings: BookingRow[]
  recentBookings: BookingRow[]
  stats: {
    total: number
    upcoming: number
    cancelled: number
    completed: number
    today: number
  }
  googleConfigured: boolean
  serviceAccountEmail: string
  error?: string
}

const DAYS_OF_WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const TIMEZONES = [
  "UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Phoenix", "America/Anchorage", "Pacific/Honolulu",
  "Europe/London", "Europe/Paris", "Asia/Dubai", "Asia/Karachi",
  "Asia/Singapore", "Australia/Sydney",
]

const STATUS_STYLES: Record<string, string> = {
  confirmed: "bg-green-100 text-green-700",
  pending: "bg-amber-100 text-amber-700",
  cancelled: "bg-red-100 text-red-600",
  completed: "bg-blue-100 text-blue-700",
  no_show: "bg-gray-100 text-gray-600",
}

const STATUS_ICON: Record<string, LucideIcon> = {
  confirmed: CheckCircle,
  pending: AlertTriangle,
  cancelled: XCircle,
  completed: Check,
  no_show: Ban,
}

function formatDateTime(isoStr: string, timezone: string): string {
  return new Date(isoStr).toLocaleString("en-US", {
    timeZone: timezone,
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  })
}

function formatDate(isoStr: string, timezone: string): string {
  return new Date(isoStr).toLocaleDateString("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", year: "numeric" })
}

function formatTime(isoStr: string, timezone: string): string {
  return new Date(isoStr).toLocaleTimeString("en-US", {
    timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true,
  })
}


/** Extract a displayable error message from an unknown catch value. */
function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return 'Action failed'
}

interface StatCardProps {
  icon: LucideIcon
  label: string
  value: string | number
  color?: string
  bg?: string
}

function StatCard({ icon: Icon, label, value, color = "text-[#111827]", bg = "" }: StatCardProps) {
  return (
    <Card className={bg}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-gray-600">{label}</CardTitle>
        <Icon className={`w-4 h-4 ${color}`} />
      </CardHeader>
      <CardContent>
        <div className={`text-3xl font-bold ${color}`}>{value}</div>
      </CardContent>
    </Card>
  )
}

export function AdminBookingsClient({ initialData }: { initialData: AdminBookingsInitialData }) {
  const [tab, setTab] = useState<Tab>("overview")
  const [data, setData] = useState(initialData)
  const [origin, setOrigin] = useState("")
  useEffect(() => setOrigin(window.location.origin), [])

  // Bookings list state
  const [bookings, setBookings] = useState<BookingRow[]>(initialData.recentBookings || [])
  const [bookingsTotal, setBookingsTotal] = useState(0)
  const [bookingsLoading, setBookingsLoading] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [actionLoading, setActionLoading] = useState<number | null>(null)

  // Event types state
  const [eventTypes, setEventTypes] = useState<EventType[]>(initialData.eventTypes || [])
  const [editingET, setEditingET] = useState<EventType | null>(null)
  const [creatingET, setCreatingET] = useState(false)

  // Editable shape for the event-type form — diverges from EventType because
  // the form uses camelCase field names while the DB row uses snake_case.
  interface EtForm {
    name: string
    slug: string
    description: string
    duration: number
    bufferBefore: number
    bufferAfter: number
    maxPerDay: number
    locationType: string
    locationValue: string
    meetingLink: string
    color: string
    active: boolean
    requiresConfirmation: boolean
    minNotice: number
    maxAdvance: number
    customQuestions: Array<{ label: string; required: boolean; type: string }>
    redirectUrl: string
    sortOrder: number
    id?: number
  }

  const [etForm, setEtForm] = useState<EtForm>({
    name: "", slug: "", description: "", duration: 30, bufferBefore: 0, bufferAfter: 15,
    maxPerDay: 10, locationType: "meeting_link", locationValue: "", meetingLink: "",
    color: "#4F46E5", active: true, requiresConfirmation: false, minNotice: 60,
    maxAdvance: 60, customQuestions: [], redirectUrl: "", sortOrder: 0,
  })
  const [etSaving, setEtSaving] = useState(false)
  const [etError, setEtError] = useState("")

  // Availability state — client uses camelCase for the form/API shape.
  interface AvailabilityRow {
    id?: number
    dayOfWeek: number
    startTime: string
    endTime: string
    isAvailable: boolean
  }
  const [selectedETForAvail, setSelectedETForAvail] = useState<EventType | null>(null)
  const [availability, setAvailability] = useState<AvailabilityRow[]>([])
  const [overrides, setOverrides] = useState<AvailabilityOverride[]>([])
  const [availLoading, setAvailLoading] = useState(false)
  const [availSaving, setAvailSaving] = useState(false)
  const [newOverride, setNewOverride] = useState({ date: "", isAvailable: false, startTime: "", endTime: "", reason: "" })

  // Settings state
  // Settings is null on the server if the DB isn't reachable; fall back to a
  // minimal default so the rest of the component can render strict-safely.
  const SETTINGS_DEFAULT: BookingSettings = {
    timezone: "UTC",
    brandName: "",
    hostEmail: "",
    bookingPageTitle: "",
    bookingPageSubtitle: "",
    confirmationMessage: "",
    reminderHours: 24,
    sendGuestEmail: true,
    sendHostEmail: true,
    googleConnected: false,
    googleCalendarId: "",
    emailFrom: "",
  }
  const [settings, setSettings] = useState<BookingSettings>(
    initialData.settings || SETTINGS_DEFAULT
  )
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsSuccess, setSettingsSuccess] = useState(false)
  const [calTestLoading, setCalTestLoading] = useState(false)
  const [calTestResult, setCalTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [emailTestLoading, setEmailTestLoading] = useState(false)
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; msg: string } | null>(null)

  // Toast
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null)
  const showToast = (msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3500)
  }

  // Check URL params for tab selection
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("tab")) {
      setTab(params.get("tab") as Tab)
    }
  }, [])

  const fetchBookings = useCallback(async () => {
    setBookingsLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set("status", statusFilter)
      if (searchQuery) params.set("search", searchQuery)
      const res = await fetch(`/api/admin/bookings?${params}`)
      const d = await res.json()
      setBookings(d.bookings || [])
      setBookingsTotal(d.total || 0)
    } catch { showToast("Failed to load bookings", "error") }
    finally { setBookingsLoading(false) }
  }, [statusFilter, searchQuery])

  useEffect(() => {
    if (tab === "bookings") fetchBookings()
  }, [tab, fetchBookings])

  const fetchAvailability = async (et: EventType) => {
    setAvailLoading(true)
    setSelectedETForAvail(et)
    try {
      const res = await fetch(`/api/admin/bookings/availability?eventTypeId=${et.id}`)
      const d = await res.json()
      
      // Build full week availability
      const availMap: Record<number, any> = {}
      for (const a of d.availability || []) {
        availMap[a.day_of_week] = a
      }
      const fullAvail = DAYS_OF_WEEK.map((_, i) => ({
        dayOfWeek: i,
        startTime: availMap[i]?.start_time || "09:00",
        endTime: availMap[i]?.end_time || "17:00",
        isAvailable: availMap[i] !== undefined ? availMap[i].is_available : (i >= 1 && i <= 5),
      }))
      setAvailability(fullAvail)
      setOverrides(d.overrides || [])
    } catch { showToast("Failed to load availability", "error") }
    finally { setAvailLoading(false) }
  }

  const handleBookingAction = async (bookingId: number, action: string) => {
    setActionLoading(bookingId)
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, action }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error)
      showToast(`Booking ${action}d successfully`)
      fetchBookings()
    } catch (e: unknown) {
      showToast(errMsg(e) || "Action failed", "error")
    } finally {
      setActionLoading(null)
    }
  }

  const handleSaveEventType = async () => {
    setEtSaving(true)
    setEtError("")
    try {
      const method = editingET ? "PUT" : "POST"
      const url = "/api/admin/bookings/event-types"
      const body = editingET ? { id: editingET.id, ...etForm } : etForm
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error)
      showToast(`Event type ${editingET ? "updated" : "created"} successfully`)
      setEditingET(null)
      setCreatingET(false)
      // Refresh event types
      const etRes = await fetch("/api/admin/bookings/event-types")
      const etData = await etRes.json()
      setEventTypes(etData.eventTypes || [])
    } catch (e: unknown) {
      setEtError(errMsg(e))
    } finally {
      setEtSaving(false)
    }
  }

  const handleDeleteET = async (id: number) => {
    if (!confirm("Delete this event type? This cannot be undone.")) return
    try {
      const res = await fetch(`/api/admin/bookings/event-types?id=${id}`, { method: "DELETE" })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error)
      showToast("Event type deleted")
      setEventTypes((prev) => prev.filter((et) => et.id !== id))
    } catch (e: unknown) {
      showToast(errMsg(e), "error")
    }
  }

  const handleSaveAvailability = async () => {
    if (!selectedETForAvail) return
    setAvailSaving(true)
    try {
      const res = await fetch("/api/admin/bookings/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventTypeId: selectedETForAvail.id,
          availability,
          timezone: settings.timezone || "UTC",
        }),
      })
      if (!res.ok) throw new Error("Failed to save")
      showToast("Availability saved successfully")
    } catch (e: unknown) {
      showToast(errMsg(e), "error")
    } finally {
      setAvailSaving(false)
    }
  }

  const handleAddOverride = async () => {
    if (!selectedETForAvail || !newOverride.date) return
    try {
      const res = await fetch("/api/admin/bookings/availability", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventTypeId: selectedETForAvail.id, ...newOverride }),
      })
      if (!res.ok) throw new Error("Failed to add override")
      showToast("Date override added")
      setNewOverride({ date: "", isAvailable: false, startTime: "", endTime: "", reason: "" })
      fetchAvailability(selectedETForAvail)
    } catch (e: unknown) {
      showToast(errMsg(e), "error")
    }
  }

  const handleRemoveOverride = async (id: number) => {
    try {
      await fetch(`/api/admin/bookings/availability?id=${id}`, { method: "DELETE" })
      setOverrides(prev => prev.filter((o) => o.id !== id))
      showToast("Override removed")
    } catch {
      showToast("Failed to remove override", "error")
    }
  }

  const handleSaveSettings = async () => {
    setSettingsSaving(true)
    try {
      const res = await fetch("/api/admin/bookings/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          settings: {
            google_calendar_id:    settings.googleCalendarId,
            email_from:            settings.emailFrom,
            host_email:            settings.hostEmail,
            brand_name:            settings.brandName,
            booking_page_title:    settings.bookingPageTitle,
            booking_page_subtitle: settings.bookingPageSubtitle,
            confirmation_message:  settings.confirmationMessage,
            reminder_hours:        settings.reminderHours,
            send_guest_email:      String(settings.sendGuestEmail ?? true),
            send_host_email:       String(settings.sendHostEmail ?? true),
          },
        }),
      })
      if (!res.ok) throw new Error("Failed to save settings")
      showToast("Settings saved successfully")
      setSettingsSuccess(true)
      setTimeout(() => setSettingsSuccess(false), 3000)
    } catch (e: unknown) {
      showToast(errMsg(e), "error")
    } finally {
      setSettingsSaving(false)
    }
  }

  const handleGoogleDisconnect = async () => {
    if (!confirm("Clear the Calendar ID? Google Calendar sync will stop until you re-enter it.")) return
    try {
      await fetch("/api/admin/bookings/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "google_disconnect" }),
      })
      showToast("Calendar ID cleared")
      setSettings((s) => ({ ...s, googleConnected: false, googleCalendarId: "" }))
    } catch {
      showToast("Failed to disconnect", "error")
    }
  }

  const handleTestCalendar = async () => {
    setCalTestLoading(true)
    setCalTestResult(null)
    try {
      const res = await fetch("/api/admin/bookings/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_calendar", calendarId: settings.googleCalendarId }),
      })
      const d = await res.json()
      if (d.success) {
        setCalTestResult({
          ok: true,
          msg: "✓ Calendar connected! Bookings will appear in your Google Calendar. Add a static meeting link (Zoom/Meet) in your Event Type settings.",
        })
      } else {
        setCalTestResult({ ok: false, msg: d.error || "Connection failed" })
      }
    } catch (e: unknown) {
      setCalTestResult({ ok: false, msg: errMsg(e) })
    } finally {
      setCalTestLoading(false)
    }
  }

  const handleTestEmail = async () => {
    const toEmail = settings.emailFrom || ""
    if (!toEmail) { showToast("Set a Reply-From Email first", "error"); return }
    setEmailTestLoading(true)
    setEmailTestResult(null)
    try {
      const res = await fetch("/api/admin/bookings/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_email", toEmail }),
      })
      const d = await res.json()
      if (d.success) {
        setEmailTestResult({ ok: true, msg: `✓ Test email sent to ${toEmail} from ${d.sentFrom}. Check your inbox.` })
      } else {
        setEmailTestResult({ ok: false, msg: `✗ ${d.error}${d.sentFrom ? ` (from: ${d.sentFrom})` : ""}` })
      }
    } catch (e: unknown) {
      setEmailTestResult({ ok: false, msg: errMsg(e) })
    } finally {
      setEmailTestLoading(false)
    }
  }

  const etFormDefault: EtForm = {
    name: "", slug: "", description: "", duration: 30, bufferBefore: 0, bufferAfter: 15,
    maxPerDay: 10, locationType: "meeting_link", locationValue: "", meetingLink: "",
    color: "#4F46E5", active: true, requiresConfirmation: false, minNotice: 60,
    maxAdvance: 60, customQuestions: [], redirectUrl: "", sortOrder: 0,
  }

  const tabs = [
    { id: "overview", label: "Overview", icon: BarChart3 },
    { id: "bookings", label: "Bookings", icon: CalendarDays },
    { id: "event-types", label: "Event Types", icon: Clock },
    { id: "availability", label: "Availability", icon: CalendarCheck },
    { id: "settings", label: "Settings", icon: Settings },
  ] as const

  return (
    <div className="max-w-7xl mx-auto">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-4 right-4 z-50 px-5 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 transition-all animate-in slide-in-from-top-2 ${
          toast.type === "success" ? "bg-green-600 text-white" : "bg-red-600 text-white"
        }`}>
          {toast.type === "success" ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Bookings</h1>
          <p className="text-gray-500 mt-1">Manage your meetings and availability</p>
        </div>
        <div className="flex gap-3">
          <a
            href="/book"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:text-[#111827] hover:border-[#4F46E5] transition-all"
          >
            <ExternalLink className="w-4 h-4" />
            Preview Booking Page
          </a>
          <Button
            onClick={() => { setCreatingET(true); setEditingET(null); setEtForm(etFormDefault); setTab("event-types") }}
            className="gap-2 bg-[#111827] hover:bg-[#111827]/90"
          >
            <Plus className="w-4 h-4" />
            New Event Type
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 p-1 rounded-xl mb-6 overflow-x-auto">
        {tabs.map(t => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as Tab)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                tab === t.id
                  ? "bg-white text-[#111827] shadow-sm"
                  : "text-gray-600 hover:text-[#111827]"
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <StatCard icon={Users} label="Total Bookings" value={data.stats.total} />
            <StatCard icon={CalendarCheck} label="Upcoming" value={data.stats.upcoming} color="text-green-600" />
            <StatCard icon={TrendingUp} label="Today" value={data.stats.today} color="text-blue-600" />
            <StatCard icon={Check} label="Completed" value={data.stats.completed} color="text-purple-600" />
            <StatCard icon={XCircle} label="Cancelled" value={data.stats.cancelled} color="text-red-500" />
          </div>

          {/* Upcoming bookings */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Upcoming Meetings</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setTab("bookings")} className="text-xs text-gray-500">
                  View all →
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {data.upcomingBookings.length === 0 ? (
                <div className="text-center py-10 text-gray-400">
                  <Calendar className="w-10 h-10 mx-auto mb-2 opacity-40" />
                  No upcoming meetings
                </div>
              ) : (
                <div className="space-y-3">
                  {data.upcomingBookings.slice(0, 5).map((b) => (
                    <div key={b.id} className="flex items-center gap-4 p-4 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors">
                      <div className="w-3 h-3 rounded-full shrink-0" style={{ background: (b.et_color ?? "#4F46E5") }} />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-[#111827] truncate">{b.guest_name}</div>
                        <div className="text-sm text-gray-500 truncate">{b.event_type_name}</div>
                      </div>
                      <div className="text-right text-sm">
                        <div className="text-[#111827] font-medium">{formatDate(b.start_time, b.timezone || settings.timezone)}</div>
                        <div className="text-gray-500">{formatTime(b.start_time, b.timezone || settings.timezone)}</div>
                      </div>
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${STATUS_STYLES[b.status]}`}>
                        {b.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Event type quick stats */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Event Types</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {eventTypes.length === 0 ? (
                <div className="text-center py-8 text-gray-400">No event types configured</div>
              ) : (
                <div className="grid md:grid-cols-2 gap-3">
                  {eventTypes.map((et) => (
                    <div key={et.id} className="p-4 border border-gray-200 rounded-xl flex items-center gap-3">
                      <div className="w-4 h-4 rounded-full shrink-0" style={{ background: et.color ?? "#4F46E5" }} />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-[#111827] truncate">{et.name}</div>
                        <div className="text-sm text-gray-500">{et.duration} min · {(et.location_type ?? "").replace("_", " ")}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${et.active ? "bg-green-500" : "bg-gray-300"}`} />
                        <button
                          onClick={() => {
                            const link = `${window.location.origin}/book`
                            navigator.clipboard.writeText(link)
                            showToast("Booking link copied!")
                          }}
                          className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 transition-colors"
                          title="Copy booking link"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── BOOKINGS ─────────────────────────────────────────────────────── */}
      {tab === "bookings" && (
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row gap-3">
              {/* Search */}
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by name, email, or reference..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && fetchBookings()}
                  className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                />
              </div>
              {/* Status filter */}
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none bg-white"
              >
                <option value="">All statuses</option>
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_show">No Show</option>
              </select>
              <Button onClick={fetchBookings} variant="outline" size="sm" className="gap-1.5">
                <RefreshCw className="w-4 h-4" />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {bookingsLoading ? (
              <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" /></div>
            ) : bookings.length === 0 ? (
              <div className="text-center py-16 text-gray-400">
                <Calendar className="w-12 h-12 mx-auto mb-3 opacity-30" />
                No bookings found
              </div>
            ) : (
              <div className="space-y-3">
                {bookings.map((b) => {
                  const StatusIcon = STATUS_ICON[b.status] || CheckCircle
                  return (
                    <div key={b.id} className="p-4 border border-gray-200 rounded-xl hover:border-[#4F46E5]/30 hover:bg-[#4F46E5]/5 transition-all">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: (b.et_color ?? "#4F46E5") }} />
                            <span className="font-semibold text-[#111827]">{b.guest_name}</span>
                            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLES[b.status]}`}>
                              <StatusIcon className="w-3 h-3" />
                              {b.status}
                            </span>
                          </div>
                          <div className="text-sm text-gray-600">{b.event_type_name} · {b.duration} min</div>
                          <div className="flex flex-wrap gap-3 mt-1.5 text-xs text-gray-500">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {formatDateTime(b.start_time, b.timezone || settings.timezone)}
                            </span>
                            <span className="flex items-center gap-1">
                              <Mail className="w-3 h-3" />
                              {b.guest_email}
                            </span>
                            <span className="font-mono text-[#4F46E5]">{b.booking_ref}</span>
                          </div>
                          {(b.google_meet_link || b.meeting_link) && (
                            <div className="mt-1.5 text-xs text-gray-400 font-mono truncate max-w-xs">
                              {b.google_meet_link || b.meeting_link}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {/* Meeting link */}
                          {(b.google_meet_link || b.meeting_link) && (
                            <a
                              href={b.google_meet_link || b.meeting_link || undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg hover:bg-blue-700 transition-colors"
                            >
                              <Video className="w-3.5 h-3.5" />
                              Join
                            </a>
                          )}

                          {/* Actions */}
                          {b.status === "pending" && (
                            <button
                              onClick={() => handleBookingAction(b.id, "confirm")}
                              disabled={actionLoading === b.id}
                              className="px-3 py-1.5 bg-green-600 text-white text-xs font-medium rounded-lg hover:bg-green-700 transition-colors disabled:opacity-60"
                            >
                              Confirm
                            </button>
                          )}
                          {b.status === "confirmed" && new Date(b.start_time) < new Date() && (
                            <button
                              onClick={() => handleBookingAction(b.id, "complete")}
                              disabled={actionLoading === b.id}
                              className="px-3 py-1.5 bg-purple-600 text-white text-xs font-medium rounded-lg hover:bg-purple-700 transition-colors disabled:opacity-60"
                            >
                              Complete
                            </button>
                          )}
                          {!["cancelled", "completed"].includes(b.status) && (
                            <button
                              onClick={() => handleBookingAction(b.id, "cancel")}
                              disabled={actionLoading === b.id}
                              className="px-3 py-1.5 bg-red-100 text-red-700 text-xs font-medium rounded-lg hover:bg-red-200 transition-colors disabled:opacity-60 flex items-center gap-1"
                            >
                              {actionLoading === b.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                              Cancel
                            </button>
                          )}
                          {b.status === "confirmed" && (
                            <button
                              onClick={() => handleBookingAction(b.id, "no_show")}
                              disabled={actionLoading === b.id}
                              className="px-3 py-1.5 bg-gray-100 text-gray-600 text-xs font-medium rounded-lg hover:bg-gray-200 transition-colors"
                            >
                              No Show
                            </button>
                          )}
                        </div>
                      </div>

                      {b.guest_notes && (
                        <div className="mt-2 pl-4 text-xs text-gray-500 italic border-l-2 border-gray-200">
                          {b.guest_notes}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── EVENT TYPES ──────────────────────────────────────────────────── */}
      {tab === "event-types" && (
        <div className="space-y-6">
          {/* Create / Edit form */}
          {(creatingET || editingET) && (
            <Card className="border-[#4F46E5]/30 shadow-lg">
              <CardHeader>
                <CardTitle>{editingET ? "Edit Event Type" : "Create Event Type"}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Name *</label>
                    <input
                      type="text"
                      value={etForm.name}
                      onChange={e => {
                        const name = e.target.value
                        const slug = !editingET ? name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : etForm.slug
                        setEtForm((f) => ({ ...f, name, slug }))
                      }}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                      placeholder="30-Minute Meeting"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">URL Slug *</label>
                    <div className="flex items-center">
                      <span className="text-sm text-gray-400 px-3 py-2.5 bg-gray-50 border border-r-0 border-gray-200 rounded-l-lg">/book/</span>
                      <input
                        type="text"
                        value={etForm.slug}
                        onChange={e => setEtForm((f) => ({ ...f, slug: e.target.value }))}
                        disabled={!!editingET}
                        className="flex-1 px-3 py-2.5 border border-gray-200 rounded-r-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none disabled:bg-gray-50"
                        placeholder="30min"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Description</label>
                    <textarea
                      value={etForm.description}
                      onChange={e => setEtForm((f) => ({ ...f, description: e.target.value }))}
                      rows={2}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none resize-none"
                      placeholder="Brief description shown to guests"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Duration (minutes)</label>
                    <select
                      value={etForm.duration}
                      onChange={e => setEtForm((f) => ({ ...f, duration: parseInt(e.target.value) }))}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none bg-white"
                    >
                      {[15,20,30,45,60,90,120].map(d => (
                        <option key={d} value={d}>{d} minutes</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={etForm.color}
                        onChange={e => setEtForm((f) => ({ ...f, color: e.target.value }))}
                        className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={etForm.color}
                        onChange={e => setEtForm((f) => ({ ...f, color: e.target.value }))}
                        className="flex-1 px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Location Type</label>
                    <select
                      value={etForm.locationType}
                      onChange={e => setEtForm((f) => ({ ...f, locationType: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none bg-white"
                    >
                      <option value="meeting_link">Video Call (Meeting Link)</option>
                      <option value="phone">Phone Call</option>
                      <option value="in_person">In Person</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      {etForm.locationType === "meeting_link" ? "Meeting Link (Zoom/Meet/Teams)" : "Location Details"}
                    </label>
                    <input
                      type="text"
                      value={etForm.locationValue}
                      onChange={e => setEtForm((f) => ({ ...f, locationValue: e.target.value, meetingLink: etForm.locationType === "meeting_link" ? e.target.value : etForm.meetingLink }))}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                      placeholder={etForm.locationType === "meeting_link" ? "https://meet.google.com/..." : etForm.locationType === "phone" ? "+1 (555) 000-0000" : "Address or custom text"}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Buffer Before (min)</label>
                    <input
                      type="number"
                      value={etForm.bufferBefore}
                      onChange={e => setEtForm((f) => ({ ...f, bufferBefore: parseInt(e.target.value) || 0 }))}
                      min={0} max={60}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Buffer After (min)</label>
                    <input
                      type="number"
                      value={etForm.bufferAfter}
                      onChange={e => setEtForm((f) => ({ ...f, bufferAfter: parseInt(e.target.value) || 0 }))}
                      min={0} max={60}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Min Notice (minutes before booking)</label>
                    <input
                      type="number"
                      value={etForm.minNotice}
                      onChange={e => setEtForm((f) => ({ ...f, minNotice: parseInt(e.target.value) || 0 }))}
                      min={0}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Max Advance Days</label>
                    <input
                      type="number"
                      value={etForm.maxAdvance}
                      onChange={e => setEtForm((f) => ({ ...f, maxAdvance: parseInt(e.target.value) || 60 }))}
                      min={1} max={365}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Max Bookings Per Day</label>
                    <input
                      type="number"
                      value={etForm.maxPerDay}
                      onChange={e => setEtForm((f) => ({ ...f, maxPerDay: parseInt(e.target.value) || 10 }))}
                      min={1}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent outline-none"
                    />
                  </div>

                  {/* Toggles */}
                  <div className="md:col-span-2 flex flex-wrap gap-6">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <div
                        onClick={() => setEtForm((f) => ({ ...f, active: !f.active }))}
                        className={`relative w-11 h-6 rounded-full transition-colors ${etForm.active ? "bg-[#4F46E5]" : "bg-gray-300"}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${etForm.active ? "translate-x-5" : ""}`} />
                      </div>
                      <span className="text-sm font-medium text-gray-700">Active (visible to guests)</span>
                    </label>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <div
                        onClick={() => setEtForm((f) => ({ ...f, requiresConfirmation: !f.requiresConfirmation }))}
                        className={`relative w-11 h-6 rounded-full transition-colors ${etForm.requiresConfirmation ? "bg-[#111827]" : "bg-gray-300"}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${etForm.requiresConfirmation ? "translate-x-5" : ""}`} />
                      </div>
                      <span className="text-sm font-medium text-gray-700">Requires manual confirmation</span>
                    </label>
                  </div>
                </div>

                {/* Custom Questions */}
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <div className="flex items-center justify-between mb-3">
                    <label className="text-sm font-medium text-gray-700">Custom Questions</label>
                    <button
                      onClick={() => setEtForm((f) => ({ ...f, customQuestions: [...f.customQuestions, { label: "", required: false, type: "text" }] }))}
                      className="text-xs text-[#4F46E5] hover:text-[#4F46E5]/80 font-medium flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add Question
                    </button>
                  </div>
                  {etForm.customQuestions.map((q, i: number) => (
                    <div key={i} className="flex items-center gap-2 mb-2">
                      <input
                        type="text"
                        value={q.label}
                        onChange={e => {
                          const qs = [...etForm.customQuestions]
                          qs[i] = { ...qs[i], label: e.target.value }
                          setEtForm((f) => ({ ...f, customQuestions: qs }))
                        }}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                        placeholder="Question text"
                      />
                      <select
                        value={q.type}
                        onChange={e => {
                          const qs = [...etForm.customQuestions]
                          qs[i] = { ...qs[i], type: e.target.value }
                          setEtForm((f) => ({ ...f, customQuestions: qs }))
                        }}
                        className="px-2 py-2 border border-gray-200 rounded-lg text-sm outline-none bg-white"
                      >
                        <option value="text">Text</option>
                        <option value="textarea">Long text</option>
                      </select>
                      <label className="flex items-center gap-1 text-xs text-gray-600 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={e => {
                            const qs = [...etForm.customQuestions]
                            qs[i] = { ...qs[i], required: e.target.checked }
                            setEtForm((f) => ({ ...f, customQuestions: qs }))
                          }}
                        />
                        Required
                      </label>
                      <button
                        onClick={() => setEtForm((f) => ({ ...f, customQuestions: f.customQuestions.filter((_, j: number) => j !== i) }))}
                        className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {etError && (
                  <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {etError}
                  </div>
                )}

                <div className="flex gap-3 mt-6">
                  <button
                    onClick={() => { setCreatingET(false); setEditingET(null); setEtError("") }}
                    className="px-5 py-2.5 border border-gray-200 rounded-xl text-gray-600 text-sm hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEventType}
                    disabled={etSaving || !etForm.name || !etForm.slug}
                    className="px-6 py-2.5 bg-[#111827] text-white rounded-xl text-sm font-medium hover:bg-[#111827]/90 disabled:opacity-60 flex items-center gap-2"
                  >
                    {etSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    {editingET ? "Save Changes" : "Create Event Type"}
                  </button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Event type list */}
          <div className="space-y-3">
            {eventTypes.length === 0 && !creatingET ? (
              <Card>
                <CardContent className="py-16 text-center">
                  <Clock className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                  <p className="text-gray-500 mb-4">No event types yet. Create your first one!</p>
                  <button
                    onClick={() => { setCreatingET(true); setEditingET(null); setEtForm(etFormDefault) }}
                    className="px-5 py-2.5 bg-[#111827] text-white rounded-xl text-sm font-medium hover:bg-[#111827]/90 inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Create Event Type
                  </button>
                </CardContent>
              </Card>
            ) : eventTypes.map((et) => (
              <Card key={et.id} className="hover:border-[#4F46E5]/40 transition-colors">
                <CardContent className="py-4">
                  <div className="flex items-center gap-4">
                    <div className="w-4 h-4 rounded-full shrink-0" style={{ background: et.color ?? "#4F46E5" }} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#111827]">{et.name}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${et.active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                          {et.active ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <div className="text-sm text-gray-500 mt-0.5">
                        {et.duration} min · {(et.location_type ?? "").replace("_"," ")} · /{et.slug}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/book`)
                          showToast("Booking link copied!")
                        }}
                        className="p-2 text-gray-400 hover:text-[#4F46E5] hover:bg-[#4F46E5]/10 rounded-lg transition-colors"
                        title="Copy link"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          fetchAvailability(et)
                          setTab("availability")
                        }}
                        className="p-2 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"
                        title="Edit availability"
                      >
                        <CalendarDays className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setEditingET(et)
                          setCreatingET(false)
                          // Parse custom_questions defensively — stored as JSON string
                          // by older migrations, JSONB (already an array) by newer ones.
                          const cqRaw = et.custom_questions
                          const customQuestions = typeof cqRaw === "string"
                            ? (JSON.parse(cqRaw || "[]") as EtForm["customQuestions"])
                            : (Array.isArray(cqRaw) ? (cqRaw as EtForm["customQuestions"]) : [])
                          setEtForm({
                            name: et.name, slug: et.slug, description: et.description || "",
                            duration: et.duration, bufferBefore: et.buffer_before ?? 0,
                            bufferAfter: et.buffer_after ?? 15, maxPerDay: et.max_per_day ?? 10,
                            locationType: et.location_type ?? "meeting_link",
                            locationValue: et.location_value ?? "",
                            meetingLink: et.meeting_link ?? "",
                            color: et.color ?? "#4F46E5",
                            active: et.active ?? et.is_active ?? true,
                            requiresConfirmation: et.requires_confirmation ?? false,
                            minNotice: et.min_notice ?? 60,
                            maxAdvance: et.max_advance ?? 60,
                            customQuestions,
                            redirectUrl: et.redirect_url ?? "",
                            sortOrder: et.sort_order ?? 0,
                          })
                          setEtError("")
                        }}
                        className="p-2 text-gray-400 hover:text-[#111827] hover:bg-gray-100 rounded-lg transition-colors"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteET(et.id)}
                        className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* ── AVAILABILITY ─────────────────────────────────────────────────── */}
      {tab === "availability" && (
        <div className="space-y-6">
          {/* Event type selector */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Select Event Type</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-3 gap-3">
                {eventTypes.map((et) => (
                  <button
                    key={et.id}
                    onClick={() => fetchAvailability(et)}
                    className={`p-3 rounded-xl border-2 text-left transition-all ${
                      selectedETForAvail?.id === et.id
                        ? "border-[#4F46E5] bg-[#4F46E5]/5"
                        : "border-gray-200 hover:border-[#4F46E5]/40"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ background: et.color ?? "#4F46E5" }} />
                      <span className="font-medium text-sm text-[#111827]">{et.name}</span>
                    </div>
                    <div className="text-xs text-gray-400 mt-1">{et.duration} min</div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {selectedETForAvail && (
            <>
              {availLoading ? (
                <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 animate-spin text-[#4F46E5]" /></div>
              ) : (
                <>
                  {/* Weekly availability */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Weekly Availability — {selectedETForAvail.name}</CardTitle>
                      <CardDescription>Set your available hours for each day of the week</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        {availability.map((a, i) => (
                          <div key={i} className="flex items-center gap-4 py-2 border-b border-gray-50 last:border-0">
                            <div className="w-28 shrink-0">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <div
                                  onClick={() => {
                                    const newA = [...availability]
                                    newA[i] = { ...newA[i], isAvailable: !newA[i].isAvailable }
                                    setAvailability(newA)
                                  }}
                                  className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${a.isAvailable ? "bg-[#4F46E5]" : "bg-gray-200"}`}
                                >
                                  <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${a.isAvailable ? "translate-x-4" : ""}`} />
                                </div>
                                <span className={`text-sm font-medium ${a.isAvailable ? "text-[#111827]" : "text-gray-400"}`}>
                                  {DAYS_OF_WEEK[a.dayOfWeek]}
                                </span>
                              </label>
                            </div>
                            {a.isAvailable && (
                              <div className="flex items-center gap-2 text-sm">
                                <input
                                  type="time"
                                  value={a.startTime}
                                  onChange={e => {
                                    const newA = [...availability]
                                    newA[i] = { ...newA[i], startTime: e.target.value }
                                    setAvailability(newA)
                                  }}
                                  className="px-2 py-1 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                                />
                                <span className="text-gray-400">–</span>
                                <input
                                  type="time"
                                  value={a.endTime}
                                  onChange={e => {
                                    const newA = [...availability]
                                    newA[i] = { ...newA[i], endTime: e.target.value }
                                    setAvailability(newA)
                                  }}
                                  className="px-2 py-1 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                                />
                              </div>
                            )}
                            {!a.isAvailable && (
                              <span className="text-sm text-gray-400 italic">Unavailable</span>
                            )}
                          </div>
                        ))}
                      </div>
                      <button
                        onClick={handleSaveAvailability}
                        disabled={availSaving}
                        className="mt-4 px-6 py-2.5 bg-[#111827] text-white rounded-xl text-sm font-medium hover:bg-[#111827]/90 disabled:opacity-60 flex items-center gap-2"
                      >
                        {availSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        Save Availability
                      </button>
                    </CardContent>
                  </Card>

                  {/* Date Overrides */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Date Overrides</CardTitle>
                      <CardDescription>Block specific dates or set custom hours for particular days</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {/* Add override form */}
                      <div className="bg-gray-50 rounded-xl p-4 mb-4">
                        <div className="grid sm:grid-cols-2 gap-3 mb-3">
                          <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">Date</label>
                            <input
                              type="date"
                              value={newOverride.date}
                              onChange={e => setNewOverride(o => ({ ...o, date: e.target.value }))}
                              min={new Date().toISOString().split("T")[0]}
                              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">Type</label>
                            <select
                              value={newOverride.isAvailable ? "custom" : "blocked"}
                              onChange={e => setNewOverride(o => ({ ...o, isAvailable: e.target.value === "custom" }))}
                              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none bg-white"
                            >
                              <option value="blocked">Block day (no bookings)</option>
                              <option value="custom">Custom hours</option>
                            </select>
                          </div>
                          {newOverride.isAvailable && (
                            <>
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">Start Time</label>
                                <input
                                  type="time"
                                  value={newOverride.startTime}
                                  onChange={e => setNewOverride(o => ({ ...o, startTime: e.target.value }))}
                                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">End Time</label>
                                <input
                                  type="time"
                                  value={newOverride.endTime}
                                  onChange={e => setNewOverride(o => ({ ...o, endTime: e.target.value }))}
                                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                                />
                              </div>
                            </>
                          )}
                          <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-gray-600 mb-1">Reason (optional)</label>
                            <input
                              type="text"
                              value={newOverride.reason}
                              onChange={e => setNewOverride(o => ({ ...o, reason: e.target.value }))}
                              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                              placeholder="e.g. Holiday, vacation, conference..."
                            />
                          </div>
                        </div>
                        <button
                          onClick={handleAddOverride}
                          disabled={!newOverride.date}
                          className="px-4 py-2 bg-[#111827] text-white rounded-lg text-sm font-medium hover:bg-[#111827]/90 disabled:opacity-60 flex items-center gap-2"
                        >
                          <Plus className="w-4 h-4" /> Add Override
                        </button>
                      </div>

                      {/* Override list */}
                      {overrides.length === 0 ? (
                        <p className="text-sm text-gray-400 text-center py-4">No date overrides yet</p>
                      ) : (
                        <div className="space-y-2">
                          {overrides.map((o) => (
                            <div key={o.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                              <div>
                                <span className="font-medium text-sm text-[#111827]">
                                  {new Date(o.date).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}
                                </span>
                                <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${o.is_available ? "bg-blue-100 text-blue-700" : "bg-red-100 text-red-600"}`}>
                                  {o.is_available ? `Custom: ${o.start_time}–${o.end_time}` : "Blocked"}
                                </span>
                                {o.reason && <span className="ml-2 text-xs text-gray-400">({o.reason})</span>}
                              </div>
                              <button
                                onClick={() => handleRemoveOverride(o.id)}
                                className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ── SETTINGS ─────────────────────────────────────────────────────── */}
      {tab === "settings" && (
        <div className="space-y-6">
          {/* Google Calendar */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#4F46E5]" />
                Google Calendar Integration
              </CardTitle>
              <CardDescription>Connect your Google Calendar to automatically add/remove meeting events</CardDescription>
            </CardHeader>
            <CardContent>
              {!initialData.googleConfigured ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-amber-800">Service account credentials not configured</p>
                      <p className="text-sm text-amber-700 mt-1">Add these environment variables in Vercel to enable Google Calendar:</p>
                      <ul className="text-sm text-amber-700 mt-2 space-y-1 font-mono">
                        <li>• GOOGLE_SERVICE_ACCOUNT_EMAIL</li>
                        <li>• GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY</li>
                      </ul>
                      <p className="text-xs text-amber-600 mt-2">
                        Google Cloud Console → IAM → Service Accounts → your SA → Keys tab → Add Key → JSON.
                        Copy <code>client_email</code> and <code>private_key</code> from the downloaded file.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Service account status */}
                  <div className="flex items-center gap-3 p-4 bg-green-50 border border-green-200 rounded-xl">
                    <CheckCircle className="w-5 h-5 text-green-600 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-green-800">Service account configured</p>
                      <p className="text-xs text-green-700 font-mono truncate mt-0.5">{initialData.serviceAccountEmail}</p>
                    </div>
                  </div>

                  {/* Calendar sharing reminder */}
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-700 leading-relaxed">
                    <strong>One-time setup:</strong> Open Google Calendar → your calendar → Settings &amp; sharing →
                    Share with specific people → add the service account email above with <em>"Make changes to events"</em> permission.
                  </div>

                  {/* Calendar ID */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-sm font-medium text-gray-700">Calendar ID</label>
                      {settings.googleConnected && (
                        <button onClick={handleGoogleDisconnect} className="text-xs text-red-500 hover:text-red-600 font-medium">
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={settings.googleCalendarId || ""}
                      onChange={e => setSettings((s) => ({ ...s, googleCalendarId: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                      placeholder="you@example.com  or  abc123@group.calendar.google.com"
                    />
                    <p className="text-xs text-gray-400 mt-1.5">
                      Use your Gmail address for your primary calendar, or the specific calendar ID from Google Calendar → Settings.
                      {settings.googleConnected
                        ? " ✓ Sync active — bookings will auto-appear in this calendar."
                        : " Enter your calendar ID and click Save Settings to enable sync."}
                    </p>
                    {/* Test connection */}
                    <button
                      onClick={handleTestCalendar}
                      disabled={calTestLoading || !settings.googleCalendarId}
                      className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
                    >
                      {calTestLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      Test Calendar Connection
                    </button>
                    {calTestResult && (
                      <div className={`mt-2 p-3 rounded-lg text-xs font-medium ${calTestResult.ok ? "bg-green-50 text-green-700 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"}`}>
                        {calTestResult.msg}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* General Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Globe className="w-5 h-5 text-[#4F46E5]" />
                General Settings
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Host Timezone</label>
                  <input
                    type="text"
                    readOnly
                    value={settings.timezone || "UTC"}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-600 outline-none font-mono"
                  />
                  <p className="text-xs text-gray-400 mt-1">Set with the BOOKING_TIMEZONE environment variable (an IANA name such as Europe/Berlin).</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Your Name / Brand</label>
                  <input
                    type="text"
                    value={settings.brandName || ""}
                    onChange={e => setSettings((s) => ({ ...s, brandName: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                    placeholder="Acme Consulting"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Reply-From Email</label>
                  <input
                    type="email"
                    value={settings.emailFrom || ""}
                    onChange={e => setSettings((s) => ({ ...s, emailFrom: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                    placeholder="hello@example.com"
                  />
                  <p className="text-xs text-gray-400 mt-1">Must match your email provider's verified sending domain.</p>
                  <button
                    onClick={handleTestEmail}
                    disabled={emailTestLoading}
                    className="mt-2 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
                  >
                    {emailTestLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mail className="w-3 h-3" />}
                    Send Test Email
                  </button>
                  {emailTestResult && (
                    <div className={`mt-2 p-3 rounded-lg text-xs font-medium ${emailTestResult.ok ? "bg-green-50 text-green-700 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"}`}>
                      {emailTestResult.msg}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Host Notification Email</label>
                  <input
                    type="email"
                    value={settings.hostEmail || ""}
                    onChange={e => setSettings((s) => ({ ...s, hostEmail: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                    placeholder="you@example.com"
                  />
                  <p className="text-xs text-gray-400 mt-1">Where new-booking alerts go. Empty: the Reply-From address.</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Booking Page Title</label>
                  <input
                    type="text"
                    value={settings.bookingPageTitle || ""}
                    onChange={e => setSettings((s) => ({ ...s, bookingPageTitle: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none"
                    placeholder="Schedule a Meeting"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Confirmation Message</label>
                  <textarea
                    value={settings.confirmationMessage || ""}
                    onChange={e => setSettings((s) => ({ ...s, confirmationMessage: e.target.value }))}
                    rows={2}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none resize-none"
                    placeholder="Your meeting has been confirmed!"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Email Notifications */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Bell className="w-5 h-5 text-[#4F46E5]" />
                Email Notifications
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl cursor-pointer">
                  <div>
                    <div className="font-medium text-sm text-[#111827]">Send confirmation to guest</div>
                    <div className="text-xs text-gray-500">Guests receive a confirmation email with booking details</div>
                  </div>
                  <div
                    onClick={() => setSettings((s) => ({ ...s, sendGuestEmail: !s.sendGuestEmail }))}
                    className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${settings.sendGuestEmail !== false ? "bg-[#4F46E5]" : "bg-gray-300"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${settings.sendGuestEmail !== false ? "translate-x-5" : ""}`} />
                  </div>
                </label>
                <label className="flex items-center justify-between p-3 bg-gray-50 rounded-xl cursor-pointer">
                  <div>
                    <div className="font-medium text-sm text-[#111827]">Notify me of new bookings</div>
                    <div className="text-xs text-gray-500">Receive an email notification when someone books a meeting</div>
                  </div>
                  <div
                    onClick={() => setSettings((s) => ({ ...s, sendHostEmail: !s.sendHostEmail }))}
                    className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${settings.sendHostEmail !== false ? "bg-[#4F46E5]" : "bg-gray-300"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${settings.sendHostEmail !== false ? "translate-x-5" : ""}`} />
                  </div>
                </label>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Reminder Email (hours before)</label>
                  <select
                    value={settings.reminderHours || 24}
                    onChange={e => setSettings((s) => ({ ...s, reminderHours: parseInt(e.target.value) }))}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-[#4F46E5] outline-none bg-white"
                  >
                    <option value={0}>Disabled</option>
                    <option value={1}>1 hour before</option>
                    <option value={2}>2 hours before</option>
                    <option value={24}>24 hours before</option>
                    <option value={48}>48 hours before</option>
                  </select>
                </div>

                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-700">
                  <strong>Email setup:</strong> Configure SMTP settings via environment variables: <code className="font-mono">SMTP_HOST</code>, <code className="font-mono">SMTP_PORT</code>, <code className="font-mono">SMTP_USER</code>, <code className="font-mono">SMTP_PASS</code>.
                  Alternatively, use <code className="font-mono">GMAIL_USER</code> + <code className="font-mono">GMAIL_APP_PASSWORD</code>.
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Booking Link */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <LinkIcon className="w-5 h-5 text-[#4F46E5]" />
                Your Booking Link
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <Globe className="w-4 h-4 text-gray-400 shrink-0" />
                <code className="flex-1 text-sm text-[#111827] font-mono">{origin}/book</code>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/book`)
                    showToast("Link copied!")
                  }}
                  className="p-1.5 text-gray-500 hover:text-[#4F46E5] hover:bg-white rounded-lg transition-colors"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <a
                  href="/book"
                  target="_blank"
                  className="p-1.5 text-gray-500 hover:text-[#4F46E5] hover:bg-white rounded-lg transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
              <p className="text-xs text-gray-500 mt-2">Share this link wherever you currently use your Calendly link</p>
            </CardContent>
          </Card>

          {/* Save button */}
          <button
            onClick={handleSaveSettings}
            disabled={settingsSaving}
            className={`w-full py-3.5 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 ${
              settingsSuccess
                ? "bg-green-600 text-white"
                : "bg-[#111827] text-white hover:bg-[#111827]/90"
            } disabled:opacity-60`}
          >
            {settingsSaving ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</>
            ) : settingsSuccess ? (
              <><CheckCircle className="w-4 h-4" /> Settings Saved!</>
            ) : (
              <><Check className="w-4 h-4" /> Save Settings</>
            )}
          </button>
        </div>
      )}
    </div>
  )
}

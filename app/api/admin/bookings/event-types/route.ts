import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { SITE_TZ } from "@/lib/timezone"
import { requireAdmin } from "@/lib/admin-auth"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/admin/bookings/event-types
export async function GET() {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const eventTypes = await sql`
      SELECT et.*,
        (SELECT COUNT(*) FROM bookings b WHERE b.event_type_id = et.id AND b.status NOT IN ('cancelled')) AS total_bookings,
        (SELECT COUNT(*) FROM booking_availability ba WHERE ba.event_type_id = et.id) AS availability_days
      FROM booking_event_types et
      ORDER BY et.sort_order ASC, et.id ASC
    `
    return NextResponse.json({ eventTypes })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// POST /api/admin/bookings/event-types
export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const body = await request.json()
    const {
      slug, name, description, duration, bufferBefore, bufferAfter,
      maxPerDay, locationType, locationValue, meetingLink, color,
      active, requiresConfirmation, minNotice, maxAdvance, customQuestions,
      redirectUrl, sortOrder
    } = body

    if (!slug || !name) {
      return NextResponse.json({ error: "slug and name are required" }, { status: 400 })
    }

    // Check slug uniqueness
    const existing = await sql`SELECT id FROM booking_event_types WHERE slug = ${slug}`
    if (existing.length > 0) {
      return NextResponse.json({ error: "Slug already exists" }, { status: 409 })
    }

    const [et] = await sql`
      INSERT INTO booking_event_types (
        slug, name, description, duration, buffer_before, buffer_after,
        max_per_day, location_type, location_value, meeting_link, color,
        active, requires_confirmation, min_notice, max_advance, custom_questions,
        redirect_url, sort_order
      ) VALUES (
        ${slug}, ${name}, ${description || ""}, ${duration || 30}, ${bufferBefore || 0}, ${bufferAfter || 15},
        ${maxPerDay || 10}, ${locationType || "meeting_link"}, ${locationValue || ""}, ${meetingLink || ""}, ${color || "#6366F1"},
        ${active !== false}, ${requiresConfirmation || false}, ${minNotice || 60}, ${maxAdvance || 60},
        ${JSON.stringify(customQuestions || [])}, ${redirectUrl || ""}, ${sortOrder || 0}
      )
      RETURNING *
    `

    // Seed default availability (Mon-Fri 09:00-17:00 in BOOKING_TIMEZONE) so the new meeting
    // type shows availability immediately instead of appearing fully blocked.
    for (const day of [1, 2, 3, 4, 5]) {
      await sql`
        INSERT INTO booking_availability (event_type_id, day_of_week, start_time, end_time, timezone)
        VALUES (${et.id}, ${day}, '09:00', '17:00', ${SITE_TZ})
      `
    }

    return NextResponse.json({ success: true, eventType: et })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// PUT /api/admin/bookings/event-types
export async function PUT(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const body = await request.json()
    const { id, ...fields } = body

    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })

    await sql`
      UPDATE booking_event_types SET
        name = ${fields.name},
        description = ${fields.description || ""},
        duration = ${fields.duration || 30},
        buffer_before = ${fields.bufferBefore || 0},
        buffer_after = ${fields.bufferAfter || 15},
        max_per_day = ${fields.maxPerDay || 10},
        location_type = ${fields.locationType || "meeting_link"},
        location_value = ${fields.locationValue || ""},
        meeting_link = ${fields.meetingLink || ""},
        color = ${fields.color || "#6366F1"},
        active = ${fields.active !== false},
        requires_confirmation = ${fields.requiresConfirmation || false},
        min_notice = ${fields.minNotice || 60},
        max_advance = ${fields.maxAdvance || 60},
        custom_questions = ${JSON.stringify(fields.customQuestions || [])},
        redirect_url = ${fields.redirectUrl || ""},
        sort_order = ${fields.sortOrder || 0},
        updated_at = NOW()
      WHERE id = ${id}
    `

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// DELETE /api/admin/bookings/event-types?id=1
export async function DELETE(request: Request) {
  const auth = await requireAdmin()
  if (auth) return auth

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })

    // Check for existing bookings
    const bookings = await sql`
      SELECT COUNT(*) as count FROM bookings
      WHERE event_type_id = ${parseInt(id)} AND status NOT IN ('cancelled', 'completed')
    `
    if (parseInt(bookings[0].count) > 0) {
      return NextResponse.json({
        error: "Cannot delete event type with active bookings. Cancel or complete them first."
      }, { status: 409 })
    }

    await sql`DELETE FROM booking_event_types WHERE id = ${parseInt(id)}`
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

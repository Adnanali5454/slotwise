import { initializeBookingDatabase, seedDefaultEventType } from "@/lib/booking-db"

/**
 * Idempotent schema, created before the first query runs (see lib/db.ts).
 * Every statement must be safe to run on every boot.
 */
export async function initializeSchema(): Promise<void> {
  await initializeBookingDatabase()
  if (process.env.BOOKING_SEED_DEFAULT !== "false") await seedDefaultEventType()
}

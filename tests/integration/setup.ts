/**
 * Integration tests run against a real, throwaway Postgres database.
 * Set TEST_DATABASE_URL (never a production database); without it they are skipped.
 */
import { describe, it } from "vitest"

export const hasIntegrationDb = () => !!process.env.TEST_DATABASE_URL

if (hasIntegrationDb()) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL

export const describif = (on: boolean) => (on ? describe : describe.skip)
export const itif = (on: boolean) => (on ? it : it.skip)

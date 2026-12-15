import { redirect } from "next/navigation"

/** The public face of Slotwise is the booking page. */
export default function Home() {
  redirect("/book")
}

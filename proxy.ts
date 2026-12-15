import { NextResponse, type NextRequest } from "next/server"

/**
 * Cheap gate for /admin pages: no cookie, no page. The cookie signature itself is
 * verified server-side (lib/admin-auth.ts) by every admin page and API route.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !request.cookies.get("admin_session")) {
    const url = request.nextUrl.clone()
    url.pathname = "/admin/login"
    url.searchParams.set("next", pathname)
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = { matcher: ["/admin/:path*"] }

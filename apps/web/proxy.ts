import { NextResponse, type NextRequest } from "next/server";

/** Kept in sync with SESSION_COOKIE in lib/server/session.ts. */
const SESSION_COOKIE = "loker_session";

/**
 * Optimistic guard: no session cookie means straight to /login. The app layout
 * still validates the session against the database.
 */
export function proxy(request: NextRequest): NextResponse {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/app/:path*"],
};

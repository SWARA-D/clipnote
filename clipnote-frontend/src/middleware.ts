// src/middleware.ts
// ──────────────────────────────────────────────────────────────────────────────
// Next.js Edge Middleware — runs before every request.
//
// Responsibilities:
//   1. Protect all /dashboard, /videos, /library, /exports, /settings routes
//   2. Redirect unauthenticated users to /login
//   3. Redirect authenticated users away from /login and /register
//   4. Transparently refresh expired access tokens using the refresh token
//      stored in an httpOnly cookie, then rewrite the response with new tokens.
//
// Token storage strategy:
//   access_token  — localStorage (client reads it for API calls)
//   refresh_token — httpOnly cookie (middleware reads it for silent refresh)
//
// The access token is also mirrored as a non-httpOnly cookie named
// `clipnote_access` so the middleware can inspect it without JavaScript.
// On refresh, the middleware sets updated cookies and forwards the request.
// ──────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server'

const PUBLIC_PATHS = [
  '/',
  '/login',
  '/register',
  '/api',       // all API routes are public (backend handles auth)
  '/_next',
  '/favicon.ico',
  '/images',
  '/icons',
]

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/videos',
  '/library',
  '/exports',
  '/settings',
  '/clips',
]

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p + '?'))
}

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(p => pathname.startsWith(p))
}

async function refreshTokens(refreshToken: string): Promise<{
  access_token: string
  refresh_token: string
} | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000/api/v1'
  try {
    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
    if (!res.ok) return null
    const json = await res.json()
    return json.data ?? null
  } catch {
    return null
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const accessToken  = request.cookies.get('clipnote_access')?.value
  const refreshToken = request.cookies.get('clipnote_refresh')?.value

  const isAuthed = Boolean(accessToken)

  // ── Redirect authenticated users away from auth pages ─────────────────────
  if (isAuthed && (pathname === '/login' || pathname === '/register')) {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  // ── Allow public routes ───────────────────────────────────────────────────
  if (!isProtected(pathname)) {
    return NextResponse.next()
  }

  // ── Protected route: no access token ─────────────────────────────────────
  if (!accessToken) {
    // Try silent refresh if we have a refresh token
    if (refreshToken) {
      const newTokens = await refreshTokens(refreshToken)
      if (newTokens) {
        const response = NextResponse.next()
        setTokenCookies(response, newTokens.access_token, newTokens.refresh_token)
        return response
      }
    }
    // No valid tokens — redirect to login
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('next', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // ── Access token present — allow through ──────────────────────────────────
  return NextResponse.next()
}

function setTokenCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
): void {
  const isProduction = process.env.NODE_ENV === 'production'
  const FIFTEEN_MIN  = 15 * 60
  const SEVEN_DAYS   = 7 * 24 * 60 * 60

  // Access token: readable by JS for Axios headers, short-lived
  response.cookies.set('clipnote_access', accessToken, {
    httpOnly: false,       // JS needs to read this for Axios
    secure:   isProduction,
    sameSite: 'lax',
    maxAge:   FIFTEEN_MIN,
    path:     '/',
  })

  // Refresh token: httpOnly, only read by this middleware
  response.cookies.set('clipnote_refresh', refreshToken, {
    httpOnly: true,
    secure:   isProduction,
    sameSite: 'lax',
    maxAge:   SEVEN_DAYS,
    path:     '/',
  })
}

export const config = {
  // Run on all routes except static files and Next.js internals
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
}

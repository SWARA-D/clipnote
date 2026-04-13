// src/hooks/use-auth.ts
// ──────────────────────────────────────────────────────────────────────────────
// Authentication hook — wraps login/register/logout with token management.
//
// Token flow:
//   1. Login/register → store access_token in localStorage + cookie (for middleware)
//                        store refresh_token in httpOnly cookie (via Set-Cookie)
//   2. Axios interceptor reads localStorage for Bearer header
//   3. On 401 response → call /auth/refresh with refresh_token cookie
//      → if OK: store new access_token, retry original request
//      → if fail: logout + redirect /login
//   4. Middleware also handles server-side refresh (see middleware.ts)
// ──────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { apiClient, authApi, ApiError } from '@/lib/api'
import type { User } from '@/types'

const ACCESS_TOKEN_KEY  = 'access_token'
const COOKIE_ACCESS     = 'clipnote_access'
const API_BASE          = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000/api/v1'

// ── Cookie helpers (client-side only) ────────────────────────────────────────
function setCookie(name: string, value: string, maxAgeSeconds: number) {
  const secure   = location.protocol === 'https:' ? '; Secure' : ''
  const sameSite = '; SameSite=Lax'
  document.cookie = `${name}=${value}; Max-Age=${maxAgeSeconds}; Path=/${secure}${sameSite}`
}

function deleteCookie(name: string) {
  document.cookie = `${name}=; Max-Age=0; Path=/`
}

// ── Token storage ─────────────────────────────────────────────────────────────
export function storeTokens(accessToken: string) {
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken)
  // Mirror in cookie so Next.js middleware can inspect it
  setCookie(COOKIE_ACCESS, accessToken, 15 * 60)  // 15 min
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  deleteCookie(COOKIE_ACCESS)
  // refresh cookie is httpOnly — middleware / server must clear it
}

// ── Refresh token rotation ────────────────────────────────────────────────────
let _refreshPromise: Promise<string | null> | null = null

async function doRefresh(): Promise<string | null> {
  // De-duplicate concurrent refresh calls
  if (_refreshPromise) return _refreshPromise

  _refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include', // sends httpOnly cookie
        headers: { 'Content-Type': 'application/json' },
      })
      if (!res.ok) return null
      const json = await res.json()
      const accessToken: string | undefined = json?.data?.access_token
      if (accessToken) {
        storeTokens(accessToken)
        return accessToken
      }
      return null
    } catch {
      return null
    } finally {
      _refreshPromise = null
    }
  })()

  return _refreshPromise
}

// ── Axios interceptor (installed once at module load) ─────────────────────────
let _interceptorInstalled = false

function installRefreshInterceptor(onLogout: () => void) {
  if (_interceptorInstalled) return
  _interceptorInstalled = true

  apiClient.interceptors.response.use(
    (res) => res,
    async (error) => {
      const original = error.config
      if (error.response?.status === 401 && !original._retry) {
        original._retry = true
        const newToken = await doRefresh()
        if (newToken) {
          original.headers.Authorization = `Bearer ${newToken}`
          return apiClient(original)
        }
        // Refresh failed — log out
        onLogout()
      }
      return Promise.reject(error)
    }
  )
}

// ── Hook ──────────────────────────────────────────────────────────────────────
interface AuthState {
  user:        User | null
  isLoading:   boolean
  isLoggedIn:  boolean
}

export function useAuth() {
  const router = useRouter()
  const [state, setState] = useState<AuthState>({
    user:       null,
    isLoading:  true,
    isLoggedIn: false,
  })

  const logout = useCallback(() => {
    clearTokens()
    setState({ user: null, isLoading: false, isLoggedIn: false })
    router.push('/login')
  }, [router])

  // Install Axios 401 interceptor once
  useEffect(() => {
    installRefreshInterceptor(logout)
  }, [logout])

  // On mount: validate existing token
  useEffect(() => {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY)
    if (!token) {
      setState({ user: null, isLoading: false, isLoggedIn: false })
      return
    }

    authApi.me()
      .then((user) => setState({ user, isLoading: false, isLoggedIn: true }))
      .catch(async () => {
        // Token invalid — try refresh
        const newToken = await doRefresh()
        if (newToken) {
          authApi.me()
            .then((user) => setState({ user, isLoading: false, isLoggedIn: true }))
            .catch(() => {
              clearTokens()
              setState({ user: null, isLoading: false, isLoggedIn: false })
            })
        } else {
          clearTokens()
          setState({ user: null, isLoading: false, isLoggedIn: false })
        }
      })
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const data = await authApi.login(email, password)
    storeTokens(data.access_token)
    // refresh_token is set as httpOnly cookie by the server
    const user = await authApi.me()
    setState({ user, isLoading: false, isLoggedIn: true })
    return user
  }, [])

  const register = useCallback(async (email: string, password: string, name?: string) => {
    const data = await authApi.register(email, password, name)
    storeTokens(data.access_token)
    const user = await authApi.me()
    setState({ user, isLoading: false, isLoggedIn: true })
    return user
  }, [])

  return {
    user:       state.user,
    isLoading:  state.isLoading,
    isLoggedIn: state.isLoggedIn,
    login,
    register,
    logout,
  }
}

export const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || '/api/skilltest'

export interface StProfile {
  id: string
  email: string
  role: 'admin' | 'reviewer' | 'candidate'
  first_name: string
  last_name: string
  phone?: string | null
  skills: string[]
  onboarded: boolean
  active: boolean
  email_verified: boolean
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null
  const direct = window.localStorage.getItem('st_access_token')
  if (direct?.startsWith('st_') && direct.indexOf('.', 3) > 0) return direct
  if (direct) window.localStorage.removeItem('st_access_token')

  // Check cookie
  const match = document.cookie.match(/(?:^|;\s*)st_access_token=([^;]+)/)
  if (match) {
    const cookieToken = decodeURIComponent(match[1])
    if (cookieToken.startsWith('st_') && cookieToken.indexOf('.', 3) > 0) return cookieToken
    document.cookie = 'st_access_token=; path=/; max-age=0; SameSite=Lax'
  }
  return null
}

export function setAuthToken(token: string, profile: StProfile) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem('st_access_token', token)
  window.localStorage.setItem('st_profile', JSON.stringify(profile))
  document.cookie = `st_access_token=${encodeURIComponent(token)}; path=/; max-age=43200; SameSite=Lax`
}

export function clearAuthToken() {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem('st_access_token')
  window.localStorage.removeItem('st_profile')
  document.cookie = 'st_access_token=; path=/; max-age=0; SameSite=Lax'
}

export function getStoredProfile(): StProfile | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem('st_profile')
  if (raw) {
    try {
      return JSON.parse(raw) as StProfile
    } catch {}
  }
  return null
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const token = getAuthToken()
  const headers = new Headers(options.headers || {})
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey)
  }

  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  })

  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const text = await res.text()
      if (text) {
        try {
          const errBody = JSON.parse(text)
          if (typeof errBody?.detail === 'string') detail = errBody.detail
          else if (typeof errBody?.error === 'string') detail = errBody.error
          else if (typeof errBody?.message === 'string') detail = errBody.message
        } catch {
          detail = `Request failed (${res.status}): ${text.slice(0, 140)}`
        }
      }
    } catch {
      // ignore parse error
    }
    throw new Error(detail)
  }

  return res.json() as Promise<T>
}

export function roleHomePath(profile: StProfile): string {
  if (profile.role === 'admin') return '/admin'
  if (profile.role === 'reviewer') return '/reviewer'
  if (!profile.onboarded) return '/onboarding'
  return '/candidate'
}

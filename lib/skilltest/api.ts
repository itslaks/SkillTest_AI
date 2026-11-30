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
  if (direct) return direct

  // Check cookie
  const match = document.cookie.match(/(?:^|;\s*)st_access_token=([^;]+)/)
  if (match) return decodeURIComponent(match[1])

  // Check Supabase auth session token in localStorage
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const item = window.localStorage.getItem(key)
        if (item) {
          const parsed = JSON.parse(item)
          if (parsed?.access_token) return parsed.access_token
        }
      }
    }
  } catch {}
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
  // Fallback to Supabase user from localStorage if logged in via TMS
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const item = window.localStorage.getItem(key)
        if (item) {
          const parsed = JSON.parse(item)
          if (parsed?.user) {
            const u = parsed.user
            return {
              id: u.id,
              email: u.email || '',
              role: (u.user_metadata?.role as any) || 'candidate',
              first_name: u.user_metadata?.first_name || u.email?.split('@')[0] || 'Candidate',
              last_name: u.user_metadata?.last_name || '',
              skills: [],
              onboarded: true,
              active: true,
              email_verified: true,
            }
          }
        }
      }
    }
  } catch {}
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
      const errBody = await res.json()
      if (typeof errBody?.detail === 'string') detail = errBody.detail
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

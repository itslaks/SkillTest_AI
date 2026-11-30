/**
 * lib/skilltest/access.ts
 * Which assessment sessions a reviewer may open. Admins see everything; a reviewer sees only
 * sessions assigned to them (directly, or through a candidate-level assignment).
 */
import { svc } from './db'
import type { StProfile } from './db'

export interface SessionScope {
  /** true when the caller may see every session (admin) */
  all: boolean
  sessionIds: string[]
  candidateIds: string[]
}

export async function reviewerScope(profile: StProfile): Promise<SessionScope> {
  if (profile.role === 'admin') return { all: true, sessionIds: [], candidateIds: [] }
  if (profile.role !== 'reviewer') return { all: false, sessionIds: [], candidateIds: [] }

  const { data, error } = await svc()
    .from('st_reviewer_assignments')
    .select('candidate_id,session_id')
    .eq('reviewer_id', profile.id)
  if (error || !data) return { all: false, sessionIds: [], candidateIds: [] }

  const rows = data as Array<{ candidate_id: string; session_id: string | null }>
  const ids = new Set<string>()
  const candidateIds = new Set<string>()
  const candidateWide: string[] = []
  for (const r of rows) {
    candidateIds.add(r.candidate_id)
    if (r.session_id) ids.add(r.session_id)
    else candidateWide.push(r.candidate_id)
  }

  if (candidateWide.length) {
    const { data: sess } = await svc()
      .from('st_sessions')
      .select('id')
      .in('candidate_id', candidateWide)
      .eq('status', 'completed')
    for (const s of (sess ?? []) as Array<{ id: string }>) ids.add(s.id)
  }

  return { all: false, sessionIds: Array.from(ids), candidateIds: Array.from(candidateIds) }
}

export async function canAccessSession(profile: StProfile, sessionId: string): Promise<boolean> {
  if (profile.role === 'admin') return true
  if (profile.role !== 'reviewer') return false
  const scope = await reviewerScope(profile)
  return scope.sessionIds.includes(sessionId)
}

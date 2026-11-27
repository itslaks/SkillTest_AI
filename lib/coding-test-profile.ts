export type StProfileRole = 'admin' | 'reviewer' | 'candidate'

export type StProfilePlan =
  | { action: 'reuse' }
  | { action: 'insert' }
  | { action: 'repoint'; oldId: string }

export function mapTmsRoleToStRole(role: string | null | undefined): StProfileRole {
  if (role === 'admin') return 'admin'
  if (role === 'trainer' || role === 'manager' || role === 'training_coordinator') return 'reviewer'
  return 'candidate'
}

export function planStProfileReconcile(
  existingById: { id: string } | null | undefined,
  existingByEmail: { id: string } | null | undefined,
  desiredId: string,
): StProfilePlan {
  if (existingById || existingByEmail?.id === desiredId) return { action: 'reuse' }
  if (existingByEmail && existingByEmail.id !== desiredId) {
    return { action: 'repoint', oldId: existingByEmail.id }
  }
  return { action: 'insert' }
}

export function splitFullName(
  fullName: string | null | undefined,
  email: string,
): { firstName: string; lastName: string } {
  const trimmed = (fullName || '').trim()
  if (!trimmed) {
    const local = email.split('@')[0]?.trim()
    return { firstName: local || 'User', lastName: '' }
  }
  const parts = trimmed.split(/\s+/)
  return {
    firstName: parts[0] || 'User',
    lastName: parts.slice(1).join(' '),
  }
}

export function placeholderEmail(oldId: string): string {
  return `migrated+${oldId}@st.local`
}

export function exactIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

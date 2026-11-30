import { redirect } from 'next/navigation'

export default function LegacyPendingApprovalPage() {
  redirect('/login')
}
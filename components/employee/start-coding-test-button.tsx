'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useToast } from '@/hooks/use-toast'
import { startEmployeeCodingSession } from '@/lib/actions/coding-tests'
import { Play, RotateCw, ExternalLink, Award } from 'lucide-react'

interface StartCodingTestButtonProps {
  challengeId: string
  userId: string
  email: string
  sessionId?: string | null
  sessionStatus?: string | null
  score?: number | null
  passed?: boolean | null
}

export function StartCodingTestButton({
  challengeId,
  userId,
  email,
  sessionId,
  sessionStatus,
  score,
  passed,
}: StartCodingTestButtonProps) {
  const router = useRouter()
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()

  if (sessionStatus === 'completed' && sessionId) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="rounded-xl border-emerald-500/30 text-emerald-800 bg-emerald-50/50 hover:bg-emerald-100 font-medium"
        onClick={() => router.push(`/candidate/reports/${sessionId}`)}
      >
        <Award className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
        Scorecard: {score ?? 0}/100 {passed ? '✓ Passed' : ''}
      </Button>
    )
  }

  function handleStart() {
    startTransition(async () => {
      const res = await startEmployeeCodingSession(challengeId, userId, email)
      if (res.error || !res.sessionId) {
        toast({
          title: 'Unable to start test',
          description: res.error || 'Failed to initialize coding workspace.',
          variant: 'destructive',
        })
      } else {
        // Bridge session token into localStorage if needed
        try {
          if (typeof window !== 'undefined') {
            const token = `st_${btoa(JSON.stringify({ id: userId, email, exp: Date.now() + 43200000 }))}`
            window.localStorage.setItem('st_access_token', token)
            window.localStorage.setItem(
              'st_profile',
              JSON.stringify({
                id: userId,
                email,
                role: 'candidate',
                first_name: email.split('@')[0],
                last_name: 'Learner',
                skills: [],
                onboarded: true,
                active: true,
                email_verified: true,
              })
            )
            document.cookie = `st_access_token=${encodeURIComponent(token)}; path=/; max-age=43200; SameSite=Lax`
          }
        } catch {}

        router.push(`/test/${res.sessionId}`)
      }
    })
  }

  return (
    <Button
      size="sm"
      disabled={isPending}
      onClick={handleStart}
      className={`rounded-xl font-medium shadow-sm ${
        sessionStatus === 'active'
          ? 'bg-blue-600 hover:bg-blue-700 text-white'
          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
      }`}
    >
      {isPending ? (
        <>
          <Spinner className="mr-1.5 h-3.5 w-3.5" />
          Loading IDE...
        </>
      ) : sessionStatus === 'active' ? (
        <>
          <RotateCw className="mr-1.5 h-3.5 w-3.5" />
          Resume Coding Test
        </>
      ) : (
        <>
          <Play className="mr-1.5 h-3.5 w-3.5" />
          Start Coding Test
        </>
      )}
    </Button>
  )
}

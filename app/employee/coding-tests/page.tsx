import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getEmployeeCodingTests } from '@/lib/actions/coding-tests'
import { StartCodingTestButton } from '@/components/employee/start-coding-test-button'
import {
  Code2,
  Clock,
  Coins,
  ShieldCheck,
  Bug,
  Sparkles,
  Trophy,
  CheckCircle2,
  Calendar,
  AlertCircle,
} from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function EmployeeCodingTestsPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/auth/login')
  }

  const { data: challenges } = await getEmployeeCodingTests(user.id, user.email || '')

  const difficultyColors: Record<string, string> = {
    easy: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    medium: 'bg-blue-100 text-blue-800 border-blue-200',
    hard: 'bg-rose-100 text-rose-800 border-rose-200',
  }

  const assignedChallenges = (challenges || []).filter((c: any) => c.is_assigned)
  const practiceChallenges = (challenges || []).filter((c: any) => !c.is_assigned)

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Header Banner */}
      <section className="overflow-hidden rounded-[1.5rem] border border-zinc-200 bg-black p-6 md:p-8 text-white dashboard-grid-bg shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              AI Prompt-Engineering &amp; Code Assessment
            </div>
            <h1 className="text-3xl font-bold tracking-tight">AI Coding Tests &amp; Challenges</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-zinc-300 md:text-base">
              You are evaluated not just on passing tests, but on <strong>how effectively you prompt the AI assistant</strong>.
              Tokens are limited based on problem difficulty. Once public tests pass, an automated bug will be injected for you to diagnose.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-[130px]">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">Token Limits</p>
              <p className="mt-1 font-semibold text-emerald-300">Strictly Budgeted</p>
              <p className="text-[10px] text-zinc-400">Easy 4k &bull; Med 12k &bull; Hard 16k</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-[130px]">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">Evaluation</p>
              <p className="mt-1 font-semibold text-cyan-300">40 / 10 / 30 / 20</p>
              <p className="text-[10px] text-zinc-400">Prompt / Impr / Tests / Debug</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-[130px]">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">Proctoring</p>
              <p className="mt-1 font-semibold text-violet-300">Active &amp; Non-Harsh</p>
              <p className="text-[10px] text-zinc-400">Gentle Integrity Signals</p>
            </div>
          </div>
        </div>
      </section>

      {/* Assigned Tests Section */}
      {assignedChallenges.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
              {assignedChallenges.length}
            </span>
            <h2 className="text-xl font-bold tracking-tight">Assigned by Reviewer</h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {assignedChallenges.map((ch: any) => (
              <ChallengeCard key={ch.id} ch={ch} userId={user.id} email={user.email || ''} difficultyColors={difficultyColors} isAssigned />
            ))}
          </div>
        </section>
      )}

      {/* Available & Practice Challenges */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            {assignedChallenges.length > 0 ? 'Practice & Skill Development' : 'Available Coding Challenges'}
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Test your algorithmic skills with isolated sandboxes, live Monaco editor, and explainable AI scorecards.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-2">
          {practiceChallenges.map((ch: any) => (
            <ChallengeCard key={ch.id} ch={ch} userId={user.id} email={user.email || ''} difficultyColors={difficultyColors} />
          ))}
        </div>
      </section>
    </div>
  )
}

function ChallengeCard({
  ch,
  userId,
  email,
  difficultyColors,
  isAssigned = false,
}: {
  ch: any
  userId: string
  email: string
  difficultyColors: Record<string, string>
  isAssigned?: boolean
}) {
  const publicCount = Array.isArray(ch.public_tests) ? ch.public_tests.length : 0
  const hiddenCount = Array.isArray(ch.hidden_tests) ? ch.hidden_tests.length : 0
  const languages = Array.isArray(ch.languages) ? ch.languages : ['python']
  const tokenBudget = ch.token_budget || (ch.difficulty === 'easy' ? 8000 : ch.difficulty === 'hard' ? 16000 : 12000)

  return (
    <div className={`rounded-2xl border bg-white shadow-sm overflow-hidden flex flex-col hover:shadow-md transition-shadow ${
      isAssigned ? 'border-emerald-300 ring-1 ring-emerald-200' : 'border-zinc-200'
    }`}>
      <div className="p-5 flex-1 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border uppercase tracking-wide ${
                difficultyColors[ch.difficulty] || 'bg-zinc-100 text-zinc-800'
              }`}>
                {ch.difficulty}
              </span>
              {isAssigned && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-600 text-white uppercase tracking-wider">
                  Assigned
                </span>
              )}
              <span className="text-xs text-muted-foreground font-mono">/{ch.slug}</span>
            </div>
            <h3 className="text-lg font-semibold tracking-tight text-zinc-900">{ch.title}</h3>
          </div>
        </div>

        <p className="text-xs text-zinc-600 line-clamp-2 leading-relaxed">{ch.statement}</p>

        {/* Feature Signals */}
        <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-zinc-500 border-t border-zinc-100">
          <div className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <span>{ch.time_limit_minutes}m</span>
          </div>
          <div className="flex items-center gap-1 font-mono">
            <Coins className="h-3.5 w-3.5 text-amber-500" />
            <span className="font-semibold text-zinc-700">{tokenBudget.toLocaleString()} tokens</span>
            <span className="text-[10px] text-zinc-400">({ch.difficulty})</span>
          </div>
          <div className="flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>{publicCount} public &bull; {hiddenCount} hidden</span>
          </div>
          <div className="flex items-center gap-1 text-amber-700">
            <Bug className="h-3.5 w-3.5" />
            <span>Bug Mutation</span>
          </div>
        </div>

        {ch.due_at && (
          <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
            <Calendar className="h-3.5 w-3.5" />
            <span>Due: {new Date(ch.due_at).toLocaleDateString()}</span>
          </div>
        )}

        {/* Scorecard Preview if Completed */}
        {ch.scorecard && (
          <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-xl p-3 text-xs space-y-1">
            <div className="flex items-center justify-between font-semibold text-emerald-950">
              <span>Latest Result:</span>
              <span className="text-sm font-bold">{ch.scorecard.total_score}/100</span>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[11px] text-emerald-800">
              <div>Prompt Quality: {ch.scorecard.prompt_quality_score}/40</div>
              <div>Prompt Impr: {ch.scorecard.prompt_improvement_score}/10</div>
              <div>Test Cases: {ch.scorecard.test_cases_score}/30</div>
              <div>Debugging: {ch.scorecard.debug_score}/20</div>
            </div>
          </div>
        )}
      </div>

      <div className="bg-zinc-50 px-5 py-3 border-t border-zinc-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {languages.map((l: string) => (
            <span key={l} className="px-2 py-0.5 rounded-md bg-white border border-zinc-200 text-[11px] font-mono text-zinc-700">
              {l}
            </span>
          ))}
        </div>

        <StartCodingTestButton
          challengeId={ch.id}
          userId={userId}
          email={email}
          sessionId={ch.session_id}
          sessionStatus={ch.session_status}
          score={ch.scorecard?.total_score}
          passed={ch.scorecard?.passed}
        />
      </div>
    </div>
  )
}

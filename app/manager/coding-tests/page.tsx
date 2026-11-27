import { getCodingChallenges } from '@/lib/actions/coding-tests'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import {
  Code2,
  Plus,
  Play,
  Clock,
  Coins,
  ShieldCheck,
  CheckCircle2,
  FileCode,
  Bug,
  Users,
  Terminal,
  ExternalLink,
} from 'lucide-react'
import { AssignCodingTestDialog } from '@/components/manager/assign-coding-test-dialog'
import { DeleteCodingTestButton } from '@/components/manager/delete-coding-test-button'

export const dynamic = 'force-dynamic'

export default async function CodingTestsPage() {
  const { data: challenges } = await getCodingChallenges()

  const difficultyColors: Record<string, string> = {
    easy: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    medium: 'bg-blue-100 text-blue-800 border-blue-200',
    hard: 'bg-rose-100 text-rose-800 border-rose-200',
  }

  const totalPublicTests = (challenges || []).reduce(
    (sum: number, c: any) => sum + (Array.isArray(c.public_tests) ? c.public_tests.length : 0),
    0
  )
  const totalHiddenTests = (challenges || []).reduce(
    (sum: number, c: any) => sum + (Array.isArray(c.hidden_tests) ? c.hidden_tests.length : 0),
    0
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-200 uppercase tracking-wide">
              AI Code Evaluation
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight mt-1">Coding Tests &amp; AI Challenges</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Assess developer prompt quality, token discipline, and bug diagnosis in live isolated sandboxes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="rounded-xl h-9" asChild>
            <Link href="/reviewer">
              <ExternalLink className="mr-2 h-4 w-4" />
              Reviewer Portal
            </Link>
          </Button>
          <Button
            size="sm"
            className="rounded-xl h-9 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-medium border-0 shadow-sm"
            asChild
          >
            <Link href="/manager/coding-tests/new">
              <Plus className="mr-2 h-4 w-4" />
              Create Coding Test
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Active Challenges</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold">{challenges?.length ?? 0}</span>
            <Code2 className="h-5 w-5 text-emerald-500" />
          </div>
        </div>
        <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Test Suites</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold">{totalPublicTests + totalHiddenTests}</span>
            <span className="text-xs text-muted-foreground">
              {totalPublicTests} pub / {totalHiddenTests} hid
            </span>
          </div>
        </div>
        <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Bug Mutations</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold">100% Active</span>
            <Bug className="h-5 w-5 text-amber-500" />
          </div>
        </div>
        <div className="rounded-2xl border border-border/70 bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Evaluation Rubric</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold">40/10/30/20</span>
            <ShieldCheck className="h-5 w-5 text-blue-500" />
          </div>
        </div>
      </div>

      {/* Challenges Grid */}
      {challenges && challenges.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-2">
          {challenges.map((ch: any) => {
            const publicCount = Array.isArray(ch.public_tests) ? ch.public_tests.length : 0
            const hiddenCount = Array.isArray(ch.hidden_tests) ? ch.hidden_tests.length : 0
            const bugMut = Array.isArray(ch.bug_mutations) && ch.bug_mutations.length > 0 ? ch.bug_mutations[0] : null
            const languages = Array.isArray(ch.languages) ? ch.languages : ['python']

            return (
              <div
                key={ch.id}
                className="rounded-2xl bg-white border border-border/70 shadow-sm overflow-hidden flex flex-col hover:shadow-md transition-all group"
              >
                <div className="p-5 flex-1 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border uppercase tracking-wide ${
                            difficultyColors[ch.difficulty] || 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {ch.difficulty}
                        </span>
                        <span className="text-xs text-muted-foreground font-mono">/{ch.slug}</span>
                      </div>
                      <h3 className="text-lg font-semibold tracking-tight group-hover:text-emerald-700 transition-colors">
                        {ch.title}
                      </h3>
                    </div>
                    <DeleteCodingTestButton challengeId={ch.id} title={ch.title} />
                  </div>

                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {ch.statement}
                  </p>

                  {/* Attributes */}
                  <div className="flex flex-wrap items-center gap-3 pt-2 text-xs text-muted-foreground border-t border-border/50">
                    <div className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>{ch.time_limit_minutes}m limit</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Coins className="h-3.5 w-3.5 text-amber-500" />
                      <span>{(ch.token_budget || 12000).toLocaleString()} token budget</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>
                        {publicCount} public &bull; {hiddenCount} hidden
                      </span>
                    </div>
                  </div>

                  {/* Languages & Bug Mutation Info */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      {languages.map((lang: string) => (
                        <span
                          key={lang}
                          className="px-2 py-0.5 rounded-md bg-muted text-[11px] font-mono font-medium text-foreground"
                        >
                          {lang}
                        </span>
                      ))}
                    </div>
                    {bugMut && (
                      <span
                        className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/60 px-2 py-0.5 rounded-md flex items-center gap-1 font-mono truncate max-w-[200px]"
                        title={bugMut.description || `${bugMut.find} -> ${bugMut.replace}`}
                      >
                        <Bug className="h-3 w-3 shrink-0" />
                        {bugMut.find} &rarr; {bugMut.replace}
                      </span>
                    )}
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="bg-slate-50/80 px-5 py-3 border-t border-border/60 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Users className="h-3.5 w-3.5" />
                    <span>{ch.assignment_count ?? 0} assigned</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <AssignCodingTestDialog challenge={{ id: ch.id, title: ch.title, slug: ch.slug }} />
                    <Button
                      size="sm"
                      className="rounded-xl h-8 bg-slate-900 text-white hover:bg-slate-800"
                      asChild
                    >
                      <Link href="/candidate">
                        <Play className="mr-1.5 h-3.5 w-3.5" />
                        Launch Test
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center space-y-4 bg-muted/20">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
            <Code2 className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">No coding tests created yet</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Create coding challenges with public and hidden test cases, token limits, and automatic bug injection.
            </p>
          </div>
          <Button asChild className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white">
            <Link href="/manager/coding-tests/new">
              <Plus className="mr-2 h-4 w-4" />
              Create Coding Test
            </Link>
          </Button>
        </div>
      )}
    </div>
  )
}

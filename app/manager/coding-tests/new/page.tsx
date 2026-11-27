'use client'

import React, { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { useToast } from '@/hooks/use-toast'
import { createCodingTest } from '@/lib/actions/coding-tests'
import {
  Code2,
  ArrowLeft,
  Sparkles,
  Plus,
  Trash2,
  CheckCircle2,
  Bug,
  ShieldCheck,
  Coins,
  Clock,
  Terminal,
  FileCode,
} from 'lucide-react'

interface TestCaseItem {
  id: string
  input: string
  expected: string
}

const TEMPLATES = [
  {
    name: 'Two Sum (Array)',
    title: 'Two Sum',
    slug: 'two-sum-custom',
    difficulty: 'easy' as const,
    time_limit: 30,
    token_budget: 8000,
    statement:
      'Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.\nAssume each input has exactly one solution, and you cannot use the same element twice. Return the indices in ascending order.',
    constraints: '2 <= len(nums) <= 10^4\n-10^9 <= nums[i] <= 10^9\nTarget O(n) time complexity using a hash map',
    pyStarter: 'def solve(nums: list[int], target: int) -> list[int]:\n    # Write your solution here\n    pass\n',
    jsStarter: 'function solve(nums, target) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n',
    publicTests: [
      { id: 'pub-1', input: '{"nums": [2, 7, 11, 15], "target": 9}', expected: '[0, 1]' },
      { id: 'pub-2', input: '{"nums": [3, 2, 4], "target": 6}', expected: '[1, 2]' },
      { id: 'pub-3', input: '{"nums": [3, 3], "target": 6}', expected: '[0, 1]' },
    ],
    hiddenTests: [
      { id: 'hid-1', input: '{"nums": [1, 5, 1, 5], "target": 10}', expected: '[1, 3]' },
      { id: 'hid-2', input: '{"nums": [-10, 7, 19, 15], "target": 9}', expected: '[0, 2]' },
    ],
    bugFind: 'return [seen[need], i]',
    bugReplace: 'return [i, seen[need]]',
    bugDesc: 'Swapped index order in return statement',
  },
  {
    name: 'Binary Search (Algorithms)',
    title: 'Binary Search',
    slug: 'binary-search-custom',
    difficulty: 'easy' as const,
    time_limit: 25,
    token_budget: 7000,
    statement:
      'Given an array of integers nums which is sorted in ascending order, and an integer target, write a function to search target in nums. If target exists, return its index. Otherwise, return -1.\nYou must write an algorithm with O(log n) runtime complexity.',
    constraints: '1 <= nums.length <= 10^4\n-10^4 < nums[i], target < 10^4\nAll integers in nums are unique and sorted in ascending order.',
    pyStarter: 'def solve(nums: list[int], target: int) -> int:\n    # Write binary search\n    pass\n',
    jsStarter: 'function solve(nums, target) {\n  // Write binary search\n}\nmodule.exports = { solve };\n',
    publicTests: [
      { id: 'pub-1', input: '{"nums": [-1, 0, 3, 5, 9, 12], "target": 9}', expected: '4' },
      { id: 'pub-2', input: '{"nums": [-1, 0, 3, 5, 9, 12], "target": 2}', expected: '-1' },
    ],
    hiddenTests: [
      { id: 'hid-1', input: '{"nums": [5], "target": 5}', expected: '0' },
      { id: 'hid-2', input: '{"nums": [2, 5], "target": 0}', expected: '-1' },
    ],
    bugFind: 'left <= right',
    bugReplace: 'left < right',
    bugDesc: 'Off-by-one boundary <= mutated to <',
  },
  {
    name: 'Reverse Linked List',
    title: 'Reverse Linked List',
    slug: 'reverse-linked-list',
    difficulty: 'medium' as const,
    time_limit: 30,
    token_budget: 10000,
    statement:
      'Given the head of a singly linked list represented as an array of values `values`, return the reversed list as an array.\nTry reversing the list iteratively in O(n) time and O(1) space.',
    constraints: '0 <= len(values) <= 5000\n-5000 <= values[i] <= 5000',
    pyStarter: 'def solve(values: list[int]) -> list[int]:\n    # Reverse values\n    pass\n',
    jsStarter: 'function solve(values) {\n  // Reverse values\n}\nmodule.exports = { solve };\n',
    publicTests: [
      { id: 'pub-1', input: '{"values": [1, 2, 3, 4, 5]}', expected: '[5, 4, 3, 2, 1]' },
      { id: 'pub-2', input: '{"values": [1, 2]}', expected: '[2, 1]' },
      { id: 'pub-3', input: '{"values": []}', expected: '[]' },
    ],
    hiddenTests: [
      { id: 'hid-1', input: '{"values": [42]}', expected: '[42]' },
      { id: 'hid-2', input: '{"values": [-1, -2, -3]}', expected: '[-3, -2, -1]' },
    ],
    bugFind: 'return reversed_list',
    bugReplace: 'return reversed_list[:-1]',
    bugDesc: 'Off-by-one truncation in final result',
  },
]

export default function NewCodingTestPage() {
  const router = useRouter()
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()

  // Form State
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium')
  const [timeLimit, setTimeLimit] = useState(30)
  const [tokenBudget, setTokenBudget] = useState(12000)
  const [statement, setStatement] = useState('')
  const [constraintsText, setConstraintsText] = useState('')
  const [pythonStarter, setPythonStarter] = useState(
    'def solve(*args, **kwargs):\n    # Write your solution here\n    pass\n'
  )
  const [jsStarter, setJsStarter] = useState(
    'function solve(...args) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n'
  )

  // Test Cases
  const [publicTests, setPublicTests] = useState<TestCaseItem[]>([
    { id: 'pub-1', input: '{"nums": [2, 7, 11, 15], "target": 9}', expected: '[0, 1]' },
    { id: 'pub-2', input: '{"nums": [3, 2, 4], "target": 6}', expected: '[1, 2]' },
  ])
  const [hiddenTests, setHiddenTests] = useState<TestCaseItem[]>([
    { id: 'hid-1', input: '{"nums": [3, 3], "target": 6}', expected: '[0, 1]' },
    { id: 'hid-2', input: '{"nums": [-1, -2, -3, -4], "target": -7}', expected: '[2, 3]' },
  ])

  // Bug Mutation
  const [bugFind, setBugFind] = useState('<=')
  const [bugReplace, setBugReplace] = useState('<')
  const [bugDescription, setBugDescription] = useState('Off-by-one boundary <= mutated to <')

  function handleTitleChange(val: string) {
    setTitle(val)
    if (!slug || slug === title.toLowerCase().replace(/[^a-z0-9_-]/g, '-')) {
      setSlug(val.toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-'))
    }
  }

  function applyTemplate(tpl: (typeof TEMPLATES)[number]) {
    setTitle(tpl.title)
    setSlug(tpl.slug)
    setDifficulty(tpl.difficulty)
    setTimeLimit(tpl.time_limit)
    setTokenBudget(tpl.token_budget)
    setStatement(tpl.statement)
    setConstraintsText(tpl.constraints)
    setPythonStarter(tpl.pyStarter)
    setJsStarter(tpl.jsStarter)
    setPublicTests(tpl.publicTests)
    setHiddenTests(tpl.hiddenTests)
    setBugFind(tpl.bugFind)
    setBugReplace(tpl.bugReplace)
    setBugDescription(tpl.bugDesc)
    toast({
      title: `Applied "${tpl.name}" template`,
      description: 'Pre-populated test suite, statement, starter code, and bug mutation.',
    })
  }

  function parseJsonOrRaw(str: string) {
    try {
      return JSON.parse(str)
    } catch {
      return str
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!title.trim() || !slug.trim() || !statement.trim()) {
      toast({
        title: 'Missing required fields',
        description: 'Please fill in challenge title, slug, and problem statement.',
        variant: 'destructive',
      })
      return
    }

    const formattedPublic = publicTests.map((t) => ({
      id: t.id,
      input: parseJsonOrRaw(t.input),
      expected: parseJsonOrRaw(t.expected),
    }))

    const formattedHidden = hiddenTests.map((t) => ({
      id: t.id,
      input: parseJsonOrRaw(t.input),
      expected: parseJsonOrRaw(t.expected),
    }))

    const constraints = constraintsText
      .split('\n')
      .map((c) => c.trim())
      .filter(Boolean)

    startTransition(async () => {
      const res = await createCodingTest({
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        difficulty,
        statement: statement.trim(),
        constraints,
        languages: ['python', 'javascript'],
        time_limit_minutes: Number(timeLimit) || 30,
        token_budget: Number(tokenBudget) || 12000,
        starter_code: {
          python: pythonStarter,
          javascript: jsStarter,
        },
        public_tests: formattedPublic,
        hidden_tests: formattedHidden,
        bug_mutations: [
          {
            id: `mut-${slug}-1`,
            find: bugFind,
            replace: bugReplace,
            description: bugDescription,
          },
        ],
      })

      if (res.error) {
        toast({
          title: 'Error creating challenge',
          description: res.error,
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Coding test created successfully!',
          description: `"${title}" is now ready for candidate evaluations.`,
        })
        router.push('/manager/coding-tests')
      }
    })
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Top Breadcrumb & Actions */}
      <div className="flex items-center justify-between gap-4">
        <Button variant="ghost" size="sm" asChild className="rounded-xl">
          <Link href="/manager/coding-tests">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Coding Tests
          </Link>
        </Button>
        <span className="text-xs text-muted-foreground font-mono">SkillTest_AI Assessment Studio</span>
      </div>

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Create AI Coding Test</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Scaffold a technical assessment with live AI assistant interaction, token budgets, and automated bug mutations.
        </p>
      </div>

      {/* Starter Templates Banner */}
      <Card className="rounded-2xl border-emerald-500/20 bg-emerald-50/40">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-emerald-950">Quick-Start Challenge Presets</p>
              <p className="text-xs text-emerald-800">1-click populate full challenge with test suites and bug mutations</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {TEMPLATES.map((tpl) => (
              <Button
                key={tpl.name}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyTemplate(tpl)}
                className="h-8 rounded-lg bg-white/80 hover:bg-white text-xs border-emerald-300/60 text-emerald-900"
              >
                {tpl.name}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Step 1: Basic Information */}
        <Card className="rounded-2xl shadow-sm border-border/70">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Code2 className="h-5 w-5 text-emerald-600" />
              1. Challenge Overview
            </CardTitle>
            <CardDescription>Title, URL identifier, difficulty, and assessment constraints.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="title" className="text-xs font-semibold">
                  Challenge Title *
                </Label>
                <Input
                  id="title"
                  placeholder="e.g. Merge K Sorted Lists"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  required
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="slug" className="text-xs font-semibold">
                  URL Slug *
                </Label>
                <Input
                  id="slug"
                  placeholder="e.g. merge-k-sorted-lists"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                  className="rounded-xl font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Difficulty</Label>
                <div className="flex rounded-xl border p-1 bg-muted/30 gap-1">
                  {(['easy', 'medium', 'hard'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDifficulty(d)
                        setTokenBudget(d === 'easy' ? 8000 : d === 'hard' ? 16000 : 12000)
                      }}
                      className={`flex-1 py-1 text-xs font-medium rounded-lg capitalize transition-colors ${
                        difficulty === d ? 'bg-white shadow-sm font-semibold text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="timeLimit" className="text-xs font-semibold flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  Time Limit (minutes)
                </Label>
                <Input
                  id="timeLimit"
                  type="number"
                  min={5}
                  max={120}
                  value={timeLimit}
                  onChange={(e) => setTimeLimit(Number(e.target.value))}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tokenBudget" className="text-xs font-semibold flex items-center gap-1.5">
                  <Coins className="h-3.5 w-3.5 text-amber-500" />
                  AI Token Budget
                </Label>
                <Input
                  id="tokenBudget"
                  type="number"
                  min={1000}
                  step={500}
                  value={tokenBudget}
                  onChange={(e) => setTokenBudget(Number(e.target.value))}
                  className="rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="statement" className="text-xs font-semibold">
                Problem Statement (Markdown supported) *
              </Label>
              <Textarea
                id="statement"
                rows={5}
                placeholder="Describe the problem, input format, return values, and special edge cases..."
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                required
                className="rounded-xl text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="constraints" className="text-xs font-semibold">
                Constraints (one per line)
              </Label>
              <Textarea
                id="constraints"
                rows={3}
                placeholder="1 <= nums.length <= 10^5&#10;-10^9 <= nums[i] <= 10^9&#10;Expected Time Complexity: O(n log n)"
                value={constraintsText}
                onChange={(e) => setConstraintsText(e.target.value)}
                className="rounded-xl font-mono text-xs"
              />
            </div>
          </CardContent>
        </Card>

        {/* Step 2: Starter Code Templates */}
        <Card className="rounded-2xl shadow-sm border-border/70">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileCode className="h-5 w-5 text-blue-600" />
              2. Starter Code Templates
            </CardTitle>
            <CardDescription>Initial boilerplate presented to the candidate inside the Monaco editor.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                Python Starter Code
              </Label>
              <Textarea
                rows={4}
                value={pythonStarter}
                onChange={(e) => setPythonStarter(e.target.value)}
                className="font-mono text-xs rounded-xl bg-slate-950 text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                JavaScript Starter Code
              </Label>
              <Textarea
                rows={4}
                value={jsStarter}
                onChange={(e) => setJsStarter(e.target.value)}
                className="font-mono text-xs rounded-xl bg-slate-950 text-slate-100"
              />
            </div>
          </CardContent>
        </Card>

        {/* Step 3: Test Suites (Public & Hidden) */}
        <Card className="rounded-2xl shadow-sm border-border/70">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              3. Test Suites (Public &amp; Hidden)
            </CardTitle>
            <CardDescription>
              Public tests are run on candidate demand. Hidden tests run automatically upon final submission for 40/10/30/20 scoring.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Public Tests */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                    Public Tests ({publicTests.length})
                  </span>
                  <span className="text-xs text-muted-foreground font-normal">Shown in test runner table</span>
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setPublicTests([
                      ...publicTests,
                      { id: `pub-${publicTests.length + 1}`, input: '{}', expected: 'null' },
                    ])
                  }
                  className="rounded-lg h-7 text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Add Public Test
                </Button>
              </div>

              <div className="space-y-2">
                {publicTests.map((t, idx) => (
                  <div key={t.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center bg-muted/20 p-2 rounded-xl border">
                    <Input
                      placeholder='Input JSON: {"nums": [1, 2], "k": 1}'
                      value={t.input}
                      onChange={(e) => {
                        const copy = [...publicTests]
                        copy[idx].input = e.target.value
                        setPublicTests(copy)
                      }}
                      className="font-mono text-xs h-8 rounded-lg"
                    />
                    <Input
                      placeholder='Expected Output: [1]'
                      value={t.expected}
                      onChange={(e) => {
                        const copy = [...publicTests]
                        copy[idx].expected = e.target.value
                        setPublicTests(copy)
                      }}
                      className="font-mono text-xs h-8 rounded-lg"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setPublicTests(publicTests.filter((_, i) => i !== idx))}
                      disabled={publicTests.length <= 1}
                      className="h-8 w-8 text-muted-foreground hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            {/* Hidden Tests */}
            <div className="space-y-3 pt-4 border-t">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 uppercase">
                    Hidden Tests ({hiddenTests.length})
                  </span>
                  <span className="text-xs text-muted-foreground font-normal">Evaluates edge cases on final submission</span>
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setHiddenTests([
                      ...hiddenTests,
                      { id: `hid-${hiddenTests.length + 1}`, input: '{}', expected: 'null' },
                    ])
                  }
                  className="rounded-lg h-7 text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Add Hidden Test
                </Button>
              </div>

              <div className="space-y-2">
                {hiddenTests.map((t, idx) => (
                  <div key={t.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center bg-muted/20 p-2 rounded-xl border">
                    <Input
                      placeholder='Input JSON: {"nums": [-5, -1], "k": 1}'
                      value={t.input}
                      onChange={(e) => {
                        const copy = [...hiddenTests]
                        copy[idx].input = e.target.value
                        setHiddenTests(copy)
                      }}
                      className="font-mono text-xs h-8 rounded-lg"
                    />
                    <Input
                      placeholder='Expected Output: [-1]'
                      value={t.expected}
                      onChange={(e) => {
                        const copy = [...hiddenTests]
                        copy[idx].expected = e.target.value
                        setHiddenTests(copy)
                      }}
                      className="font-mono text-xs h-8 rounded-lg"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setHiddenTests(hiddenTests.filter((_, i) => i !== idx))}
                      disabled={hiddenTests.length <= 1}
                      className="h-8 w-8 text-muted-foreground hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step 4: Bug Injection Mutation */}
        <Card className="rounded-2xl shadow-sm border-amber-500/30 bg-amber-50/20">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2 text-amber-950">
              <Bug className="h-5 w-5 text-amber-600" />
              4. Automatic Bug Mutation (SkillTest Differentiator)
            </CardTitle>
            <CardDescription className="text-amber-800/80">
              When the candidate passes all public tests on their initial solution, the server silently injects this regression. The candidate is notified to diagnose and debug.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-amber-950">Find Substring in Solution *</Label>
                <Input
                  value={bugFind}
                  onChange={(e) => setBugFind(e.target.value)}
                  placeholder="e.g. <="
                  required
                  className="font-mono text-xs rounded-xl bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-amber-950">Replace With (Injected Bug) *</Label>
                <Input
                  value={bugReplace}
                  onChange={(e) => setBugReplace(e.target.value)}
                  placeholder="e.g. <"
                  required
                  className="font-mono text-xs rounded-xl bg-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-amber-950">Mutation Description</Label>
              <Input
                value={bugDescription}
                onChange={(e) => setBugDescription(e.target.value)}
                placeholder="e.g. Boundary <= mutated to < causing off-by-one error"
                className="rounded-xl bg-white text-xs"
              />
            </div>
          </CardContent>
        </Card>

        {/* Bottom Submission Bar */}
        <div className="flex items-center justify-end gap-3 pt-4">
          <Button type="button" variant="outline" asChild className="rounded-xl">
            <Link href="/manager/coding-tests">Cancel</Link>
          </Button>
          <Button
            type="submit"
            disabled={isPending}
            size="lg"
            className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-semibold shadow-md"
          >
            {isPending ? (
              <>
                <Spinner className="mr-2 h-4 w-4" />
                Publishing Challenge...
              </>
            ) : (
              <>
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Publish Coding Test
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}

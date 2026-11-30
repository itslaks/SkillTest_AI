/**
 * scripts/seed-supabase.mjs
 * Seeds the Supabase database with:
 * - Admin profile
 * - 4 coding challenges (Two Sum, Valid Parentheses, Top-K Frequent Elements, LRU Cache)
 * - Reviewer account
 * - 3 sample candidates
 * - Sample assignment
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const adminEmail = (process.env.ADMIN_EMAIL || 'admin@skilltest.ai').trim().toLowerCase()

if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const sb = createClient(url, key, { auth: { persistSession: false } })

const CHALLENGES = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    slug: 'two-sum',
    title: 'Two Sum',
    difficulty: 'easy',
    time_limit_minutes: 30,
    token_budget: 8000,
    statement: 'Given an array of integers `nums` and an integer `target`, return the indices of the two numbers such that they add up to `target`. You may assume that each input has exactly one solution, and you may not use the same element twice. Return the pair of indices in ascending order.',
    constraints: ['2 <= len(nums) <= 10^4', '-10^9 <= nums[i] <= 10^9', 'Target O(n) time complexity using a hash map'],
    languages: ['python', 'javascript'],
    starter_code: {
      python: 'def solve(nums: list[int], target: int) -> list[int]:\n    # Write your solution here\n    pass\n',
      javascript: 'function solve(nums, target) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n',
    },
    sample_io: [
      { input: { nums: [2, 7, 11, 15], target: 9 }, output: [0, 1] },
      { input: { nums: [3, 2, 4], target: 6 }, output: [1, 2] },
    ],
    public_tests: [
      { id: 'pub-1', input: { nums: [2, 7, 11, 15], target: 9 }, expected: [0, 1] },
      { id: 'pub-2', input: { nums: [3, 2, 4], target: 6 }, expected: [1, 2] },
      { id: 'pub-3', input: { nums: [3, 3], target: 6 }, expected: [0, 1] },
      { id: 'pub-4', input: { nums: [-1, -2, -3, -4, -5], target: -8 }, expected: [2, 4] },
      { id: 'pub-5', input: { nums: [0, 4, 3, 0], target: 0 }, expected: [0, 3] },
    ],
    hidden_tests: [
      { id: 'hid-1', input: { nums: [1, 5, 1, 5], target: 10 }, expected: [1, 3] },
      { id: 'hid-2', input: { nums: [-10, 7, 19, 15], target: 9 }, expected: [0, 2] },
      { id: 'hid-3', input: { nums: [1000000000, 2, 1000000000], target: 2000000000 }, expected: [0, 2] },
      { id: 'hid-4', input: { nums: [5, 75, 25], target: 100 }, expected: [1, 2] },
      { id: 'hid-5', input: { nums: [2, 5, 5, 11], target: 10 }, expected: [1, 2] },
    ],
    reference_solution: {
      python: 'def solve(nums: list[int], target: int) -> list[int]:\n    seen = {}\n    for i, num in enumerate(nums):\n        need = target - num\n        if need in seen:\n            return [seen[need], i]\n        seen[num] = i\n    return []\n',
      javascript: 'function solve(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const need = target - nums[i];\n    if (seen.has(need)) return [seen.get(need), i];\n    seen.set(nums[i], i);\n  }\n  return [];\n}\nmodule.exports = { solve };\n',
    },
    bug_mutations: [
      { id: 'mut-two-sum-1', description: 'Swapped return indices order [i, seen[need]]', find: 'return [seen[need], i]', replace: 'return [i, seen[need]]' },
      { id: 'mut-two-sum-2', description: 'Off-by-one in complement calculation (target + num)', find: 'target - num', replace: 'target + num' },
    ],
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    slug: 'valid-parentheses',
    title: 'Valid Parentheses',
    difficulty: 'easy',
    time_limit_minutes: 30,
    token_budget: 8000,
    statement: "Given a string `s` containing just the characters '(', ')', '{', '}', '[' and ']', determine if the input string is valid. Open brackets must be closed by the same type of brackets and in the correct order.",
    constraints: ['1 <= len(s) <= 10^4', "s consists only of parentheses characters '()[]{}'"],
    languages: ['python', 'javascript'],
    starter_code: {
      python: 'def solve(s: str) -> bool:\n    # Write your solution here\n    pass\n',
      javascript: 'function solve(s) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n',
    },
    sample_io: [
      { input: { s: '()[]{}' }, output: true },
      { input: { s: '(]' }, output: false },
    ],
    public_tests: [
      { id: 'pub-1', input: { s: '()' }, expected: true },
      { id: 'pub-2', input: { s: '()[]{}' }, expected: true },
      { id: 'pub-3', input: { s: '(]' }, expected: false },
      { id: 'pub-4', input: { s: '([)]' }, expected: false },
      { id: 'pub-5', input: { s: '{[]}' }, expected: true },
    ],
    hidden_tests: [
      { id: 'hid-1', input: { s: '' }, expected: true },
      { id: 'hid-2', input: { s: '[' }, expected: false },
      { id: 'hid-3', input: { s: '(((' }, expected: false },
      { id: 'hid-4', input: { s: '}{' }, expected: false },
      { id: 'hid-5', input: { s: '((({{{[[[]]]}}})))' }, expected: true },
    ],
    reference_solution: {
      python: 'def solve(s: str) -> bool:\n    pairs = {")": "(", "}": "{", "]": "["}\n    stack = []\n    for ch in s:\n        if ch in pairs:\n            if not stack or stack[-1] != pairs[ch]:\n                return False\n            stack.pop()\n        else:\n            stack.append(ch)\n    return len(stack) == 0\n',
      javascript: 'function solve(s) {\n  const pairs = { ")": "(", "}": "{", "]": "[" };\n  const stack = [];\n  for (const ch of s) {\n    if (pairs[ch]) {\n      if (!stack.length || stack[stack.length - 1] !== pairs[ch]) return false;\n      stack.pop();\n    } else {\n      stack.push(ch);\n    }\n  }\n  return stack.length === 0;\n}\nmodule.exports = { solve };\n',
    },
    bug_mutations: [
      { id: 'mut-vp-1', description: 'Always returns True even when unclosed brackets remain on stack', find: 'return len(stack) == 0', replace: 'return True' },
    ],
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    slug: 'top-k-frequent-elements',
    title: 'Top-K Frequent Elements',
    difficulty: 'medium',
    time_limit_minutes: 30,
    token_budget: 12000,
    statement: 'Given an integer array `nums` and an integer `k`, return the `k` most frequent elements. To ensure deterministic test comparison, return the `k` elements sorted in ascending order when frequencies tie, or ordered by highest frequency descending (and ascending value on tie).',
    constraints: ['1 <= len(nums) <= 10^5', '1 <= k <= number of unique elements', 'Time complexity must be better than O(n log n), e.g., bucket sort O(n) or heap O(n log k)'],
    languages: ['python', 'javascript'],
    starter_code: {
      python: 'def solve(nums: list[int], k: int) -> list[int]:\n    # Write your solution here\n    pass\n',
      javascript: 'function solve(nums, k) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n',
    },
    sample_io: [
      { input: { nums: [1, 1, 1, 2, 2, 3], k: 2 }, output: [1, 2] },
      { input: { nums: [1], k: 1 }, output: [1] },
    ],
    public_tests: [
      { id: 'pub-1', input: { nums: [1, 1, 1, 2, 2, 3], k: 2 }, expected: [1, 2] },
      { id: 'pub-2', input: { nums: [1], k: 1 }, expected: [1] },
      { id: 'pub-3', input: { nums: [4, 1, -1, 2, -1, 2, 3], k: 2 }, expected: [-1, 2] },
      { id: 'pub-4', input: { nums: [5, 5, 5, 6, 6, 7], k: 1 }, expected: [5] },
      { id: 'pub-5', input: { nums: [1, 2, 3, 1, 2, 1], k: 3 }, expected: [1, 2, 3] },
    ],
    hidden_tests: [
      { id: 'hid-1', input: { nums: [-5, -5, -5, -1, -1, 0], k: 2 }, expected: [-5, -1] },
      { id: 'hid-2', input: { nums: [10, 20, 10, 30, 20, 10], k: 2 }, expected: [10, 20] },
      { id: 'hid-3', input: { nums: [7, 7, 8, 8, 9], k: 2 }, expected: [7, 8] },
      { id: 'hid-4', input: { nums: [100, 100, 200, 300, 300, 300], k: 2 }, expected: [300, 100] },
      { id: 'hid-5', input: { nums: [9, 9, 9, 9], k: 1 }, expected: [9] },
    ],
    reference_solution: {
      python: 'from collections import Counter\n\ndef solve(nums: list[int], k: int) -> list[int]:\n    counts = Counter(nums)\n    buckets = [[] for _ in range(len(nums) + 1)]\n    for val, freq in counts.items():\n        buckets[freq].append(val)\n    res = []\n    for freq in range(len(buckets) - 1, 0, -1):\n        for val in sorted(buckets[freq]):\n            res.append(val)\n            if len(res) >= k:\n                return res\n    return res\n',
      javascript: 'function solve(nums, k) {\n  const counts = new Map();\n  for (const n of nums) counts.set(n, (counts.get(n) || 0) + 1);\n  return Array.from(counts.entries())\n    .sort((a, b) => b[1] - a[1] || a[0] - b[0])\n    .slice(0, k)\n    .map((e) => e[0]);\n}\nmodule.exports = { solve };\n',
    },
    bug_mutations: [
      { id: 'mut-topk-1', description: 'Off-by-one slice/termination returning k-1 or wrong threshold (>= replaced with >)', find: 'if len(res) >= k:', replace: 'if len(res) > k:' },
    ],
  },
  {
    id: '44444444-4444-4444-4444-444444444444',
    slug: 'lru-cache',
    title: 'LRU Cache',
    difficulty: 'hard',
    time_limit_minutes: 40,
    token_budget: 17000,
    statement: 'Implement an LRU Cache class or `solve(operations, args)` function that processes a sequence of `LRUCache(capacity)`, `get(key)`, and `put(key, value)` operations in O(1) average time per operation and returns the list of outputs (`null`/`None` for constructor and `put`, integer or `-1` for `get`).',
    constraints: ['1 <= capacity <= 3000', '0 <= key <= 10^4', 'O(1) average time for get and put'],
    languages: ['python', 'javascript'],
    starter_code: {
      python: 'def solve(operations: list[str], args: list[list[int]]) -> list:\n    # Implement LRUCache and process operations\n    pass\n',
      javascript: 'function solve(operations, args) {\n  // Implement LRUCache and process operations\n}\nmodule.exports = { solve };\n',
    },
    sample_io: [
      { input: { operations: ['LRUCache', 'put', 'put', 'get', 'put', 'get'], args: [[2], [1, 1], [2, 2], [1], [3, 3], [2]] }, output: [null, null, null, 1, null, -1] },
    ],
    public_tests: [
      { id: 'pub-1', input: { operations: ['LRUCache', 'put', 'put', 'get', 'put', 'get', 'put', 'get', 'get', 'get'], args: [[2], [1, 1], [2, 2], [1], [3, 3], [2], [4, 4], [1], [3], [4]] }, expected: [null, null, null, 1, null, -1, null, -1, 3, 4] },
      { id: 'pub-2', input: { operations: ['LRUCache', 'get'], args: [[1], [5]] }, expected: [null, -1] },
      { id: 'pub-3', input: { operations: ['LRUCache', 'put', 'put', 'get'], args: [[1], [2, 1], [2, 2], [2]] }, expected: [null, null, null, 2] },
    ],
    hidden_tests: [
      { id: 'hid-1', input: { operations: ['LRUCache', 'put', 'get'], args: [[2], [1, 10], [1]] }, expected: [null, null, 10] },
      { id: 'hid-2', input: { operations: ['LRUCache', 'put', 'put', 'put', 'get', 'get'], args: [[2], [1, 1], [2, 2], [3, 3], [1], [3]] }, expected: [null, null, null, null, -1, 3] },
    ],
    reference_solution: {
      python: 'from collections import OrderedDict\n\nclass LRUCache:\n    def __init__(self, capacity: int):\n        self.cap = capacity\n        self.cache = OrderedDict()\n    def get(self, key: int) -> int:\n        if key not in self.cache:\n            return -1\n        self.cache.move_to_end(key)\n        return self.cache[key]\n    def put(self, key: int, value: int) -> None:\n        if key in self.cache:\n            self.cache.move_to_end(key)\n        self.cache[key] = value\n        if len(self.cache) > self.cap:\n            self.cache.popitem(last=False)\n\ndef solve(operations: list[str], args: list[list[int]]) -> list:\n    obj = None\n    out = []\n    for op, arg in zip(operations, args):\n        if op == "LRUCache":\n            obj = LRUCache(arg[0])\n            out.append(None)\n        elif op == "get":\n            out.append(obj.get(arg[0]))\n        elif op == "put":\n            obj.put(arg[0], arg[1])\n            out.append(None)\n    return out\n',
      javascript: 'class LRUCache {\n  constructor(capacity) {\n    this.cap = capacity;\n    this.map = new Map();\n  }\n  get(key) {\n    if (!this.map.has(key)) return -1;\n    const value = this.map.get(key);\n    this.map.delete(key);\n    this.map.set(key, value);\n    return value;\n  }\n  put(key, value) {\n    if (this.map.has(key)) this.map.delete(key);\n    this.map.set(key, value);\n    if (this.map.size > this.cap) this.map.delete(this.map.keys().next().value);\n  }\n}\n\nfunction solve(operations, args) {\n  let obj = null;\n  const out = [];\n  for (let i = 0; i < operations.length; i++) {\n    const op = operations[i];\n    const a = args[i];\n    if (op === "LRUCache") {\n      obj = new LRUCache(a[0]);\n      out.push(null);\n    } else if (op === "get") {\n      out.push(obj.get(a[0]));\n    } else if (op === "put") {\n      obj.put(a[0], a[1]);\n      out.push(null);\n    }\n  }\n  return out;\n}\nmodule.exports = { solve };\n',
    },
    bug_mutations: [
      { id: 'mut-lru-1', description: 'Evicts most recent item instead of least recent (popitem(last=True))', find: 'self.cache.popitem(last=False)', replace: 'self.cache.popitem(last=True)' },
    ],
  },
]

async function seed() {
  console.log('Seeding Supabase...')

  // 1. Admin Profile
  const adminId = '00000000-0000-0000-0000-000000000001'
  const { error: adminErr } = await sb.from('st_profiles').upsert({
    id: adminId,
    email: adminEmail,
    role: 'admin',
    first_name: 'System',
    last_name: 'Administrator',
    skills: ['Python', 'System Design', 'Architecture'],
    onboarded: true,
    active: true,
    email_verified: true,
  }, { onConflict: 'email' })
  if (adminErr) console.warn('Admin upsert notice:', adminErr.message)
  else console.log('✓ Admin seeded:', adminEmail)

  // 2. Reviewer Profile
  const reviewerEmail = 'reviewer@skilltest.ai'
  const reviewerId = '00000000-0000-0000-0000-000000000002'
  const { error: revErr } = await sb.from('st_profiles').upsert({
    id: reviewerId,
    email: reviewerEmail,
    role: 'reviewer',
    first_name: 'Lead',
    last_name: 'Reviewer',
    skills: ['Code Review', 'Python', 'Algorithms'],
    onboarded: true,
    active: true,
    email_verified: true,
  }, { onConflict: 'email' })
  if (revErr) console.warn('Reviewer upsert notice:', revErr.message)
  else console.log('✓ Reviewer seeded:', reviewerEmail)

  // 3. Candidate Profiles
  const candidates = [
    { id: '00000000-0000-0000-0000-000000000003', email: 'alex.chen@example.com', first_name: 'Alex', last_name: 'Chen', skills: ['Python', 'Algorithms'] },
    { id: '00000000-0000-0000-0000-000000000004', email: 'priya.sharma@example.com', first_name: 'Priya', last_name: 'Sharma', skills: ['JavaScript', 'React', 'Data Structures'] },
    { id: '00000000-0000-0000-0000-000000000005', email: 'marcus.vance@example.com', first_name: 'Marcus', last_name: 'Vance', skills: ['Python', 'SQL', 'System Design'] },
    { id: '00000000-0000-0000-0000-000000000006', email: 'sofia.martins@example.com', first_name: 'Sofia', last_name: 'Martins', skills: ['JavaScript', 'Node.js', 'Algorithms'] },
    { id: '00000000-0000-0000-0000-000000000007', email: 'daniel.okafor@example.com', first_name: 'Daniel', last_name: 'Okafor', skills: ['Python', 'Data Structures'] },
  ]
  for (const c of candidates) {
    const { error: candErr } = await sb.from('st_profiles').upsert({
      ...c,
      role: 'candidate',
      onboarded: true,
      active: true,
      email_verified: true,
    }, { onConflict: 'email' })
    if (candErr) console.warn('Candidate upsert notice:', candErr.message)
    else console.log(`✓ Candidate seeded: ${c.email}`)
  }

  // 4. Challenges
  for (const ch of CHALLENGES) {
    const { error: chErr } = await sb.from('st_challenges').upsert({
      ...ch,
      created_by: adminId,
    }, { onConflict: 'slug' })
    if (chErr) console.warn('Challenge upsert notice:', chErr.message)
    else console.log(`✓ Challenge seeded: ${ch.title} (${ch.slug})`)
  }

  // 5. Sample Assignment
  const { error: asnErr } = await sb.from('st_assignments').upsert({
    id: '00000000-0000-0000-0000-000000000010',
    challenge_id: CHALLENGES[2].id, // Top-K Frequent Elements
    candidate_id: candidates[0].id, // Alex Chen
    assigned_by: adminId,
    due_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    status: 'assigned',
  }, { onConflict: 'id' })
  if (asnErr) console.warn('Assignment notice:', asnErr.message)
  else console.log('✓ Sample assignment seeded')

  // 6. Synthetic completed sessions so the reviewer dashboard has data to show
  const SYNTHETIC = [
    { n: 0, ch: 0, scores: [34, 8, 27, 16], tokens: 3100, lang: 'python' },
    { n: 1, ch: 1, scores: [30, 7, 30, 18], tokens: 2600, lang: 'javascript' },
    { n: 2, ch: 2, scores: [26, 5, 21, 10], tokens: 6900, lang: 'python' },
    { n: 3, ch: 0, scores: [38, 9, 30, 20], tokens: 2200, lang: 'javascript' },
    { n: 4, ch: 3, scores: [22, 4, 15, 8], tokens: 11800, lang: 'python' },
  ]
  for (const [i, s] of SYNTHETIC.entries()) {
    const sessionId = `00000000-0000-0000-0000-0000000001${String(i).padStart(2, '0')}`
    const candidate = candidates[s.n]
    const challenge = CHALLENGES[s.ch]
    const started = new Date(Date.now() - (i + 2) * 86400000)
    const submitted = new Date(started.getTime() + (12 + i * 4) * 60000)
    const total = s.scores.reduce((a, b) => a + b, 0)
    const { error: sessErr } = await sb.from('st_sessions').upsert({
      id: sessionId,
      challenge_id: challenge.id,
      candidate_id: candidate.id,
      language: s.lang,
      status: 'completed',
      phase: 'scored',
      started_at: started.toISOString(),
      ends_at: new Date(started.getTime() + challenge.time_limit_minutes * 60000).toISOString(),
      submitted_at: submitted.toISOString(),
      tokens_used: s.tokens,
      token_budget: challenge.token_budget,
      final_code: challenge.reference_solution[s.lang] || '',
      is_synthetic: true,
    }, { onConflict: 'id' })
    if (sessErr) {
      console.warn('Synthetic session notice:', sessErr.message)
      continue
    }
    const { error: cardErr } = await sb.from('st_scorecards').upsert({
      id: `00000000-0000-0000-0000-0000000002${String(i).padStart(2, '0')}`,
      session_id: sessionId,
      prompt_quality_score: s.scores[0],
      prompt_quality_reason: `Score ${s.scores[0]}/40. Reason: Synthetic sample data for dashboard previews.`,
      prompt_improvement_score: s.scores[1],
      prompt_improvement_reason: `Score ${s.scores[1]}/10. Reason: Synthetic sample data for dashboard previews.`,
      test_cases_score: s.scores[2],
      test_cases_reason: `Score ${s.scores[2]}/30. Reason: Synthetic sample data for dashboard previews.`,
      debug_score: s.scores[3],
      debug_reason: `Score ${s.scores[3]}/20. Reason: Synthetic sample data for dashboard previews.`,
      total_score: total,
      passed: total >= 60,
      token_efficiency_rating: s.tokens < 4000 ? 'Excellent' : s.tokens < 8000 ? 'Average' : 'Heavy',
      token_efficiency_notes: 'Synthetic sample data.',
    }, { onConflict: 'session_id' })
    if (cardErr) console.warn('Synthetic scorecard notice:', cardErr.message)
    else console.log(`✓ Synthetic result seeded: ${candidate.email} (${total}/100)`)

    // Assign the first three to the seeded reviewer (needs the 20261201 migration)
    if (i < 3) {
      const { error: raErr } = await sb.from('st_reviewer_assignments').upsert({
        id: `00000000-0000-0000-0000-0000000003${String(i).padStart(2, '0')}`,
        reviewer_id: reviewerId,
        candidate_id: candidate.id,
        session_id: sessionId,
        assigned_by: adminId,
      }, { onConflict: 'reviewer_id,session_id' })
      if (raErr) console.warn('Reviewer assignment notice (run migration 20261201 first):', raErr.message)
    }
  }

  console.log('\nAll seed operations finished successfully!')
}

seed().catch(err => {
  console.error('Seed script error:', err)
  process.exit(1)
})

/**
 * scripts/seed-supabase.mjs
 * Seeds the Supabase database with:
 * - Admin profile
 * - 4 coding challenges (Two Sum, Valid Parentheses, Top-K Frequent Elements, LRU Cache)
 * - Reviewer account
 * - 3 sample candidates
 * - Synthetic completed sessions for the reviewer dashboard
 */
import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const demoProfiles = [
  { env: 'ADMIN_EMAIL', role: 'admin' },
  { env: 'DEMO_REVIEWER_EMAIL', role: 'reviewer' },
  { env: 'DEMO_CANDIDATE_1_EMAIL', role: 'candidate' },
  { env: 'DEMO_CANDIDATE_2_EMAIL', role: 'candidate' },
  { env: 'DEMO_CANDIDATE_3_EMAIL', role: 'candidate' },
]
const demoEmails = Object.fromEntries(demoProfiles.map(({ env }) => [env, (process.env[env] || '').trim().toLowerCase()]))
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const missingEmails = demoProfiles.filter(({ env }) => !emailPattern.test(demoEmails[env])).map(({ env }) => env)
const duplicateEmails = new Set(
  Object.values(demoEmails).filter((email, index, all) => all.indexOf(email) !== index),
)

if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
if (missingEmails.length) {
  console.error(`Set valid, reachable inboxes for: ${missingEmails.join(', ')}`)
  process.exit(1)
}
if (duplicateEmails.size) {
  console.error('Each demo role needs a unique email address. Plus-address aliases are supported when your mail provider accepts them.')
  process.exit(1)
}

const sb = createClient(url, key, { auth: { persistSession: false } })

async function upsertDemoProfile(profile) {
  const { data: existing, error: lookupErr } = await sb.from('st_profiles')
    .select('id').eq('email', profile.email).maybeSingle()
  if (lookupErr) return { data: null, error: lookupErr }
  const { data, error } = await sb.from('st_profiles')
    .upsert({ ...profile, id: existing?.id ?? profile.id }, { onConflict: 'id' })
    .select('id')
    .single()
  return { data, error }
}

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
  const { data: adminProfile, error: adminErr } = await upsertDemoProfile({
    id: adminId,
    email: demoEmails.ADMIN_EMAIL,
    role: 'admin',
    first_name: 'System',
    last_name: 'Administrator',
    skills: ['Python', 'System Design', 'Architecture'],
    onboarded: true,
    active: true,
    email_verified: true,
  })
  if (adminErr) throw new Error(`Admin profile could not be seeded: ${adminErr.message}`)
  const seededAdminId = adminProfile.id
  console.log('✓ Admin seeded:', demoEmails.ADMIN_EMAIL)

  // 2. Reviewer Profile
  const reviewerEmail = demoEmails.DEMO_REVIEWER_EMAIL
  const { data: reviewerProfile, error: revErr } = await upsertDemoProfile({
    id: '00000000-0000-0000-0000-000000000002',
    email: reviewerEmail,
    role: 'reviewer',
    first_name: 'Lead',
    last_name: 'Reviewer',
    skills: ['Code Review', 'Python', 'Algorithms'],
    onboarded: true,
    active: true,
    email_verified: true,
  })
  if (revErr) throw new Error(`Reviewer profile could not be seeded: ${revErr.message}`)
  const reviewerId = reviewerProfile.id
  console.log('✓ Reviewer seeded:', reviewerEmail)

  // 3. Candidate Profiles
  const candidates = [
    { id: '00000000-0000-0000-0000-000000000003', email: demoEmails.DEMO_CANDIDATE_1_EMAIL, first_name: 'Alex', last_name: 'Chen', skills: ['Python', 'Algorithms'] },
    { id: '00000000-0000-0000-0000-000000000004', email: demoEmails.DEMO_CANDIDATE_2_EMAIL, first_name: 'Priya', last_name: 'Sharma', skills: ['JavaScript', 'React', 'Data Structures'] },
    { id: '00000000-0000-0000-0000-000000000005', email: demoEmails.DEMO_CANDIDATE_3_EMAIL, first_name: 'Marcus', last_name: 'Vance', skills: ['Python', 'SQL', 'System Design'] },
  ]
  for (const c of candidates) {
    const { data: candidateProfile, error: candErr } = await upsertDemoProfile({
      ...c,
      role: 'candidate',
      onboarded: true,
      active: true,
      email_verified: true,
    })
    if (candErr) throw new Error(`Candidate profile ${c.email} could not be seeded: ${candErr.message}`)
    c.id = candidateProfile.id
    console.log(`✓ Candidate seeded: ${c.email}`)
  }

  // 4. Challenges
  for (const ch of CHALLENGES) {
    const { error: chErr } = await sb.from('st_challenges').upsert({
      ...ch,
      created_by: seededAdminId,
    }, { onConflict: 'slug' })
    if (chErr) console.warn('Challenge upsert notice:', chErr.message)
    else console.log(`✓ Challenge seeded: ${ch.title} (${ch.slug})`)
  }

  // 5. Synthetic completed sessions so the reviewer dashboard has data to show
  let syntheticSessionsRelinked = true
  const SYNTHETIC = [
    {
      n: 0, ch: 2, scores: [38, 9, 30, 20], lang: 'python',
      efficiency: 'Excellent',
      tokenNotes: 'Used 1,800 of 12,000 tokens across three focused prompts and fixed the injected regression in one debug prompt.',
      strengths: ['Reached full public coverage with a concise frequency-map prompt.', 'Restored all tests after the injected bug with one targeted change.'],
      improvements: ['State the tie-breaking rule explicitly when comparing frequency results.'],
      turns: [
        { prompt: 'Solve Top-K Frequent Elements in Python with O(n log k) time. Return the most frequent values, break frequency ties by ascending value, and cover k=1 and repeated values.', ai: 'Used a Counter and a bounded heap with ascending-value tie-breaking. Added handling for k=1 and duplicate values.', promptTokens: 200, completionTokens: 300, phase: 'coding', passRate: 0.4 },
        { prompt: 'The common cases pass. Check equal-frequency values and negative integers, then update only the selection ordering.', ai: 'Adjusted the heap key to use frequency first and value second. The public tests now pass.', promptTokens: 250, completionTokens: 350, phase: 'coding', passRate: 1 },
        { prompt: 'After the injected bug, compare the heap boundary with k and restore the exact number of selected values. Do not rewrite the solution.', ai: 'The boundary used a strict comparison. Restored the inclusive k check and verified the selected result count.', promptTokens: 300, completionTokens: 400, phase: 'debugging', passRate: 1 },
      ],
    },
    {
      n: 1, ch: 2, scores: [35, 4, 30, 20], lang: 'python',
      efficiency: 'Poor',
      tokenNotes: 'Used 10,800 of 12,000 tokens. Several prompts repeated the problem statement and requested a full rewrite.',
      strengths: ['The final pre-bug solution covered public and hidden cases.', 'The candidate repaired the debug regression.'],
      improvements: ['Refer to the current code instead of reposting the task.', 'Use one focused request for each failing behavior.'],
      turns: [
        { prompt: 'Implement Top-K Frequent Elements in Python. Use a frequency map and efficient selection, explain complexity, and cover ties.', ai: 'Generated a frequency-map solution using a bucket list and deterministic tie-breaking.', promptTokens: 800, completionTokens: 1000, phase: 'coding', passRate: 0.6 },
        { prompt: 'Here is the full problem again. Please rewrite the whole solution and explain every line, including how the frequency map works.', ai: 'Rewrote the full solution and repeated the frequency-map explanation. One edge case still failed.', promptTokens: 900, completionTokens: 1100, phase: 'coding', passRate: 0.8 },
        { prompt: 'Here is the full problem again. Rewrite all the code again, explain every line, and check all examples.', ai: 'Repeated most of the previous implementation. The test failure points to the selection boundary.', promptTokens: 1100, completionTokens: 1400, phase: 'debugging', passRate: 0.4, warning: 'Repeated the problem statement and requested a full rewrite (high token use).' },
        { prompt: 'I am repeating the complete prompt again. Replace the entire code, then describe the same algorithm from the beginning.', ai: 'Replaced the full solution while retaining the incorrect strict boundary. The tests still fail.', promptTokens: 1100, completionTokens: 1400, phase: 'debugging', passRate: 0.4, warning: 'Near-duplicate full rewrite request (high token use).' },
        { prompt: 'Again, rewrite the complete answer and repeat the explanation. Please do not omit any code.', ai: 'Restored the inclusive boundary and verified all tests. Most of the response repeated earlier context.', promptTokens: 900, completionTokens: 1100, phase: 'debugging', passRate: 1, warning: 'Repeated prior context; a narrow boundary question would use fewer tokens.' },
      ],
    },
    {
      n: 2, ch: 2, scores: [24, 4, 30, 0], lang: 'python',
      efficiency: 'Average',
      tokenNotes: 'Used 6,500 of 12,000 tokens. The candidate reached full pre-bug coverage but did not repair the injected boundary regression.',
      strengths: ['The initial approach passed every pre-bug test.'],
      improvements: ['Inspect the injected diff before changing unrelated code.', 'Run the public tests after each debugging edit.'],
      turns: [
        { prompt: 'Use a frequency counter for Top-K Frequent Elements. Return k values and handle ties deterministically.', ai: 'Built a counter and sorted unique values by frequency and value.', promptTokens: 1000, completionTokens: 1200, phase: 'coding', passRate: 0.6 },
        { prompt: 'All public cases pass. Check the hidden tie cases and keep the selection stable.', ai: 'Confirmed the tie ordering and suggested a boundary check for k.', promptTokens: 900, completionTokens: 1200, phase: 'coding', passRate: 1 },
        { prompt: 'The debug run fails. I changed the comparison but the output is still wrong. Identify the exact boundary condition before suggesting a fix.', ai: 'The output still includes the wrong number of values. The strict comparison needs to be inclusive.', promptTokens: 900, completionTokens: 1300, phase: 'debugging', passRate: 0, warning: 'A broad edit was made before checking the changed boundary.' },
      ],
    },
    {
      n: 3, ch: 2, scores: [28, 2, 18, 4], lang: 'python',
      efficiency: 'Poor',
      tokenNotes: 'Used the full 12,000-token budget. The candidate reached the cap during debugging and retained failing tests.',
      strengths: ['The first implementation used a suitable frequency-counting approach.'],
      improvements: ['Use a small prompt that names the failing test and current output.', 'Check the budget meter before asking for another full rewrite.'],
      turns: [
        { prompt: 'Implement Top-K Frequent Elements in Python, with efficient selection and deterministic ties. Include edge cases and complexity.', ai: 'Returned a frequency-map implementation and explained the selection strategy.', promptTokens: 2000, completionTokens: 2000, phase: 'coding', passRate: 0.6 },
        { prompt: 'Review the whole problem and rewrite the full solution with more explanation. Make sure all tests pass.', ai: 'Rewrote the solution. Public tests pass, but hidden frequency ties need checking.', promptTokens: 2000, completionTokens: 2000, phase: 'coding', passRate: 1 },
        { prompt: 'Rewrite the full program again and explain the whole algorithm. The debug tests fail but I do not know which line changed.', ai: 'The budget is exhausted. Inspect the changed comparison in the editor and restore the inclusive boundary.', promptTokens: 2000, completionTokens: 2000, phase: 'debugging', passRate: 0.2, warning: 'This prompt used the remaining token budget; inspect the current diff before requesting another rewrite.' },
      ],
    },
    {
      n: 4, ch: 2, scores: [31, 6, 24, 12], lang: 'python',
      efficiency: 'Good',
      tokenNotes: 'Used 6,300 of 12,000 tokens. Prompt quality improved after the candidate added tie and edge-case requirements.',
      strengths: ['The second prompt clarified tie-breaking and edge cases.', 'The candidate fixed most injected failures.'],
      improvements: ['Validate all hidden cases after the final debugging edit.'],
      turns: [
        { prompt: 'Solve Top-K Frequent Elements in Python using a frequency counter. Return k distinct values.', ai: 'Created a counter-based solution. The first version did not define equal-frequency ordering.', promptTokens: 700, completionTokens: 800, phase: 'coding', passRate: 0.6 },
        { prompt: 'Add deterministic tie-breaking by ascending value and cover negative numbers and k equal to the unique-value count.', ai: 'Added the tie rule and edge cases. All public tests pass.', promptTokens: 800, completionTokens: 800, phase: 'coding', passRate: 1 },
        { prompt: 'The injected change affected the selection boundary. Restore exactly k results and avoid changing the frequency ordering.', ai: 'Restored the boundary and fixed most debug tests. One hidden edge case remains.', promptTokens: 800, completionTokens: 800, phase: 'debugging', passRate: 0.6 },
        { prompt: 'Which remaining edge case could still return too many values when frequencies tie?', ai: 'The final comparison should stop immediately once k values are collected. One tie case still needs a local test.', promptTokens: 800, completionTokens: 800, phase: 'debugging', passRate: 0.8 },
      ],
    },
  ]
  for (const [i, s] of SYNTHETIC.entries()) {
    const sessionId = `00000000-0000-0000-0000-0000000001${String(i).padStart(2, '0')}`
    const candidate = candidates[s.n % candidates.length]
    const challenge = CHALLENGES[s.ch]
    const started = new Date(Date.now() - (i + 2) * 86400000)
    const debugTurnCount = s.turns.filter((turn) => turn.phase === 'debugging').length
    const lastDebugMinute = debugTurnCount ? 10 + (debugTurnCount - 1) * 4 : 0
    const submitted = new Date(started.getTime() + Math.max(12 + i * 4, lastDebugMinute + 2) * 60000)
    const total = s.scores.reduce((a, b) => a + b, 0)
    const tokensUsed = s.turns.reduce((sum, turn) => sum + turn.promptTokens + turn.completionTokens, 0)
    const bugAt = new Date(started.getTime() + 8 * 60000)
    const referenceCode = challenge.reference_solution[s.lang] || ''
    const mutation = challenge.bug_mutations[0]
    const buggyCode = referenceCode.includes(mutation.find)
      ? referenceCode.replace(mutation.find, mutation.replace)
      : referenceCode
    const debugPassed = Math.round((s.scores[3] / 20) * 10)
    const preBugPassed = Math.round((s.scores[2] / 30) * 10)
    const promptCriteria = [
      'Clarity of instructions',
      'Correct problem understanding',
      'Specificity of requirements',
      'Constraints mentioned',
      'Input/output expectations',
      'Edge cases considered',
      'Technical accuracy',
      'Algorithm or optimization requirements',
    ]
    const { error: sessErr } = await sb.from('st_sessions').upsert({
      id: sessionId,
      challenge_id: challenge.id,
      candidate_id: candidate.id,
      language: s.lang,
      status: 'completed',
      phase: 'scored',
      created_at: started.toISOString(),
      started_at: started.toISOString(),
      ends_at: new Date(started.getTime() + challenge.time_limit_minutes * 60000).toISOString(),
      submitted_at: submitted.toISOString(),
      tokens_used: tokensUsed,
      token_budget: challenge.token_budget,
      bug_injected_at: bugAt.toISOString(),
      bug_mutation_applied: { ...mutation, language: s.lang },
      pre_bug_code: referenceCode,
      final_code: debugPassed === 10 ? referenceCode : buggyCode,
      is_synthetic: true,
    }, { onConflict: 'id' })
    if (sessErr) {
      console.warn('Synthetic session notice:', sessErr.message)
      syntheticSessionsRelinked = false
      continue
    }
    const promptRows = []
    let debugIndex = 0
    for (const [turnIndex, turn] of s.turns.entries()) {
      const createdAt = turn.phase === 'debugging'
        ? new Date(started.getTime() + (10 + debugIndex++ * 4) * 60000)
        : new Date(started.getTime() + (2 + turnIndex * 2) * 60000)
      const totalTokens = turn.promptTokens + turn.completionTokens
      promptRows.push({
        id: `00000000-0000-0000-0000-0000000005${i}${turnIndex + 1}`,
        session_id: sessionId,
        turn_index: turnIndex + 1,
        user_prompt: turn.prompt,
        ai_response: turn.ai,
        prompt_tokens: turn.promptTokens,
        completion_tokens: turn.completionTokens,
        total_tokens: totalTokens,
        context_before_tokens: turnIndex === 4 ? 7200 : turnIndex ? promptRows[turnIndex - 1].context_after_tokens : 0,
        context_after_tokens: turnIndex >= 4 ? 1800 : Math.min(6000, (turnIndex + 1) * 650),
        estimated_cost_usd: Number((totalTokens * 0.000002).toFixed(6)),
        warning_flag: Boolean(turn.warning),
        warning_reason: turn.warning ?? null,
        test_pass_rate_after: turn.passRate,
        is_summarized: turnIndex >= 4,
        created_at: createdAt.toISOString(),
      })
    }
    const { error: turnErr } = await sb.from('st_prompt_turns').upsert(promptRows, { onConflict: 'id' })
    if (turnErr) console.warn('Synthetic prompt history notice:', turnErr.message)

    const revisionRows = [
      { code: challenge.starter_code[s.lang] || '', trigger: 'initial' },
      { code: referenceCode, trigger: 'test_run' },
      { code: buggyCode, trigger: 'bug_injection' },
      { code: debugPassed === 10 ? referenceCode : buggyCode, trigger: 'manual' },
    ].map((revision, revisionIndex) => ({
      id: `00000000-0000-0000-0000-0000000006${i}${revisionIndex + 1}`,
      session_id: sessionId,
      revision_index: revisionIndex + 1,
      language: s.lang,
      code: revision.code,
      trigger: revision.trigger,
      created_at: new Date(started.getTime() + [1, 6, 9, 10 + i * 4][revisionIndex] * 60000).toISOString(),
    }))
    const { error: revisionErr } = await sb.from('st_code_revisions').upsert(revisionRows, { onConflict: 'id' })
    if (revisionErr) console.warn('Synthetic code history notice:', revisionErr.message)

    const makeResults = (tests, passedCount, phase) => tests.map((test, testIndex) => ({
      id: test.id,
      input: test.input,
      expected: test.expected,
      actual: testIndex < passedCount ? test.expected : `${phase} synthetic failure`,
      passed: testIndex < passedCount,
      error: null,
      runtime_ms: 1 + testIndex,
    }))
    const publicTests = challenge.public_tests
    const hiddenTests = challenge.hidden_tests
    const hiddenPrePassed = Math.max(0, preBugPassed - publicTests.length)
    const publicPostPassed = Math.min(publicTests.length, debugPassed)
    const hiddenPostPassed = Math.max(0, debugPassed - publicPostPassed)
    const runRows = [
      { scope: 'public', passed_count: publicTests.length, total_count: publicTests.length, results: makeResults(publicTests, publicTests.length, 'pre-bug') },
      { scope: 'hidden_pre_bug', passed_count: hiddenPrePassed, total_count: hiddenTests.length, results: makeResults(hiddenTests, hiddenPrePassed, 'pre-bug hidden') },
      { scope: 'public_bug_injected', passed_count: 0, total_count: publicTests.length, results: makeResults(publicTests, 0, 'bug-injected') },
      { scope: 'public_debugged', passed_count: publicPostPassed, total_count: publicTests.length, results: makeResults(publicTests, publicPostPassed, 'debug public') },
      { scope: 'hidden_post_bug', passed_count: hiddenPostPassed, total_count: hiddenTests.length, results: makeResults(hiddenTests, hiddenPostPassed, 'debug hidden') },
    ].map((run, runIndex) => ({
      id: `00000000-0000-0000-0000-0000000007${i}${runIndex + 1}`,
      session_id: sessionId,
      ...run,
      created_at: new Date(started.getTime() + [6, 7, 9, 11, 12][runIndex] * 60000).toISOString(),
    }))
    const { error: runErr } = await sb.from('st_test_runs').upsert(runRows, { onConflict: 'id' })
    if (runErr) console.warn('Synthetic test history notice:', runErr.message)

    const logRows = [
      { event_type: 'session_created', severity: 'info', payload: { synthetic: true } },
      { event_type: 'bug_injected', severity: 'info', payload: { synthetic: true, mutation } },
      { event_type: 'session_submitted', severity: 'info', payload: { synthetic: true, total_score: total } },
    ].map((log, logIndex) => ({
      id: `00000000-0000-0000-0000-0000000008${i}${logIndex + 1}`,
      session_id: sessionId,
      ...log,
      created_at: (logIndex === 1 ? bugAt : logIndex === 2 ? submitted : started).toISOString(),
    }))
    const { error: logErr } = await sb.from('st_integrity_logs').upsert(logRows, { onConflict: 'id' })
    if (logErr) console.warn('Synthetic integrity history notice:', logErr.message)

    const { error: cardErr } = await sb.from('st_scorecards').upsert({
      id: `00000000-0000-0000-0000-0000000002${String(i).padStart(2, '0')}`,
      session_id: sessionId,
      prompt_quality_score: s.scores[0],
      prompt_quality_reason: `Score ${s.scores[0]}/40. Reason: ${s.strengths[0]} ${s.improvements[0]}`,
      prompt_improvement_score: s.scores[1],
      prompt_improvement_reason: `Score ${s.scores[1]}/10. Reason: ${s.turns.length} prompts were observed; ${s.turns.filter((turn) => turn.warning).length} high-consumption or repetition warning(s) were recorded. ${s.improvements[0]}`,
      test_cases_score: s.scores[2],
      test_cases_reason: `Score ${s.scores[2]}/30. Reason: Passed ${preBugPassed}/10 public and hidden tests on the pre-bug solution.`,
      debug_score: s.scores[3],
      debug_reason: `Score ${s.scores[3]}/20. Reason: Passed ${debugPassed}/10 tests after bug injection. ${s.improvements[s.improvements.length - 1]}`,
      total_score: total,
      prompt_quality_breakdown: promptCriteria.map((criterion) => ({ criterion, score: s.scores[0] / 8, max: 5 })),
      passed: total >= 60,
      token_efficiency_rating: s.efficiency,
      token_efficiency_notes: s.tokenNotes,
      what_went_well: s.strengths,
      areas_of_improvement: s.improvements,
      ai_tips: s.improvements.slice(0, 3),
    }, { onConflict: 'session_id' })
    if (cardErr) console.warn('Synthetic scorecard notice:', cardErr.message)
    else console.log(`✓ Synthetic result seeded: ${candidate.email} (${total}/100)`)

    // Assign all five synthetic journeys to the seeded reviewer (needs the 20261201 migration)
    if (i < SYNTHETIC.length) {
      const { error: raErr } = await sb.from('st_reviewer_assignments').upsert({
        id: `00000000-0000-0000-0000-0000000003${String(i).padStart(2, '0')}`,
        reviewer_id: reviewerId,
        candidate_id: candidate.id,
        session_id: sessionId,
        assigned_by: seededAdminId,
      }, { onConflict: 'reviewer_id,session_id' })
      if (raErr) console.warn('Reviewer assignment notice (run migration 20261201 first):', raErr.message)
    }
  }

  // Remove the two unreachable placeholder candidates created by the previous seed version.
  // Their synthetic sessions are re-linked to the three real demo candidates above first.
  if (syntheticSessionsRelinked) {
    const { error: legacyErr } = await sb.from('st_profiles')
      .delete()
      .in('id', [
        '00000000-0000-0000-0000-000000000006',
        '00000000-0000-0000-0000-000000000007',
      ])
      .in('email', ['sofia.martins@example.com', 'daniel.okafor@example.com'])
    if (legacyErr) console.warn('Legacy demo profile cleanup notice:', legacyErr.message)
  }

  console.log('\nAll seed operations finished successfully!')
}

seed().catch(err => {
  console.error('Seed script error:', err)
  process.exit(1)
})

import uuid
from datetime import datetime, timedelta, timezone
import bcrypt
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import (
    StChallenge,
    StCodeRevision,
    StIntegrityLog,
    StProfile,
    StPromptTurn,
    StScorecard,
    StSession,
    StTestRun,
)

RUBRIC_DEFAULT = {
    "prompt_quality": {
        "max_marks": 40,
        "criteria": [
            "clarity of instructions",
            "correct problem understanding",
            "specificity of requirements",
            "constraints mentioned",
            "input/output expectations",
            "edge cases considered",
            "technical accuracy",
            "algorithm or optimization requirements",
        ],
        "bands": [
            {"min": 36, "max": 40, "label": "Excellent, precise, detailed"},
            {"min": 26, "max": 35, "label": "Good with minor gaps"},
            {"min": 16, "max": 25, "label": "Average, missing important details"},
            {"min": 0, "max": 15, "label": "Vague or incomplete"},
        ],
    },
    "prompt_improvement": {
        "max_marks": 10,
        "bands": [
            {"min": 9, "max": 10, "label": "Excellent"},
            {"min": 6, "max": 8, "label": "Good with some repetition"},
            {"min": 3, "max": 5, "label": "Limited"},
            {"min": 0, "max": 2, "label": "Repeated or ineffective"},
        ],
    },
    "test_cases": {
        "max_marks": 30,
        "bands": [
            {"min": 27, "max": 30, "label": "Nearly all"},
            {"min": 20, "max": 26, "label": "Most"},
            {"min": 10, "max": 19, "label": "Partial"},
            {"min": 0, "max": 9, "label": "Significant failures"},
        ],
    },
    "debug": {
        "max_marks": 20,
        "bands": [
            {"min": 18, "max": 20, "label": "Quick and correct"},
            {"min": 12, "max": 17, "label": "Correct with moderate effort"},
            {"min": 6, "max": 11, "label": "Partial"},
            {"min": 0, "max": 5, "label": "Unable to fix"},
        ],
    },
}

CHALLENGES_SEED = [
    {
        "slug": "two-sum",
        "title": "Two Sum",
        "difficulty": "easy",
        "time_limit_minutes": 30,
        "token_budget": 8000,
        "statement": (
            "Given an array of integers `nums` and an integer `target`, return the indices of the two numbers "
            "such that they add up to `target`. You may assume that each input has exactly one solution, and "
            "you may not use the same element twice. Return the pair of indices in ascending order."
        ),
        "constraints": [
            "2 <= len(nums) <= 10^4",
            "-10^9 <= nums[i] <= 10^9",
            "Target O(n) time complexity using a hash map",
        ],
        "languages": ["python", "javascript"],
        "starter_code": {
            "python": "def solve(nums: list[int], target: int) -> list[int]:\n    # Write your solution here\n    pass\n",
            "javascript": "function solve(nums, target) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n",
        },
        "sample_io": [
            {"input": {"nums": [2, 7, 11, 15], "target": 9}, "output": [0, 1]},
            {"input": {"nums": [3, 2, 4], "target": 6}, "output": [1, 2]},
        ],
        "public_tests": [
            {"id": "pub-1", "input": {"nums": [2, 7, 11, 15], "target": 9}, "expected": [0, 1]},
            {"id": "pub-2", "input": {"nums": [3, 2, 4], "target": 6}, "expected": [1, 2]},
            {"id": "pub-3", "input": {"nums": [3, 3], "target": 6}, "expected": [0, 1]},
            {"id": "pub-4", "input": {"nums": [-1, -2, -3, -4, -5], "target": -8}, "expected": [2, 4]},
            {"id": "pub-5", "input": {"nums": [0, 4, 3, 0], "target": 0}, "expected": [0, 3]},
        ],
        "hidden_tests": [
            {"id": "hid-1", "input": {"nums": [1, 5, 1, 5], "target": 10}, "expected": [1, 3]},
            {"id": "hid-2", "input": {"nums": [-10, 7, 19, 15], "target": 9}, "expected": [0, 2]},
            {"id": "hid-3", "input": {"nums": [1000000000, 2, 1000000000], "target": 2000000000}, "expected": [0, 2]},
            {"id": "hid-4", "input": {"nums": [5, 75, 25], "target": 100}, "expected": [1, 2]},
            {"id": "hid-5", "input": {"nums": [2, 5, 5, 11], "target": 10}, "expected": [1, 2]},
        ],
        "reference_solution": {
            "python": (
                "def solve(nums: list[int], target: int) -> list[int]:\n"
                "    seen = {}\n"
                "    for i, num in enumerate(nums):\n"
                "        need = target - num\n"
                "        if need in seen:\n"
                "            return [seen[need], i]\n"
                "        seen[num] = i\n"
                "    return []\n"
            ),
            "javascript": (
                "function solve(nums, target) {\n"
                "  const seen = new Map();\n"
                "  for (let i = 0; i < nums.length; i++) {\n"
                "    const need = target - nums[i];\n"
                "    if (seen.has(need)) return [seen.get(need), i];\n"
                "    seen.set(nums[i], i);\n"
                "  }\n"
                "  return [];\n"
                "}\n"
                "module.exports = { solve };\n"
            ),
        },
        "bug_mutations": [
            {
                "id": "mut-two-sum-1",
                "description": "Swapped return indices order [i, seen[need]]",
                "find": "return [seen[need], i]",
                "replace": "return [i, seen[need]]",
            },
            {
                "id": "mut-two-sum-2",
                "description": "Off-by-one in complement calculation (target + num)",
                "find": "target - num",
                "replace": "target + num",
            },
        ],
    },
    {
        "slug": "valid-parentheses",
        "title": "Valid Parentheses",
        "difficulty": "easy",
        "time_limit_minutes": 30,
        "token_budget": 8000,
        "statement": (
            "Given a string `s` containing just the characters '(', ')', '{', '}', '[' and ']', "
            "determine if the input string is valid. Open brackets must be closed by the same type of "
            "brackets and in the correct order."
        ),
        "constraints": [
            "1 <= len(s) <= 10^4",
            "s consists only of parentheses characters '()[]{}'",
        ],
        "languages": ["python", "javascript"],
        "starter_code": {
            "python": "def solve(s: str) -> bool:\n    # Write your solution here\n    pass\n",
            "javascript": "function solve(s) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n",
        },
        "sample_io": [
            {"input": {"s": "()[]{}"}, "output": True},
            {"input": {"s": "(]"}, "output": False},
        ],
        "public_tests": [
            {"id": "pub-1", "input": {"s": "()"}, "expected": True},
            {"id": "pub-2", "input": {"s": "()[]{}"}, "expected": True},
            {"id": "pub-3", "input": {"s": "(]"}, "expected": False},
            {"id": "pub-4", "input": {"s": "([)]"}, "expected": False},
            {"id": "pub-5", "input": {"s": "{[]}"}, "expected": True},
        ],
        "hidden_tests": [
            {"id": "hid-1", "input": {"s": ""}, "expected": True},
            {"id": "hid-2", "input": {"s": "((("}, "expected": False},
            {"id": "hid-3", "input": {"s": ")))"}, "expected": False},
            {"id": "hid-4", "input": {"s": "(([]){})"}, "expected": True},
            {"id": "hid-5", "input": {"s": "[({(())}[()])]"}, "expected": True},
        ],
        "reference_solution": {
            "python": (
                "def solve(s: str) -> bool:\n"
                "    pairs = {')': '(', ']': '[', '}': '{'}\n"
                "    stack = []\n"
                "    for ch in s:\n"
                "        if ch in pairs:\n"
                "            if not stack or stack[-1] != pairs[ch]:\n"
                "                return False\n"
                "            stack.pop()\n"
                "        else:\n"
                "            stack.append(ch)\n"
                "    return len(stack) == 0\n"
            ),
            "javascript": (
                "function solve(s) {\n"
                "  const pairs = { ')': '(', ']': '[', '}': '{' };\n"
                "  const stack = [];\n"
                "  for (const ch of s) {\n"
                "    if (pairs[ch]) {\n"
                "      if (!stack.length || stack[stack.length - 1] !== pairs[ch]) return false;\n"
                "      stack.pop();\n"
                "    } else {\n"
                "      stack.push(ch);\n"
                "    }\n"
                "  }\n"
                "  return stack.length === 0;\n"
                "}\n"
                "module.exports = { solve };\n"
            ),
        },
        "bug_mutations": [
            {
                "id": "mut-vp-1",
                "description": "Always returns True even when unclosed brackets remain on stack",
                "find": "return len(stack) == 0",
                "replace": "return True",
            }
        ],
    },
    {
        "slug": "top-k-frequent-elements",
        "title": "Top-K Frequent Elements",
        "difficulty": "medium",
        "time_limit_minutes": 30,
        "token_budget": 12000,
        "statement": (
            "Given an integer array `nums` and an integer `k`, return the `k` most frequent elements. "
            "To ensure deterministic test comparison, return the `k` elements sorted in ascending order "
            "when frequencies tie, or ordered by highest frequency descending (and ascending value on tie)."
        ),
        "constraints": [
            "1 <= len(nums) <= 10^5",
            "1 <= k <= number of unique elements",
            "Time complexity must be better than O(n log n), e.g., bucket sort O(n) or heap O(n log k)",
        ],
        "languages": ["python", "javascript"],
        "starter_code": {
            "python": "def solve(nums: list[int], k: int) -> list[int]:\n    # Write your solution here\n    pass\n",
            "javascript": "function solve(nums, k) {\n  // Write your solution here\n}\nmodule.exports = { solve };\n",
        },
        "sample_io": [
            {"input": {"nums": [1, 1, 1, 2, 2, 3], "k": 2}, "output": [1, 2]},
            {"input": {"nums": [1], "k": 1}, "output": [1]},
        ],
        "public_tests": [
            {"id": "pub-1", "input": {"nums": [1, 1, 1, 2, 2, 3], "k": 2}, "expected": [1, 2]},
            {"id": "pub-2", "input": {"nums": [1], "k": 1}, "expected": [1]},
            {"id": "pub-3", "input": {"nums": [4, 1, -1, 2, -1, 2, 3], "k": 2}, "expected": [-1, 2]},
            {"id": "pub-4", "input": {"nums": [5, 5, 5, 6, 6, 7], "k": 1}, "expected": [5]},
            {"id": "pub-5", "input": {"nums": [1, 2, 3, 1, 2, 1], "k": 3}, "expected": [1, 2, 3]},
        ],
        "hidden_tests": [
            {"id": "hid-1", "input": {"nums": [-5, -5, -5, -1, -1, 0], "k": 2}, "expected": [-5, -1]},
            {"id": "hid-2", "input": {"nums": [10, 20, 10, 30, 20, 10], "k": 2}, "expected": [10, 20]},
            {"id": "hid-3", "input": {"nums": [7, 7, 8, 8, 9], "k": 2}, "expected": [7, 8]},
            {"id": "hid-4", "input": {"nums": [100, 100, 200, 300, 300, 300], "k": 2}, "expected": [300, 100]},
            {"id": "hid-5", "input": {"nums": [9, 9, 9, 9], "k": 1}, "expected": [9]},
        ],
        "reference_solution": {
            "python": (
                "from collections import Counter\n\n"
                "def solve(nums: list[int], k: int) -> list[int]:\n"
                "    counts = Counter(nums)\n"
                "    buckets = [[] for _ in range(len(nums) + 1)]\n"
                "    for val, freq in counts.items():\n"
                "        buckets[freq].append(val)\n"
                "    res = []\n"
                "    for freq in range(len(buckets) - 1, 0, -1):\n"
                "        for val in sorted(buckets[freq]):\n"
                "            res.append(val)\n"
                "            if len(res) >= k:\n"
                "                return res\n"
                "    return res\n"
            ),
            "javascript": (
                "function solve(nums, k) {\n"
                "  const counts = new Map();\n"
                "  for (const n of nums) counts.set(n, (counts.get(n) || 0) + 1);\n"
                "  return Array.from(counts.entries())\n"
                "    .sort((a, b) => b[1] - a[1] || a[0] - b[0])\n"
                "    .slice(0, k)\n"
                "    .map((e) => e[0]);\n"
                "}\n"
                "module.exports = { solve };\n"
            ),
        },
        "bug_mutations": [
            {
                "id": "mut-topk-1",
                "description": "Off-by-one slice/termination returning k-1 or wrong threshold (>= replaced with >)",
                "find": "if len(res) >= k:",
                "replace": "if len(res) > k:",
            }
        ],
    },
    {
        "slug": "lru-cache",
        "title": "LRU Cache",
        "difficulty": "hard",
        "time_limit_minutes": 40,
        "token_budget": 17000,
        "statement": (
            "Implement an LRU Cache class or `solve(operations, args)` function that processes a sequence of "
            "`LRUCache(capacity)`, `get(key)`, and `put(key, value)` operations in O(1) average time per operation "
            "and returns the list of outputs (`null`/`None` for constructor and `put`, integer or `-1` for `get`)."
        ),
        "constraints": [
            "1 <= capacity <= 3000",
            "0 <= key <= 10^4",
            "O(1) average time for get and put",
        ],
        "languages": ["python"],
        "starter_code": {
            "python": (
                "def solve(operations: list[str], args: list[list[int]]) -> list:\n"
                "    # Implement LRUCache and process operations\n"
                "    pass\n"
            )
        },
        "sample_io": [
            {
                "input": {
                    "operations": ["LRUCache", "put", "put", "get", "put", "get"],
                    "args": [[2], [1, 1], [2, 2], [1], [3, 3], [2]],
                },
                "output": [None, None, None, 1, None, -1],
            }
        ],
        "public_tests": [
            {
                "id": "pub-1",
                "input": {
                    "operations": ["LRUCache", "put", "put", "get", "put", "get", "put", "get", "get", "get"],
                    "args": [[2], [1, 1], [2, 2], [1], [3, 3], [2], [4, 4], [1], [3], [4]],
                },
                "expected": [None, None, None, 1, None, -1, None, -1, 3, 4],
            },
            {
                "id": "pub-2",
                "input": {"operations": ["LRUCache", "get"], "args": [[1], [5]]},
                "expected": [None, -1],
            },
            {
                "id": "pub-3",
                "input": {"operations": ["LRUCache", "put", "put", "get"], "args": [[1], [2, 1], [2, 2], [2]]},
                "expected": [None, None, None, 2],
            },
            {
                "id": "pub-4",
                "input": {"operations": ["LRUCache", "put", "put", "get", "get"], "args": [[2], [2, 1], [1, 1], [2], [1]]},
                "expected": [None, None, None, 1, 1],
            },
            {
                "id": "pub-5",
                "input": {
                    "operations": ["LRUCache", "put", "put", "get", "put", "get"],
                    "args": [[2], [1, 10], [2, 20], [1], [3, 30], [2]],
                },
                "expected": [None, None, None, 10, None, -1],
            },
        ],
        "hidden_tests": [
            {
                "id": "hid-1",
                "input": {
                    "operations": ["LRUCache", "put", "put", "put", "get", "get"],
                    "args": [[2], [1, 1], [2, 2], [3, 3], [1], [2]],
                },
                "expected": [None, None, None, None, -1, 2],
            },
            {
                "id": "hid-2",
                "input": {
                    "operations": ["LRUCache", "put", "get", "put", "get", "get"],
                    "args": [[1], [2, 1], [2], [3, 2], [2], [3]],
                },
                "expected": [None, None, 1, None, -1, 2],
            },
            {
                "id": "hid-3",
                "input": {
                    "operations": ["LRUCache", "put", "put", "put", "put", "get", "get"],
                    "args": [[2], [2, 1], [1, 1], [2, 3], [4, 1], [1], [2]],
                },
                "expected": [None, None, None, None, None, -1, 3],
            },
            {
                "id": "hid-4",
                "input": {
                    "operations": ["LRUCache", "put", "get"],
                    "args": [[3], [7, 77], [7]],
                },
                "expected": [None, None, 77],
            },
            {
                "id": "hid-5",
                "input": {
                    "operations": ["LRUCache", "put", "put", "get", "put", "get"],
                    "args": [[2], [1, 0], [2, 0], [1], [3, 0], [1]],
                },
                "expected": [None, None, None, 0, None, 0],
            },
        ],
        "reference_solution": {
            "python": (
                "from collections import OrderedDict\n\n"
                "class LRUCache:\n"
                "    def __init__(self, capacity: int):\n"
                "        self.cap = capacity\n"
                "        self.cache = OrderedDict()\n\n"
                "    def get(self, key: int) -> int:\n"
                "        if key not in self.cache:\n"
                "            return -1\n"
                "        self.cache.move_to_end(key)\n"
                "        return self.cache[key]\n\n"
                "    def put(self, key: int, value: int) -> None:\n"
                "        if key in self.cache:\n"
                "            self.cache.move_to_end(key)\n"
                "        self.cache[key] = value\n"
                "        if len(self.cache) > self.cap:\n"
                "            self.cache.popitem(last=False)\n\n"
                "def solve(operations: list[str], args: list[list[int]]) -> list:\n"
                "    out = []\n"
                "    obj = None\n"
                "    for op, arg in zip(operations, args):\n"
                "        if op == 'LRUCache':\n"
                "            obj = LRUCache(arg[0])\n"
                "            out.append(None)\n"
                "        elif op == 'get':\n"
                "            out.append(obj.get(arg[0]))\n"
                "        elif op == 'put':\n"
                "            obj.put(arg[0], arg[1])\n"
                "            out.append(None)\n"
                "    return out\n"
            )
        },
        "bug_mutations": [
            {
                "id": "mut-lru-1",
                "description": "Pops most-recently-used item instead of least-recently-used (last=True)",
                "find": "self.cache.popitem(last=False)",
                "replace": "self.cache.popitem(last=True)",
            }
        ],
    },
]

SYNTHETIC_CANDIDATES = [
    {
        "email": "aarav.sharma@demo.skilltest.dev",
        "first_name": "Aarav",
        "last_name": "Sharma",
        "archetype": "efficient_and_correct",
        "challenge_slug": "top-k-frequent-elements",
        "tokens_used": 2840,
        "token_budget": 12000,
        "prompt_quality": 38,
        "prompt_improvement": 9,
        "test_cases": 30,
        "debug": 19,
        "efficiency": "Excellent",
        "proctor_flags": 0,
        "prompts": [
            ("Implement O(n) bucket sort in Python for Top-K Frequent Elements. Handle negative numbers and tie-break ascending.", 940, False, None, 0.8),
            ("Fix tie-breaking when multiple elements share a bucket by sorting each bucket before collecting k items.", 980, False, None, 1.0),
            ("After bug injection, why did len(res) > k return extra or wrong items? Point out the boundary condition.", 920, False, None, 1.0),
        ],
        "tips": [
            "Keep scoping prompts to single-function diffs as you did in turn 2.",
            "Include edge-case assertions (like k == unique count) in your first prompt to reach 100% in one turn.",
        ],
    },
    {
        "email": "maya.patel@demo.skilltest.dev",
        "first_name": "Maya",
        "last_name": "Patel",
        "archetype": "correct_but_wasteful",
        "challenge_slug": "top-k-frequent-elements",
        "tokens_used": 10650,
        "token_budget": 12000,
        "prompt_quality": 27,
        "prompt_improvement": 6,
        "test_cases": 30,
        "debug": 15,
        "efficiency": "Poor",
        "proctor_flags": 1,
        "prompts": [
            ("Solve Top-K Frequent Elements in Python.", 2100, False, None, 0.4),
            ("Solve Top-K Frequent Elements in Python correctly.", 2650, True, "Repeated previous request with superficial rewording", 0.4),
            ("Here is the full problem again: Given an integer array nums and k... please rewrite everything.", 3400, True, "You re-pasted the problem statement, 640 tokens", 1.0),
            ("Find the bug in my code and explain every line.", 2500, False, None, 1.0),
        ],
        "tips": [
            "Avoid re-pasting the problem statement; it is already cached in the system context.",
            "Reference the failing test case ID instead of asking for a full rewrite.",
        ],
    },
    {
        "email": "rohan.verma@demo.skilltest.dev",
        "first_name": "Rohan",
        "last_name": "Verma",
        "archetype": "failed_debug_phase",
        "challenge_slug": "top-k-frequent-elements",
        "tokens_used": 6400,
        "token_budget": 12000,
        "prompt_quality": 24,
        "prompt_improvement": 5,
        "test_cases": 27,
        "debug": 4,
        "efficiency": "Average",
        "proctor_flags": 2,
        "prompts": [
            ("Write Python code for Top-K Frequent Elements using Counter.", 1600, False, None, 1.0),
            ("Tests failed after bug injection. Fix it.", 2400, False, None, 0.4),
            ("Still failing test pub-1 and pub-2, try another approach.", 2400, True, "Ignored off-by-one boundary hint in len(res)", 0.4),
        ],
        "tips": [
            "Inspect the exact expected vs actual diff in the test runner before prompting.",
            "Ask targeted questions about loop termination conditions during debugging.",
        ],
    },
    {
        "email": "elena.rostova@demo.skilltest.dev",
        "first_name": "Elena",
        "last_name": "Rostova",
        "archetype": "exhausted_token_budget",
        "challenge_slug": "two-sum",
        "tokens_used": 8000,
        "token_budget": 8000,
        "prompt_quality": 14,
        "prompt_improvement": 2,
        "test_cases": 18,
        "debug": 0,
        "efficiency": "Poor",
        "proctor_flags": 3,
        "prompts": [
            ("Solve Two Sum", 2000, False, None, 0.2),
            ("Solve Two Sum properly", 2000, True, "Semantic duplication above threshold (0.91)", 0.2),
            ("Please solve Two Sum", 2000, True, "Semantic duplication above threshold (0.94)", 0.4),
            ("Fix all errors in Two Sum", 2000, True, "Budget exhausted after repeated vague prompts", 0.6),
        ],
        "tips": [
            "Specify data structures (hash map) and constraints upfront rather than repeating short prompts.",
            "Use the editor directly for small syntax fixes to preserve token budget.",
        ],
    },
    {
        "email": "liam.oconnor@demo.skilltest.dev",
        "first_name": "Liam",
        "last_name": "O'Connor",
        "archetype": "average",
        "challenge_slug": "valid-parentheses",
        "tokens_used": 4300,
        "token_budget": 8000,
        "prompt_quality": 26,
        "prompt_improvement": 7,
        "test_cases": 24,
        "debug": 14,
        "efficiency": "Good",
        "proctor_flags": 1,
        "prompts": [
            ("Write a stack-based Python function solve(s) for Valid Parentheses.", 1400, False, None, 0.8),
            ("Handle empty string and unmatched closing brackets safely.", 1500, False, None, 1.0),
            ("Check why unclosed opening brackets are returning True after bug injection.", 1400, False, None, 1.0),
        ],
        "tips": [
            "Include edge cases like empty strings and single-character inputs in your initial prompt.",
            "Verify stack emptiness at return time when reviewing generated code.",
        ],
    },
]


def _hash_pw(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


# Pre-configured accounts with password authentication
PRECONFIGURED_ACCOUNTS = [
    # Candidates
    {
        "email": "sjlakshan2004@gmail.com",
        "role": "candidate",
        "first_name": "Lakshan",
        "last_name": "SJ",
        "password": "Lakshan,098",
    },
    {
        "email": "sjlakshan107@gmail.com",
        "role": "candidate",
        "first_name": "Lakshan",
        "last_name": "107",
        "password": "Lakshan,098",
    },
    {
        "email": "sjlakshan04@gmail.com",
        "role": "candidate",
        "first_name": "Lakshan",
        "last_name": "04",
        "password": "Lakshan,098",
    },
    # Reviewer
    {
        "email": "flamefinder003@gmail.com",
        "role": "reviewer",
        "first_name": "Flame",
        "last_name": "Finder",
        "password": "Flamefinder,098",
    },
    # Admin
    {
        "email": "skilltest01@gmail.com",
        "role": "admin",
        "first_name": "SkillTest",
        "last_name": "Admin",
        "password": "Skilltest,098",
    },
]


def run_seed(db: Session) -> dict:
    settings = get_settings()
    admin_email = (settings.ADMIN_EMAIL or "admin@skilltest.local").strip().lower()

    admin = db.query(StProfile).filter(StProfile.email == admin_email).first()
    if not admin:
        admin = StProfile(
            id=uuid.uuid4(),
            email=admin_email,
            role="admin",
            first_name="System",
            last_name="Admin",
            skills=["Python", "System Design"],
            onboarded=True,
            active=True,
            email_verified=True,
        )
        db.add(admin)
        db.flush()

    # Seed pre-configured accounts with passwords
    preconfigured_count = 0
    for acct in PRECONFIGURED_ACCOUNTS:
        existing = db.query(StProfile).filter(StProfile.email == acct["email"]).first()
        if existing:
            # Update password if not set yet
            if not existing.password_hash:
                existing.password_hash = _hash_pw(acct["password"])
                existing.email_verified = True
                preconfigured_count += 1
            continue
        profile = StProfile(
            id=uuid.uuid4(),
            email=acct["email"],
            role=acct["role"],
            first_name=acct["first_name"],
            last_name=acct["last_name"],
            password_hash=_hash_pw(acct["password"]),
            phone="",
            skills=["Python", "Algorithms"] if acct["role"] == "candidate" else ["Python", "System Design"],
            onboarded=True,
            active=True,
            email_verified=True,
        )
        db.add(profile)
        db.flush()
        preconfigured_count += 1
        # Also set as admin if this is the admin account
        if acct["role"] == "admin":
            admin = profile

    challenges_by_slug: dict[str, StChallenge] = {}
    for ch_data in CHALLENGES_SEED:
        ch = db.query(StChallenge).filter(StChallenge.slug == ch_data["slug"]).first()
        if not ch:
            ch = StChallenge(
                id=uuid.uuid4(),
                slug=ch_data["slug"],
                title=ch_data["title"],
                difficulty=ch_data["difficulty"],
                statement=ch_data["statement"],
                constraints=ch_data["constraints"],
                languages=ch_data["languages"],
                starter_code=ch_data["starter_code"],
                sample_io=ch_data["sample_io"],
                public_tests=ch_data["public_tests"],
                hidden_tests=ch_data["hidden_tests"],
                reference_solution=ch_data["reference_solution"],
                bug_mutations=ch_data["bug_mutations"],
                time_limit_minutes=ch_data["time_limit_minutes"],
                token_budget=ch_data["token_budget"],
                rubric=RUBRIC_DEFAULT,
                created_by=admin.id,
            )
            db.add(ch)
            db.flush()
        challenges_by_slug[ch_data["slug"]] = ch

    now = datetime.now(timezone.utc)
    seeded_candidates = 0

    for idx, cand in enumerate(SYNTHETIC_CANDIDATES):
        profile = db.query(StProfile).filter(StProfile.email == cand["email"]).first()
        if not profile:
            profile = StProfile(
                id=uuid.uuid4(),
                email=cand["email"],
                role="candidate",
                first_name=cand["first_name"],
                last_name=cand["last_name"],
                phone=f"+1-555-010{idx}",
                skills=["Python", "Algorithms", "Data Structures"],
                onboarded=True,
                active=True,
                email_verified=True,
            )
            db.add(profile)
            db.flush()

        existing_session = (
            db.query(StSession)
            .filter(StSession.candidate_id == profile.id, StSession.is_synthetic.is_(True))
            .first()
        )
        if existing_session:
            continue

        seeded_candidates += 1
        ch = challenges_by_slug[cand["challenge_slug"]]
        started = now - timedelta(hours=idx + 2)
        submitted = started + timedelta(minutes=18 + idx * 2)

        session = StSession(
            id=uuid.uuid4(),
            challenge_id=ch.id,
            candidate_id=profile.id,
            language="python",
            status="completed",
            phase="scored",
            started_at=started,
            ends_at=started + timedelta(minutes=ch.time_limit_minutes),
            submitted_at=submitted,
            tokens_used=cand["tokens_used"],
            token_budget=cand["token_budget"],
            bug_injected_at=started + timedelta(minutes=11),
            pre_bug_code=ch.reference_solution.get("python", ""),
            final_code=ch.reference_solution.get("python", ""),
            is_synthetic=True,
        )
        db.add(session)
        db.flush()

        for t_idx, (prompt_txt, tok, warn_flag, warn_reason, pass_rate) in enumerate(cand["prompts"], start=1):
            p_tok = int(tok * 0.4)
            c_tok = tok - p_tok
            turn = StPromptTurn(
                id=uuid.uuid4(),
                session_id=session.id,
                turn_index=t_idx,
                user_prompt=prompt_txt,
                ai_response=f"Generated solution step {t_idx} for {ch.title}.",
                prompt_tokens=p_tok,
                completion_tokens=c_tok,
                total_tokens=tok,
                context_before_tokens=tok + 420,
                context_after_tokens=tok,
                estimated_cost_usd=round(tok * 0.0000015, 6),
                warning_flag=warn_flag,
                warning_reason=warn_reason,
                test_pass_rate_after=pass_rate,
                is_summarized=t_idx > 4,
            )
            db.add(turn)

        db.add(
            StCodeRevision(
                id=uuid.uuid4(),
                session_id=session.id,
                revision_index=1,
                language="python",
                code=ch.reference_solution.get("python", ""),
                trigger="ai",
            )
        )
        db.add(
            StTestRun(
                id=uuid.uuid4(),
                session_id=session.id,
                scope="public",
                passed_count=5 if cand["test_cases"] >= 27 else 3,
                total_count=5,
                results=[],
            )
        )

        for f_idx in range(cand["proctor_flags"]):
            db.add(
                StIntegrityLog(
                    id=uuid.uuid4(),
                    session_id=session.id,
                    event_type="tab_switch" if f_idx % 2 == 0 else "gaze_away",
                    severity="low" if f_idx == 0 else "medium",
                    payload={"synthetic": True, "occurrence": f_idx + 1},
                )
            )

        total = cand["prompt_quality"] + cand["prompt_improvement"] + cand["test_cases"] + cand["debug"]
        passed = total >= settings.PASS_THRESHOLD

        scorecard = StScorecard(
            id=uuid.uuid4(),
            session_id=session.id,
            prompt_quality_score=cand["prompt_quality"],
            prompt_quality_reason=(
                f"Score {cand['prompt_quality']}/40. Reason: "
                f"Evaluated clarity, constraints, I/O expectations, and edge-case coverage ({cand['archetype'].replace('_', ' ')})."
            ),
            prompt_quality_breakdown=[
                {"criterion": "Clarity & specificity", "score": round(cand["prompt_quality"] * 0.5, 1), "max": 20},
                {"criterion": "Constraints & edge cases", "score": round(cand["prompt_quality"] * 0.5, 1), "max": 20},
            ],
            prompt_improvement_score=cand["prompt_improvement"],
            prompt_improvement_reason=(
                f"Score {cand['prompt_improvement']}/10. Reason: "
                "Measured iterative refinement, new constraints added, and duplication penalties."
            ),
            test_cases_score=cand["test_cases"],
            test_cases_reason=(
                f"Score {cand['test_cases']}/30. Reason: "
                "Combined public and hidden test pass rate on the pre-bug accepted solution."
            ),
            debug_score=cand["debug"],
            debug_reason=(
                f"Score {cand['debug']}/20. Reason: "
                "Post-bug-injection fix accuracy and debugging token efficiency."
            ),
            total_score=total,
            passed=passed,
            token_efficiency_rating=cand["efficiency"],
            token_efficiency_notes=f"Used {cand['tokens_used']} of {cand['token_budget']} tokens across {len(cand['prompts'])} prompts.",
            what_went_well=[
                f"Completed {len(cand['prompts'])} structured AI turns in {ch.title}.",
                "Maintained working code revisions in the editor.",
            ],
            areas_of_improvement=[
                "Reduce redundant context and specify edge cases earlier." if cand["efficiency"] != "Excellent" else "Continue concise constraint-first prompting.",
            ],
            ai_tips=cand["tips"],
        )
        db.add(scorecard)

    db.commit()
    return {
        "admin_email": admin_email,
        "challenges_count": len(challenges_by_slug),
        "synthetic_candidates_seeded": seeded_candidates,
        "preconfigured_accounts_seeded": preconfigured_count,
    }

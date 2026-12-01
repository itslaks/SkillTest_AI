from __future__ import annotations

import json
import re
from typing import Any

from app.core.config import get_settings
from app.db.models import StChallenge, StPromptTurn, StSession
from app.services.llm_provider import get_llm_provider
from app.services.token_optimizer import jaccard_similarity

CRITERIA_LIST = [
    "clarity of instructions",
    "correct problem understanding",
    "specificity of requirements",
    "constraints mentioned",
    "input/output expectations",
    "edge cases considered",
    "technical accuracy",
    "algorithm or optimization requirements",
]


def _heuristic_prompt_quality(turns: list[StPromptTurn], challenge: StChallenge) -> tuple[float, list[dict], list[str]]:
    if not turns:
        breakdown = [{"criterion": c, "score": 0.0, "max": 5.0} for c in CRITERIA_LIST]
        return 0.0, breakdown, ["No AI prompts were submitted (-40)."]

    combined = " ".join(t.user_prompt for t in turns).lower()
    word_count = len(re.findall(r"\w+", combined))
    deductions: list[str] = []

    has_complexity = any(k in combined for k in ["o(", "complexity", "time", "space", "heap", "bucket", "hash", "stack"])
    has_constraints = any(k in combined for k in ["constraint", "negative", "empty", "tie", "duplicate", "bound", "edge"])
    has_io = any(k in combined for k in ["return", "input", "output", "list", "array", "index", "indices", "bool"])
    has_algo = any(k in combined for k in ["sort", "map", "dict", "counter", "ordered", "algorithm", "two pointer"])

    scores = {
        "clarity of instructions": 4.5 if word_count >= 18 else 2.5,
        "correct problem understanding": 4.5 if any(w in combined for w in challenge.title.lower().split()) or word_count >= 12 else 2.5,
        "specificity of requirements": 4.5 if word_count >= 25 else 2.5,
        "constraints mentioned": 4.5 if has_constraints else 2.0,
        "input/output expectations": 4.5 if has_io else 2.0,
        "edge cases considered": 4.5 if has_constraints else 2.0,
        "technical accuracy": 4.5 if has_algo else 2.5,
        "algorithm or optimization requirements": 4.5 if has_complexity else 2.0,
    }

    if not has_constraints:
        deductions.append("Missing explicit edge cases or constraints (-5.0)")
    if not has_complexity:
        deductions.append("Did not specify time/space complexity requirements (-2.5)")
    if word_count < 18:
        deductions.append("Prompts were overly brief/vague (-4.0)")

    warn_count = sum(1 for t in turns if t.warning_flag)
    if warn_count:
        penalty = min(6.0, warn_count * 2.0)
        deductions.append(f"{warn_count} redundant/high-consumption prompt warning(s) (-{penalty:.1f})")
        scores["clarity of instructions"] = max(1.0, scores["clarity of instructions"] - penalty * 0.5)
        scores["specificity of requirements"] = max(1.0, scores["specificity of requirements"] - penalty * 0.5)

    breakdown = [{"criterion": c, "score": round(scores[c], 1), "max": 5.0} for c in CRITERIA_LIST]
    total = round(min(40.0, max(0.0, sum(scores.values()))), 1)
    return total, breakdown, deductions


def _score_prompt_improvement(turns: list[StPromptTurn]) -> tuple[float, str]:
    settings = get_settings()
    if len(turns) <= 1:
        if len(turns) == 1 and (turns[0].test_pass_rate_after or 0) >= 1.0:
            return 9.0, "Score 9/10. Reason: Solved public tests on first structured prompt with zero repetition."
        return 4.0, "Score 4/10. Reason: Single prompt submitted without iterative refinement (-6.0)."

    score = 8.0
    notes: list[str] = []
    deductions: list[str] = []

    dup_count = 0
    for i in range(1, len(turns)):
        sim = jaccard_similarity(turns[i].user_prompt, turns[i - 1].user_prompt)
        if sim >= settings.SIMILARITY_THRESHOLD:
            dup_count += 1

    if dup_count > 0:
        pen = min(5.0, dup_count * 2.5)
        score -= pen
        deductions.append(f"{dup_count} repeated/near-duplicate prompt(s) above similarity threshold (-{pen:.1f})")

    rates = [t.test_pass_rate_after for t in turns if t.test_pass_rate_after is not None]
    if len(rates) >= 2 and rates[-1] > rates[0]:
        score = min(10.0, score + 1.5)
        notes.append(f"Pass rate improved from {int(rates[0]*100)}% to {int(rates[-1]*100)}% across turns")
    elif len(rates) >= 2 and rates[-1] <= rates[0] and rates[-1] < 1.0:
        score -= 1.5
        deductions.append("Successive prompts did not improve test pass rate (-1.5)")

    score = round(max(0.0, min(10.0, score)), 1)
    reason_parts = notes + deductions
    if not reason_parts:
        reason_parts.append("Consistent iterative refinement across turns.")
    return score, f"Score {score}/10. Reason: " + "; ".join(reason_parts)


async def score_session(
    session: StSession,
    challenge: StChallenge,
    turns: list[StPromptTurn],
    pre_bug_passed: int,
    pre_bug_total: int,
    post_bug_passed: int,
    post_bug_total: int,
) -> dict[str, Any]:
    settings = get_settings()

    # 4.1 Prompt Quality (40)
    pq_score, pq_breakdown, pq_deductions = _heuristic_prompt_quality(turns, challenge)
    pq_reason = f"Score {pq_score}/40. Reason: " + (
        "; ".join(pq_deductions) if pq_deductions else "Strong clarity, constraints, I/O expectations, and technical precision."
    )

    # 4.2 Prompt Improvement (10)
    pi_score, pi_reason = _score_prompt_improvement(turns)

    # 4.3 Test Cases (30)
    pre_ratio = (pre_bug_passed / pre_bug_total) if pre_bug_total > 0 else 0.0
    post_ratio = (post_bug_passed / post_bug_total) if post_bug_total > 0 else pre_ratio
    tc_ratio = min(pre_ratio, post_ratio) if post_bug_total > 0 else pre_ratio
    tc_score = round(tc_ratio * 30.0, 1)
    final_passed = post_bug_passed if post_bug_total > 0 else pre_bug_passed
    final_total = post_bug_total if post_bug_total > 0 else pre_bug_total
    tc_missed = max(0, final_total - final_passed)
    tc_reason = (
        f"Score {tc_score}/30. Reason: Passed {final_passed}/{final_total} public+hidden tests on final submitted solution."
        + (f" Failed {tc_missed} test case(s) (-{round(30.0 - tc_score, 1)})." if tc_missed > 0 else " Full edge-case coverage.")
    )

    # 4.4 Debug Test Cases (20)
    dbg_ratio = (post_bug_passed / post_bug_total) if post_bug_total > 0 else 0.0
    dbg_score = round(dbg_ratio * 20.0, 1) if session.bug_injected_at else 0.0
    debug_tokens = sum(
        t.total_tokens
        for t in turns
        if session.bug_injected_at and t.created_at >= session.bug_injected_at
    )
    debug_pct = (debug_tokens / session.token_budget * 100) if session.token_budget > 0 else 0.0
    dbg_notes = (
        [f"Passed {post_bug_passed}/{post_bug_total} tests after bug injection"]
        if session.bug_injected_at
        else ["The debugging stage was never reached because not all test cases passed, so no bug was introduced (-20.0)"]
    )
    if session.bug_injected_at and debug_pct > settings.DEBUG_TOKEN_PENALTY_PERCENT:
        dbg_score = max(0.0, round(dbg_score - 2.0, 1))
        dbg_notes.append(
            f"Debug tokens ({debug_tokens}, {debug_pct:.0f}% of budget) exceeded {settings.DEBUG_TOKEN_PENALTY_PERCENT}% (-2.0)"
        )
    dbg_reason = f"Score {dbg_score}/20. Reason: " + "; ".join(dbg_notes) + "."

    total_score = round(pq_score + pi_score + tc_score + dbg_score, 1)
    min_threshold = max(70, settings.PASS_THRESHOLD)
    pre_ok = pre_bug_total > 0 and pre_ratio >= 0.6 and (pre_bug_total == 1 or pre_bug_passed > 1)
    post_ok = True if post_bug_total <= 0 else (post_ratio >= 0.6 and (post_bug_total == 1 or post_bug_passed > 1))
    passed = total_score >= min_threshold and pre_ok and post_ok

    # 4.5 Token Efficiency (informational)
    budget_pct = (session.tokens_used / session.token_budget * 100) if session.token_budget > 0 else 0.0
    warn_count = sum(1 for t in turns if t.warning_flag)
    if budget_pct <= 40 and warn_count == 0 and tc_ratio >= 0.9:
        eff_rating = "Excellent"
    elif budget_pct <= 65 and warn_count <= 1:
        eff_rating = "Good"
    elif budget_pct <= 90:
        eff_rating = "Average"
    else:
        eff_rating = "Poor"

    eff_notes = (
        f"Used {session.tokens_used:,} of {session.token_budget:,} tokens ({budget_pct:.0f}%) "
        f"across {len(turns)} prompt(s) with {warn_count} efficiency warning(s)."
    )

    # Personalized AI Tips + LLM Judge refinement when available
    ai_tips = [
        f"In {challenge.title}, you used {len(turns)} turn(s) totaling {session.tokens_used:,} tokens; keep each prompt scoped to one failing test or constraint.",
        (
            "Avoid repeating or re-pasting context; reference your current diff directly."
            if warn_count > 0
            else "Continue pairing concise complexity constraints with explicit edge cases on turn 1."
        ),
    ]

    provider = get_llm_provider("judge")
    if provider is not None and turns:
        try:
            judge_prompt = (
                f"Challenge: {challenge.title}\n"
                f"Candidate turns: {json.dumps([{'turn': t.turn_index, 'prompt': t.user_prompt, 'tokens': t.total_tokens, 'warning': t.warning_reason} for t in turns])}\n"
                f"Scores: PQ={pq_score}/40, PI={pi_score}/10, TC={tc_score}/30, Debug={dbg_score}/20.\n"
                "Return JSON only with keys: 'ai_tips' (list of 3 short personalized tips referencing their actual prompts) "
                "and 'what_went_well' (list of 2 specifics) and 'areas_of_improvement' (list of 2 specifics)."
            )
            res = await provider.complete(
                "You are a concise technical assessment evaluator. Return valid JSON only.",
                [{"role": "user", "content": judge_prompt}],
                max_tokens=450,
                temperature=0.3,
            )
            cleaned = res.text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            parsed = json.loads(cleaned)
            if isinstance(parsed.get("ai_tips"), list) and parsed["ai_tips"]:
                ai_tips = [str(x) for x in parsed["ai_tips"][:3]]
            what_went_well = [str(x) for x in parsed.get("what_went_well", [])[:3]] or [
                f"Completed {challenge.title} with {pre_bug_passed}/{pre_bug_total} pre-bug tests passing."
            ]
            areas = [str(x) for x in parsed.get("areas_of_improvement", [])[:3]] or [
                "Tighten prompt specificity and debug boundary checks."
            ]
        except Exception:
            what_went_well = [
                f"Passed {pre_bug_passed}/{pre_bug_total} tests before bug injection.",
                f"Used {len(turns)} AI prompt(s) within {budget_pct:.0f}% of token budget.",
            ]
            areas = pq_deductions or ["Practice diagnosing injected off-by-one regressions with fewer turns."]
    else:
        what_went_well = [
            f"Passed {pre_bug_passed}/{pre_bug_total} tests before bug injection.",
            f"Used {len(turns)} AI prompt(s) within {budget_pct:.0f}% of token budget.",
        ]
        areas = pq_deductions or ["Practice diagnosing injected off-by-one regressions with fewer turns."]

    return {
        "prompt_quality_score": pq_score,
        "prompt_quality_reason": pq_reason,
        "prompt_quality_breakdown": pq_breakdown,
        "prompt_improvement_score": pi_score,
        "prompt_improvement_reason": pi_reason,
        "test_cases_score": tc_score,
        "test_cases_reason": tc_reason,
        "debug_score": dbg_score,
        "debug_reason": dbg_reason,
        "total_score": total_score,
        "passed": passed,
        "token_efficiency_rating": eff_rating,
        "token_efficiency_notes": eff_notes,
        "what_went_well": what_went_well,
        "areas_of_improvement": areas,
        "ai_tips": ai_tips,
    }

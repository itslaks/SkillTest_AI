from __future__ import annotations

import difflib
import re
from dataclasses import dataclass

from app.core.config import get_settings
from app.db.models import StChallenge, StCodeRevision, StPromptTurn, StSession
from app.services.llm_provider import count_tokens


def _tokenize_words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9_]+", text.lower()))


def jaccard_similarity(a: str, b: str) -> float:
    sa = _tokenize_words(a)
    sb = _tokenize_words(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def build_cached_system_prompt(challenge: StChallenge, session: StSession) -> str:
    constraints_text = "\n".join(f"- {c}" for c in (challenge.constraints or []))
    debug_guardrail = ""
    if session.phase == "bug_injected":
        debug_guardrail = (
            "\nDEBUG PHASE RULE: A bug has been injected into the candidate's code. "
            "Keep answers concise and diagnostic. Never output the full corrected solution unprompted "
            "beyond what the candidate specifically asks."
        )
    return (
        f"You are a concise coding assistant for the assessment problem '{challenge.title}' "
        f"in {session.language}.\n"
        f"Problem Statement:\n{challenge.statement}\n"
        f"Constraints:\n{constraints_text}\n"
        f"Default behavior: give short, direct, low-latency answers and clean code blocks when requested."
        f"{debug_guardrail}"
    )


def build_code_diff(prev_code: str | None, current_code: str) -> str:
    if not prev_code:
        return current_code
    diff_lines = list(
        difflib.unified_diff(
            prev_code.splitlines(),
            current_code.splitlines(),
            fromfile="prev",
            tofile="current",
            lineterm="",
            n=2,
        )
    )
    return "\n".join(diff_lines) if diff_lines else "(no code changes)"


def summarize_older_turns(turns: list[StPromptTurn]) -> str:
    if not turns:
        return ""
    lines = ["Summary of earlier conversation turns:"]
    for t in turns:
        prompt_snip = t.user_prompt.strip().replace("\n", " ")[:110]
        rate = f"{int((t.test_pass_rate_after or 0) * 100)}% pass" if t.test_pass_rate_after is not None else "no test run"
        lines.append(f"- Turn {t.turn_index}: '{prompt_snip}' -> {rate}")
    return "\n".join(lines)


@dataclass
class OptimizedContext:
    system_prompt: str
    messages: list[dict[str, str]]
    context_before_tokens: int
    context_after_tokens: int
    summarized: bool
    warning_flag: bool
    warning_reason: str | None
    hints: list[str]


def build_optimized_context(
    challenge: StChallenge,
    session: StSession,
    prior_turns: list[StPromptTurn],
    revisions: list[StCodeRevision],
    user_prompt: str,
    current_code: str,
) -> OptimizedContext:
    settings = get_settings()
    system_prompt = build_cached_system_prompt(challenge, session)

    # Unoptimized baseline: full history + all code revisions + repeated statement
    unoptimized_parts = [system_prompt]
    for t in prior_turns:
        unoptimized_parts.append(t.user_prompt)
        unoptimized_parts.append(t.ai_response)
    for r in revisions:
        unoptimized_parts.append(r.code)
    unoptimized_parts.append(user_prompt)
    unoptimized_parts.append(current_code)
    context_before_tokens = count_tokens("\n".join(unoptimized_parts))

    # Optimized: cached system prompt + summarized older turns + current code & diff
    summarize_after = settings.CONTEXT_SUMMARIZE_AFTER_TURNS
    summarized = len(prior_turns) > summarize_after
    messages: list[dict[str, str]] = []

    if summarized:
        older = prior_turns[:-2]
        recent = prior_turns[-2:]
        messages.append({"role": "user", "content": summarize_older_turns(older)})
        messages.append({"role": "assistant", "content": "Understood. Continuing from summary."})
    else:
        recent = prior_turns

    for t in recent:
        messages.append({"role": "user", "content": t.user_prompt})
        messages.append({"role": "assistant", "content": t.ai_response})

    prev_rev_code = revisions[-2].code if len(revisions) >= 2 else None
    diff_text = build_code_diff(prev_rev_code, current_code)
    user_content = (
        f"{user_prompt.strip()}\n\n"
        f"[Current {session.language} code]\n{current_code}\n\n"
        f"[Diff from previous]\n{diff_text}"
    )
    messages.append({"role": "user", "content": user_content})

    context_after_tokens = count_tokens(
        "\n".join(m["content"] for m in messages)
    )

    # Warnings & actionable hints
    warning_flag = False
    warning_reasons: list[str] = []
    hints: list[str] = []

    stmt_overlap = jaccard_similarity(user_prompt, challenge.statement)
    if stmt_overlap >= 0.45 and count_tokens(user_prompt) > 40:
        warning_flag = True
        pasted_tok = count_tokens(user_prompt)
        warning_reasons.append(f"You re-pasted the problem statement, {pasted_tok} tokens")
        hints.append("Problem statement is already in context")

    if prior_turns:
        max_sim = max(jaccard_similarity(user_prompt, t.user_prompt) for t in prior_turns)
        if max_sim >= settings.SIMILARITY_THRESHOLD:
            warning_flag = True
            warning_reasons.append(f"Repeated similar prompt (similarity {max_sim:.2f})")
            hints.append("Ask one specific question")

        avg_tokens = sum(t.total_tokens for t in prior_turns) / len(prior_turns)
        est_turn_tokens = count_tokens(user_prompt) + 350
        if avg_tokens > 0 and est_turn_tokens > avg_tokens * settings.HIGH_CONSUMPTION_MULTIPLIER:
            warning_flag = True
            warning_reasons.append(
                f"Prompt exceeds {settings.HIGH_CONSUMPTION_MULTIPLIER}x your running average ({int(avg_tokens)} tokens)"
            )
            hints.append("Reference the previous code instead of pasting it")

    if not hints:
        hints = [
            "Reference the previous code instead of pasting it",
            "Ask one specific question",
            "Problem statement is already in context",
        ]

    return OptimizedContext(
        system_prompt=system_prompt,
        messages=messages,
        context_before_tokens=context_before_tokens,
        context_after_tokens=min(context_after_tokens, context_before_tokens),
        summarized=summarized,
        warning_flag=warning_flag,
        warning_reason="; ".join(warning_reasons) if warning_reasons else None,
        hints=hints,
    )

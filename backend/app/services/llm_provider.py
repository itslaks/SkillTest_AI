from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import AsyncIterator

import tiktoken

from app.core.config import get_settings

logger = logging.getLogger("skilltest.llm")

try:
    _ENCODING = tiktoken.get_encoding("cl100k_base")
except Exception:
    _ENCODING = None


def count_tokens(text: str) -> int:
    if not text:
        return 0
    if _ENCODING is not None:
        return len(_ENCODING.encode(text))
    return max(1, len(text) // 4)


def estimate_cost_usd(prompt_tokens: int, completion_tokens: int) -> float:
    # Conservative blended rate for reporting ($0.15/1M input, $0.60/1M output)
    return round((prompt_tokens * 0.00000015) + (completion_tokens * 0.0000006), 6)


@dataclass
class LLMResult:
    text: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    model: str


class LLMProvider(ABC):
    @abstractmethod
    async def complete(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> LLMResult:
        raise NotImplementedError

    @abstractmethod
    async def stream(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> AsyncIterator[str]:
        raise NotImplementedError


class GeminiProvider(LLMProvider):
    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def complete(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> LLMResult:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=self.api_key)
        contents = [
            types.Content(
                role="user" if m["role"] == "user" else "model",
                parts=[types.Part.from_text(text=m["content"])],
            )
            for m in messages
        ]
        response = await client.aio.models.generate_content(
            model=self.model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                max_output_tokens=max_tokens,
                temperature=temperature,
            ),
        )
        text = response.text or ""
        usage = getattr(response, "usage_metadata", None)
        p_tok = getattr(usage, "prompt_token_count", None) or count_tokens(
            system_prompt + "\n" + "\n".join(m["content"] for m in messages)
        )
        c_tok = getattr(usage, "candidates_token_count", None) or count_tokens(text)
        t_tok = getattr(usage, "total_token_count", None) or (p_tok + c_tok)
        return LLMResult(
            text=text,
            prompt_tokens=int(p_tok),
            completion_tokens=int(c_tok),
            total_tokens=int(t_tok),
            model=self.model,
        )

    async def stream(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> AsyncIterator[str]:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=self.api_key)
        contents = [
            types.Content(
                role="user" if m["role"] == "user" else "model",
                parts=[types.Part.from_text(text=m["content"])],
            )
            for m in messages
        ]
        async for chunk in await client.aio.models.generate_content_stream(
            model=self.model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                max_output_tokens=max_tokens,
                temperature=temperature,
            ),
        ):
            if chunk.text:
                yield chunk.text


class OpenAIProvider(LLMProvider):
    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def complete(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> LLMResult:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(api_key=self.api_key)
        full_messages = [{"role": "system", "content": system_prompt}, *messages]
        resp = await client.chat.completions.create(
            model=self.model,
            messages=full_messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )
        text = resp.choices[0].message.content or ""
        usage = resp.usage
        p_tok = usage.prompt_tokens if usage else count_tokens(system_prompt + str(messages))
        c_tok = usage.completion_tokens if usage else count_tokens(text)
        t_tok = usage.total_tokens if usage else (p_tok + c_tok)
        return LLMResult(
            text=text,
            prompt_tokens=int(p_tok),
            completion_tokens=int(c_tok),
            total_tokens=int(t_tok),
            model=self.model,
        )

    async def stream(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        max_tokens: int = 800,
        temperature: float = 0.2,
    ) -> AsyncIterator[str]:
        from openai import AsyncOpenAI

        client = AsyncOpenAI(api_key=self.api_key)
        full_messages = [{"role": "system", "content": system_prompt}, *messages]
        stream = await client.chat.completions.create(
            model=self.model,
            messages=full_messages,
            max_tokens=max_tokens,
            temperature=temperature,
            stream=True,
        )
        async for chunk in stream:
            delta = chunk.choices[0].delta.content if chunk.choices else None
            if delta:
                yield delta


def get_llm_provider(purpose: str = "candidate") -> LLMProvider | None:
    """
    purpose: 'candidate' | 'admin' | 'judge'
    Returns None if no API key is configured for that purpose.
    """
    settings = get_settings()
    provider_name = (settings.LLM_PROVIDER or "gemini").strip().lower()

    if purpose == "candidate":
        api_key = settings.CANDIDATE_AI_API_KEY
        model = settings.CANDIDATE_AI_MODEL
    elif purpose == "judge":
        api_key = settings.ADMIN_REVIEWER_AI_API_KEY or settings.CANDIDATE_AI_API_KEY
        model = settings.JUDGE_MODEL or settings.ADMIN_REVIEWER_AI_MODEL
    else:
        api_key = settings.ADMIN_REVIEWER_AI_API_KEY or settings.CANDIDATE_AI_API_KEY
        model = settings.ADMIN_REVIEWER_AI_MODEL

    if provider_name == "openai":
        key = api_key or settings.OPENAI_API_KEY
        if not key or not model:
            return None
        return OpenAIProvider(api_key=key, model=model)

    if not api_key or not model:
        return None
    return GeminiProvider(api_key=api_key, model=model)

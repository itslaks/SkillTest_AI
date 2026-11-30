'use client'

import React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'

const SEGMENTS = 12

function colorFor(pct: number, amberPercent: number, redPercent: number) {
  if (pct >= redPercent) return '#F85149'
  if (pct >= amberPercent) return '#D29922'
  return '#3FB950'
}

/**
 * Live token meter. `tokensUsed` is the stored, charged value (updated after every AI turn).
 * `pendingTokens` is the pre-send estimate of the prompt being typed; it is drawn as a faint
 * projection after the charged segments and is never counted as used.
 * Amber from `amberPercent`, red from `redPercent` (70 and 90 by default).
 */
export function TokenMeter({
  tokensUsed,
  tokenBudget,
  lastPromptTokens,
  sparklineData,
  pendingTokens = 0,
  amberPercent = 70,
  redPercent = 90,
}: {
  tokensUsed: number
  tokenBudget: number
  lastPromptTokens: number
  sparklineData: Array<{ turn: number; tokens: number }>
  pendingTokens?: number
  amberPercent?: number
  redPercent?: number
}) {
  const budget = Math.max(0, tokenBudget)
  const used = Math.min(budget, Math.max(0, tokensUsed))
  const usedRatio = budget > 0 ? used / budget : 0
  const pct = Math.min(100, Math.round(usedRatio * 100))
  const remaining = Math.max(0, budget - used)

  const projectedRatio = budget > 0 ? Math.min(1, (used + Math.max(0, pendingTokens)) / budget) : 0
  const projectedPct = Math.round(projectedRatio * 100)

  // Colour follows the exact ratio, so 69.6 percent does not flip early because of rounding
  const barColor = colorFor(usedRatio * 100, amberPercent, redPercent)
  const projectedColor = colorFor(projectedRatio * 100, amberPercent, redPercent)

  // Any spend lights at least one segment so early usage is visible
  const filledSegments = used > 0 ? Math.max(1, Math.min(SEGMENTS, Math.round(usedRatio * SEGMENTS))) : 0
  const projectedSegments =
    pendingTokens > 0 ? Math.max(filledSegments, Math.min(SEGMENTS, Math.ceil(projectedRatio * SEGMENTS))) : filledSegments

  const label =
    pct >= redPercent ? 'Almost out of tokens' : pct >= amberPercent ? 'Running low on tokens' : 'Token budget healthy'

  return (
    <div
      className="flex items-center gap-3 px-3 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08]"
      role="status"
      aria-live="polite"
      aria-label={`${label}. ${used} of ${budget} tokens used, ${remaining} left.`}
      title={pendingTokens > 0 ? `Next prompt is estimated at about ${pendingTokens} tokens (${projectedPct}% of the budget after sending)` : label}
    >
      <div className="flex flex-col gap-1 min-w-[140px]">
        <div className="flex items-baseline justify-between gap-2">
          <span className="st-num text-[14px] font-semibold" style={{ color: pct >= amberPercent ? barColor : '#F3F4F6' }}>
            {remaining.toLocaleString()}
          </span>
          <span className="st-num text-[11px] text-[#9CA3AF]">
            {used.toLocaleString()} / {budget.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center gap-0.5" aria-hidden="true">
          {Array.from({ length: SEGMENTS }).map((_, i) => {
            let background = 'rgba(255,255,255,0.08)'
            if (i < filledSegments) background = barColor
            else if (i < projectedSegments) background = projectedColor + '59'
            return <span key={i} className="h-1.5 flex-1 rounded-[1px]" style={{ backgroundColor: background }} />
          })}
        </div>
      </div>

      {pendingTokens > 0 ? (
        <div className="hidden md:flex flex-col border-l border-white/[0.08] pl-2.5">
          <span className="text-[10px] uppercase tracking-wider text-[#7C8494]">Next</span>
          <span className="st-num text-[12px] text-[#F3F4F6]">~{pendingTokens.toLocaleString()}</span>
        </div>
      ) : (
        lastPromptTokens > 0 && (
          <div className="hidden lg:flex flex-col border-l border-white/[0.08] pl-2.5">
            <span className="text-[10px] uppercase tracking-wider text-[#7C8494]">Last</span>
            <span className="st-num text-[12px] text-[#F3F4F6]">+{lastPromptTokens.toLocaleString()}</span>
          </div>
        )
      )}

      {sparklineData.length > 1 && (
        <div className="hidden xl:block w-16 h-7 border-l border-white/[0.08] pl-2.5">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparklineData}>
              <Line
                type="monotone"
                dataKey="tokens"
                stroke={barColor}
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

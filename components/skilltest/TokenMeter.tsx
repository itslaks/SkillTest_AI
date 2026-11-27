'use client'

import React from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'

export function TokenMeter({
  tokensUsed,
  tokenBudget,
  lastPromptTokens,
  sparklineData,
  amberPercent = 70,
  redPercent = 90,
}: {
  tokensUsed: number
  tokenBudget: number
  lastPromptTokens: number
  sparklineData: Array<{ turn: number; tokens: number }>
  amberPercent?: number
  redPercent?: number
}) {
  const pct = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0
  const remaining = Math.max(0, tokenBudget - tokensUsed)
  const barColor =
    pct >= redPercent ? '#F85149' : pct >= amberPercent ? '#D29922' : '#3FB950'

  const segments = 12
  const filledSegments = Math.round((pct / 100) * segments)

  return (
    <div className="flex items-center gap-3 px-3 py-1.5 rounded-[6px] bg-[#111318] border border-white/[0.08]">
      <div className="flex flex-col gap-1 min-w-[140px]">
        <div className="flex items-baseline justify-between gap-2">
          <span className="st-num text-[14px] font-semibold text-[#F3F4F6]">
            {remaining.toLocaleString()}
          </span>
          <span className="st-num text-[11px] text-[#9CA3AF]">
            {tokensUsed.toLocaleString()} / {tokenBudget.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center gap-0.5" aria-label={`Token usage ${pct}%`}>
          {Array.from({ length: segments }).map((_, i) => (
            <span
              key={i}
              className="h-1.5 flex-1 rounded-[1px]"
              style={{
                backgroundColor: i < filledSegments ? barColor : 'rgba(255,255,255,0.08)',
              }}
            />
          ))}
        </div>
      </div>

      {lastPromptTokens > 0 && (
        <div className="hidden lg:flex flex-col border-l border-white/[0.08] pl-2.5">
          <span className="text-[10px] uppercase tracking-wider text-[#7C8494]">Last</span>
          <span className="st-num text-[12px] text-[#F3F4F6]">+{lastPromptTokens}</span>
        </div>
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

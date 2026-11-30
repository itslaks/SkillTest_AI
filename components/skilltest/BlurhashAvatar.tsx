'use client'

import React, { useEffect, useRef } from 'react'
import { decode } from 'blurhash'

export function BlurhashAvatar({
  hash = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
  initials,
  size = 32,
}: {
  hash?: string
  initials: string
  size?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const pixels = decode(hash, size, size)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const imageData = ctx.createImageData(size, size)
      imageData.data.set(pixels)
      ctx.putImageData(imageData, 0, 0)
    } catch {
      // fallback solid background
    }
  }, [hash, size])

  return (
    <div
      className="relative inline-flex items-center justify-center rounded-full overflow-hidden border border-zinc-200 bg-zinc-100 shrink-0"
      style={{ width: size, height: size }}
    >
      <canvas ref={canvasRef} width={size} height={size} className="absolute inset-0 opacity-25" />
      <span className="relative st-mono text-[11px] font-semibold text-zinc-900">{initials}</span>
    </div>
  )
}

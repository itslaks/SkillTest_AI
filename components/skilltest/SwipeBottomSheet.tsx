'use client'

import React, { useRef, useState } from 'react'

export function SwipeBottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  const startY = useRef<number | null>(null)
  const [dragY, setDragY] = useState(0)

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:hidden"
      style={{ backgroundColor: 'rgba(11, 12, 15, 0.72)' }}
      onClick={onClose}
    >
      <div
        className="st-floating st-safe-bottom w-full rounded-t-[14px] p-4 space-y-3"
        style={{
          transform: `translateY(${dragY}px)`,
          transition: dragY === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          startY.current = e.touches[0].clientY
        }}
        onTouchMove={(e) => {
          if (startY.current === null) return
          const delta = Math.max(0, e.touches[0].clientY - startY.current)
          setDragY(delta)
        }}
        onTouchEnd={() => {
          if (dragY > 80) onClose()
          setDragY(0)
          startY.current = null
        }}
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto" />
        <div className="text-[14px] font-semibold text-[#F3F4F6]">{title}</div>
        <div>{children}</div>
      </div>
    </div>
  )
}

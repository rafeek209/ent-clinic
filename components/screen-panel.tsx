"use client"

import type { ReactNode } from "react"
import { useClinicLocale } from "@/components/clinic-locale"

type ScreenPanelProps = {
  labelledBy: string
  onClose?: () => void
  closeDisabled?: boolean
  maxWidthClass?: string
  zClass?: string
  children: ReactNode
}

export function ScreenPanel({
  labelledBy,
  onClose,
  closeDisabled = false,
  maxWidthClass = "md:max-w-lg",
  zClass = "z-50",
  children,
}: ScreenPanelProps) {
  const { t } = useClinicLocale()
  return (
    <div
      className={`fixed inset-0 ${zClass} flex bg-background md:items-center md:justify-center md:bg-foreground/40 md:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      {onClose ? (
        <button
          type="button"
          aria-label={t("Close")}
          disabled={closeDisabled}
          onClick={onClose}
          className="absolute inset-0 hidden md:block"
        />
      ) : null}
      <div
        className={`relative z-10 flex h-dvh w-full flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:h-auto md:max-h-[90dvh] md:rounded-xl md:border md:border-border md:pt-0 md:pb-0 md:shadow-xl ${maxWidthClass}`}
      >
        {children}
      </div>
    </div>
  )
}

"use client"

import type { ReactNode } from "react"
import Image from "next/image"

type ClinicBrandProps = {
  subtitle?: ReactNode
  size?: "header" | "login" | "empty"
}

const SIZE_CLASS = {
  header: "h-10 sm:h-14",
  login: "h-24",
  empty: "h-16",
} as const

export function ClinicBrand({ subtitle, size = "header" }: ClinicBrandProps) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Image
        src="/clinic-mark.png?v=3"
        alt="Dr. Fady Adly ENT Clinic"
        width={640}
        height={545}
        unoptimized
        preload={size !== "empty"}
        className={`${SIZE_CLASS[size]} w-auto shrink-0 object-contain dark:invert dark:hue-rotate-180`}
      />
      {subtitle ? <div className="min-w-0">{subtitle}</div> : null}
    </div>
  )
}

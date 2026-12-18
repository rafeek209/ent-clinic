"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { resolveCloudImageUrl } from "@/lib/cloud-images"

type CloudImageProps = {
  src: string | null
  alt: string
  className?: string
}

export function CloudImage({ src, alt, className }: CloudImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    setResolvedSrc(null)

    if (!src) return

    resolveCloudImageUrl(src)
      .then((url) => {
        if (!cancelled) setResolvedSrc(url)
      })
      .catch((error) => {
        console.error("Failed to load clinic image:", error)
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [src])

  if (!src) return null

  if (failed) {
    return (
      <span className="px-3 text-center text-xs text-muted-foreground">
        Image could not be loaded from cloud storage
      </span>
    )
  }

  if (!resolvedSrc) {
    return <Loader2 className="h-6 w-6 animate-spin text-primary" />
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={resolvedSrc} alt={alt} className={className} />
  )
}

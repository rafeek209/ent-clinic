"use client"

import { useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useClinicLocale } from "@/components/clinic-locale"

const currentRelease = process.env.NEXT_PUBLIC_CLINIC_RELEASE

export function ClinicUpdate() {
  const { t } = useClinicLocale()
  const [update, setUpdate] = useState(false)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!currentRelease || currentRelease === "local") return
    const controller = new AbortController()
    let checking = false

    async function check() {
      if (checking || !navigator.onLine || document.visibilityState !== "visible") return
      checking = true
      try {
        const response = await fetch("/api/clinic-version", { cache: "no-store", signal: controller.signal })
        if (!response.ok) return
        const { release } = await response.json()
        if (typeof release === "string" && release !== "local") setUpdate(release !== currentRelease)
      } catch {
        // Keep the current app available if the connection drops during a check.
      } finally {
        checking = false
      }
    }

    void check()
    const timer = window.setInterval(check, 60_000)
    window.addEventListener("online", check)
    window.addEventListener("focus", check)
    document.addEventListener("visibilitychange", check)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener("online", check)
      window.removeEventListener("focus", check)
      document.removeEventListener("visibilitychange", check)
    }
  }, [])

  if (!update) return null

  function applyUpdate() {
    if (!navigator.onLine || !window.dispatchEvent(new Event("clinic-before-update", { cancelable: true }))) {
      setBlocked(true)
      return
    }
    window.location.reload()
  }

  return (
    <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[55] mx-auto flex max-w-sm items-center gap-3 rounded-lg border border-border bg-card p-3 shadow-lg">
      <div className="min-w-0 flex-1" role="status">
        <p className="text-sm font-semibold">{t("Clinic update available")}</p>
        {blocked && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("Finish or close any open edits, then update while online.")}
          </p>
        )}
      </div>
      <Button size="sm" onClick={applyUpdate}>
        <RefreshCw aria-hidden="true" className="size-4" /> {t("Update now")}
      </Button>
    </div>
  )
}

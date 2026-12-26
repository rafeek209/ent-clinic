"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { useClinicLocale } from "@/components/clinic-locale"
import { recordServicePayment, ServiceChanged, watchActiveServices, type ActiveService } from "@/lib/clinic-services"
import { formatPrice } from "@/lib/money"

export function NurseServices({ online }: { online: boolean }) {
  const { t, locale } = useClinicLocale()
  const [services, setServices] = useState<ActiveService[] | null>(null)
  const [fresh, setFresh] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    if (!online) return
    return watchActiveServices((entries, current) => {
      setFresh(current)
      if (current) setServices(entries)
    }, () => {
      setFresh(false)
      setError("Could not load active services.")
    })
  }, [online])

  async function collect(service: ActiveService) {
    if (!online || !fresh || working || !window.confirm(
      `${t("Confirm that payment was received.")}\n${service.patientName} · ${service.name} · ${formatPrice(service.price, locale)}`,
    )) return
    setWorking(true)
    setError("")
    setNotice("")
    try {
      await recordServicePayment(service)
      setNotice("Payment recorded.")
    } catch (error) {
      setError(error instanceof ServiceChanged ? "This service changed or was already paid. Check the list before collecting." : "Could not confirm the payment. Check the list before trying again.")
    } finally {
      setWorking(false)
    }
  }

  return (
    <section aria-label={t("Active services")} className="space-y-3">
      {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{t(notice)}</p>}
      {!online || (!fresh && services) ? <p role="status" className="text-sm text-muted-foreground">{t("Connect to load services and record payments.")}</p> :
        !services && !error && <p role="status" className="text-sm text-muted-foreground">{t("Loading active services…")}</p>}
      {online && fresh && (services?.length ? (
        <ul className="space-y-2">
          {services.map((service) => <li key={service.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="min-w-0 break-words">
              <p className="font-semibold"><bdi>{service.patientName}</bdi></p>
              <p className="text-sm text-muted-foreground"><bdi>{service.name}</bdi></p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <strong><bdi>{formatPrice(service.price, locale)}</bdi></strong>
              <Button type="button" disabled={working} onClick={() => void collect(service)}>{t("Mark paid")}</Button>
            </div>
          </li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{t("No services awaiting payment.")}</p>)}
    </section>
  )
}

"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { closeClinicService, saveClinicService, watchPatientServices, type ClinicService } from "@/lib/clinic-services"
import { clinicPaymentDate, formatPrice, parsePrice, priceInput } from "@/lib/money"
import { formatDate } from "@/lib/patients"

export const serviceStatus = {
  "awaiting-payment": "Awaiting payment",
  paid: "Paid · ready for doctor",
  completed: "Completed",
  cancelled: "Cancelled",
} satisfies Record<ClinicService["status"], string>

export function PatientServices({ patientId, patientName, visitId }: {
  patientId: string
  patientName: string
  visitId: string | null
}) {
  const [services, setServices] = useState<ClinicService[] | null>(null)
  const [editing, setEditing] = useState<ClinicService | "new" | null>(null)
  const [name, setName] = useState("")
  const [price, setPrice] = useState("")
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => watchPatientServices(patientId, setServices, () => setError("Could not load the patient's services.")), [patientId])

  function open(entry: ClinicService | "new") {
    setEditing(entry)
    setError("")
    setName(entry === "new" ? "" : entry.name)
    setPrice(entry === "new" ? "" : priceInput(entry.price))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const amount = parsePrice(price)
    if (working || !editing || !name.trim() || !amount) return
    setWorking(true)
    setError("")
    try {
      await saveClinicService({ patientId, patientName, visitId, name, price: amount }, editing === "new" ? undefined : editing.id)
      setEditing(null)
    } catch {
      setError("Could not save the service. Check its payment status and try again.")
    } finally {
      setWorking(false)
    }
  }

  async function updateStatus(entry: ClinicService, status: "completed" | "cancelled") {
    if (working || (status === "cancelled" && !window.confirm(`Cancel ${entry.name} and remove it from the nurse’s queue?`))) return
    setWorking(true)
    setError("")
    try {
      await closeClinicService(entry.id, status)
      if (editing && editing !== "new" && editing.id === entry.id) setEditing(null)
    } catch {
      setError("Could not update the service. Check its current status and try again.")
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Patient services</h3>
        {!editing && <Button type="button" size="sm" onClick={() => open("new")}>Add service</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {editing && <form onSubmit={(event) => void save(event)} className="space-y-3 rounded-lg border border-border p-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <label className="block space-y-1 text-sm font-medium">
            <span>Service name</span>
            <input autoFocus required maxLength={160} className="w-full rounded-md border border-input bg-background px-3 py-2"
              value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>Price (EGP)</span>
            <input required inputMode="decimal" className="w-full rounded-md border border-input bg-background px-3 py-2"
              value={price} onChange={(event) => setPrice(event.target.value)} />
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => setEditing(null)}>Cancel</Button>
          <Button type="submit" size="sm" disabled={working || !name.trim() || !parsePrice(price)}>{editing === "new" ? "Send to nurse" : "Save service"}</Button>
        </div>
      </form>}
      {services ? services.length ? <ul className="divide-y divide-border">
        {services.map((entry) => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0">
            <p className="break-words font-medium"><bdi>{entry.name}</bdi> · {formatPrice(entry.price)}</p>
            <p className="text-sm text-muted-foreground">{formatDate(clinicPaymentDate(entry.createdAt))} · {serviceStatus[entry.status]}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {entry.status === "awaiting-payment" && <>
              <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => open(entry)}>Edit</Button>
              <Button type="button" size="sm" variant="ghost" disabled={working} onClick={() => void updateStatus(entry, "cancelled")}>Cancel service</Button>
            </>}
            {entry.status === "paid" &&
              <Button type="button" size="sm" disabled={working} onClick={() => void updateStatus(entry, "completed")}>Mark completed</Button>}
          </div>
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">No services for this patient.</p>
        : !error && <p role="status" className="text-sm text-muted-foreground">Loading services…</p>}
    </section>
  )
}

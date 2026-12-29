"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { formatPrice, parsePrice, priceInput } from "@/lib/money"
import { saveVisitAdjustment, visitCharge, watchVisitAdjustment, watchVisitRates, type RateVersion } from "@/lib/visit-billing"
import type { PatientVisit } from "@/lib/visits"

export function VisitCharge({ visit }: { visit: PatientVisit }) {
  const [rates, setRates] = useState<RateVersion[] | null>(null)
  const [override, setOverride] = useState<number | null>()
  const [price, setPrice] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const { id, patientId, dateStr } = visit

  useEffect(() => watchVisitRates(setRates, () => setError("Could not load visit rates.")), [])
  useEffect(() => watchVisitAdjustment({ id, patientId, dateStr }, setOverride,
    () => setError("Could not load this visit’s price.")), [id, patientId, dateStr])
  const loaded = rates && override !== undefined
  const charge = loaded ? visitCharge(visit, rates, override) : null

  async function save(event: FormEvent) {
    event.preventDefault()
    const amount = parsePrice(price ?? "")
    if (amount === null || working) return
    setWorking(true)
    setError("")
    try {
      await saveVisitAdjustment(visit, amount, charge)
      setPrice(null)
    } catch {
      setError("Could not save the visit price.")
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Visit charge</h3>
          <p className="text-sm text-muted-foreground">{loaded ? charge === null ? "Unpriced" : formatPrice(charge) : "Loading…"}</p>
        </div>
        {loaded && price === null && <Button type="button" size="sm" variant="outline" onClick={() => setPrice(priceInput(charge))}>Set visit price</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {price !== null && <form onSubmit={(event) => void save(event)} className="flex flex-wrap items-end gap-2">
        <label className="block space-y-1 text-sm font-medium">
          <span>Price (EGP)</span>
          <input autoFocus required inputMode="decimal" className="w-full rounded-md border border-input bg-background px-3 py-2"
            value={price} onChange={(event) => setPrice(event.target.value)} />
        </label>
        <Button type="submit" disabled={working || parsePrice(price) === null}>Save price</Button>
        <Button type="button" variant="outline" disabled={working} onClick={() => setPrice(null)}>Cancel</Button>
      </form>}
    </section>
  )
}

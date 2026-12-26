"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { formatPrice, parsePrice, priceInput } from "@/lib/money"
import { saveVisitRates, type RateVersion } from "@/lib/visit-billing"

export function VisitRateSettings({ rate }: { rate: RateVersion | undefined }) {
  const [regular, setRegular] = useState<string | null>(null)
  const [reexam, setReexam] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const regularInput = regular ?? priceInput(rate?.regular ?? null)
  const reexamInput = reexam ?? priceInput(rate?.reexam ?? null)
  const regularValue = parsePrice(regularInput)
  const reexamValue = parsePrice(reexamInput)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (regularValue === null || reexamValue === null || saving) return
    setSaving(true)
    setMessage("")
    try {
      await saveVisitRates({ regular: regularValue, reexam: reexamValue })
      setRegular(null)
      setReexam(null)
      setMessage("Visit rates saved.")
    } catch {
      setMessage("Could not save visit rates.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold">Visit rates
        {rate && <span className="ms-2 font-normal text-muted-foreground">{formatPrice(rate.regular)} new visit · {formatPrice(rate.reexam)} re-examination</span>}
      </summary>
      <form onSubmit={(event) => void save(event)} className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>New visit (EGP)</span>
          <input required inputMode="decimal" value={regularInput} onChange={(event) => setRegular(event.target.value)}
            className="block w-32 rounded-md border border-input bg-background px-3 py-2" />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Re-examination (EGP)</span>
          <input required inputMode="decimal" value={reexamInput} onChange={(event) => setReexam(event.target.value)}
            className="block w-32 rounded-md border border-input bg-background px-3 py-2" />
        </label>
        <Button type="submit" disabled={saving || regularValue === null || reexamValue === null ||
          (regularValue === rate?.regular && reexamValue === rate?.reexam)}>Save rates</Button>
      </form>
      {message && <p className="mt-2 text-sm" role="status">{message}</p>}
    </details>
  )
}

"use client"

import { useEffect, useState } from "react"
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where, type DocumentReference } from "firebase/firestore"
import { logPriceChange } from "@/lib/price-history"
import { db } from "@/lib/firebase"
import { clinicPaymentDate, formatPrice, parsePrice, priceInput } from "@/lib/money"
import { ScreenPanel } from "@/components/screen-panel"
import type { PatientVisit } from "@/lib/visits"
import { billingKind } from "@/lib/visit-billing"
import type { Surgery } from "@/lib/surgeries"
import type { ClinicService } from "@/lib/clinic-services"
import { Button } from "@/components/ui/button"

interface Charge {
  ref: DocumentReference
  patient: string
  category: string
  description: string
  date: string
  paid: string
  status: string
  price: number | null
  overridden?: boolean
}

const history = collection(db, "priceHistory")
const field = "rounded-md border border-input bg-background p-2 text-sm"


async function correctPrice(row: Charge, price: number) {
  await runTransaction(db, async (tx) => {
    const source = (await tx.get(row.ref)).data()
    const changed = new Error("This entry changed. Reopen it before saving.")
    if (row.ref.parent.id === "visitCharges") {
      const visit = await tx.get(doc(db, "patients", row.ref.parent.parent!.id, "visits", row.ref.id))
      if (!visit.exists() || visit.data().dateStr !== row.date ||
          (row.overridden ? source?.price !== row.price : Boolean(source))) throw changed
      tx.set(row.ref, { price, dateStr: row.date, updatedAt: serverTimestamp() })
    } else {
      if (!source || (source.price ?? null) !== row.price ||
          Boolean(source.paidAt) !== Boolean(row.paid) ||
          (source.status === "cancelled") !== (row.status === "Cancelled")) throw changed
      tx.update(row.ref, { price })
      if (source.status === "awaiting-payment") {
        tx.set(doc(db, "activeServices", row.ref.id), {
          patientName: source.patientName, name: source.name, price,
        })
      }
    }
    logPriceChange(tx, row.ref, row.price, price)
  })
}

function PriceEditor({ row, close }: { row: Charge; close: () => void }) {
  const [value, setValue] = useState(priceInput(row.price))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [changes, setChanges] = useState<string[]>([])
  const price = parsePrice(value)
  useEffect(() => onSnapshot(query(history, where("source", "==", row.ref.path)), (snapshot) => {
    setChanges(snapshot.docs.map((item) => item.data()).filter((item) => item.at)
      .sort((a, b) => b.at.toMillis() - a.at.toMillis()).map((item) =>
        item.at.toDate().toLocaleString("en-GB", { timeZone: "Africa/Cairo" }) + " · " +
        (item.previous === null ? "No previous price" : formatPrice(item.previous)) + " → " + formatPrice(item.price)))
  }, () => setError("Could not load price history.")), [row.ref.path])

  return <form className="overflow-auto whitespace-normal space-y-3 rounded-xl border border-primary/40 bg-card p-4" onSubmit={async (event) => {
    event.preventDefault()
    if (busy || price === null || price === row.price) return
    setBusy(true)
    try {
      await correctPrice(row, price)
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save price.")
      setBusy(false)
    }
  }}>
    <p id="edit-price" className="font-semibold"><bdi>{row.patient}</bdi> · <bdi>{row.description}</bdi> · {row.date}</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm">Corrected price (EGP)
        <input className={field} autoFocus inputMode="decimal" required value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={busy || price === null || price === row.price || (row.category === "Service" && !price)}>Save price</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
    </div>
    {row.paid && <p className="text-sm text-muted-foreground">Updates earnings for {row.paid}. Settle any cash difference separately.</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {changes.length > 0 && <div className="text-sm"><strong>Price changes</strong>
      {changes.map((change, index) => <p key={index}>{change}</p>)}</div>}
  </form>
}


type PriceSource =
  | { visit: PatientVisit; price: number | null; overridden: boolean }
  | { surgery: Surgery }
  | { service: ClinicService }

function chargeFor(source: PriceSource): Charge {
  if ("visit" in source) {
    const { visit, price, overridden } = source
    const kind = billingKind(visit) === "free-reexam" ? "Re-examination" : "Visit"
    return {
      ref: doc(db, "medicalRecords", visit.patientId, "visitCharges", visit.id), overridden,
      patient: visit.patientName, category: kind, description: kind,
      date: visit.dateStr, paid: visit.dateStr, status: "Paid", price,
    }
  }
  const item = "service" in source ? source.service : source.surgery
  const cancelled = "service" in source && source.service.status === "cancelled"
  return {
    ref: doc(db, "service" in source ? "clinicServices" : "surgeries", item.id),
    patient: item.patientName, price: item.price,
    category: "service" in source ? "Service" : "Surgery",
    description: "service" in source ? source.service.name : source.surgery.description,
    date: "service" in source ? clinicPaymentDate(source.service.createdAt) : source.surgery.dateStr,
    paid: item.paidAt ? clinicPaymentDate(item.paidAt) : "",
    status: cancelled ? "Cancelled" : item.paidAt ? "Paid" : "Awaiting payment",
  }
}

export function ReportPrice(source: PriceSource) {
  const [editing, setEditing] = useState<Charge | null>(null)
  const price = "visit" in source ? source.price : "service" in source ? source.service.price : source.surgery.price
  return <>
    <Button
      size="sm"
      className="cursor-pointer bg-sky-700 text-white hover:bg-sky-800 dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
      title="Edit price and view changes"
      onClick={() => setEditing(chargeFor(source))}
    >
      {price === null ? "Set price" : formatPrice(price)}
    </Button>
    {editing && <ScreenPanel labelledBy="edit-price" zClass="z-[60]">
      <PriceEditor row={editing} close={() => setEditing(null)} />
    </ScreenPanel>}
  </>
}

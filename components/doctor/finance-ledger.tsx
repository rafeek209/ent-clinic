"use client"

import { useEffect, useMemo, useState } from "react"
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where, type DocumentReference } from "firebase/firestore"
import { logPriceChange } from "@/lib/price-history"
import { db } from "@/lib/firebase"
import { clinicPaymentDate, formatPrice, parsePrice, priceInput } from "@/lib/money"
import type { PatientDirectoryEntry } from "@/lib/patients"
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
const types = ["Visit", "Re-examination", "Surgery", "Service"]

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
        (item.previous === null ? "Unpriced" : formatPrice(item.previous)) + " → " + formatPrice(item.price)))
  }, () => setError("Could not load price history.")), [row.ref.path])

  return <form className="space-y-3 rounded-xl border border-primary/40 bg-card p-4" onSubmit={async (event) => {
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
    <p className="font-semibold"><bdi>{row.patient}</bdi> · <bdi>{row.description}</bdi> · {row.date}</p>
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

export function FinanceLedger({ patients, visits, surgeries, services, start, end }: {
  patients: PatientDirectoryEntry[]
  visits: { visit: PatientVisit; price: number | null; overridden: boolean }[]
  surgeries: Surgery[]
  services: ClinicService[]
  start: string
  end: string
}) {
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("All types")
  const [status, setStatus] = useState("All statuses")
  const [editing, setEditing] = useState<Charge | null>(null)
  const [visible, setVisible] = useState(80)
  const rows = useMemo(() => {
    const names = new Map(patients.map((patient) => [patient.id, patient.fullName]))
    const list: Charge[] = []
    for (const { visit, price, overridden } of visits) {
      const kind = billingKind(visit) === "free-reexam" ? "Re-examination" : "Visit"
      list.push({
        ref: doc(db, "medicalRecords", visit.patientId, "visitCharges", visit.id), overridden,
        patient: names.get(visit.patientId) || visit.patientName, category: kind, description: kind,
        date: visit.dateStr, paid: price === null ? "" : visit.dateStr, status: price === null ? "Unpriced" : "Recorded", price,
      })
    }
    for (const item of surgeries) {
      list.push({
        ref: doc(db, "surgeries", item.id), patient: item.patientName, category: "Surgery",
        description: item.description, date: item.dateStr, price: item.price,
        paid: item.paidAt ? clinicPaymentDate(item.paidAt) : "",
        status: item.paidAt ? "Paid" : item.price === null ? "Unpriced" : "Awaiting payment",
      })
    }
    for (const item of services) {
      list.push({
        ref: doc(db, "clinicServices", item.id), patient: item.patientName, category: "Service",
        description: item.name, date: clinicPaymentDate(item.createdAt), price: item.price,
        paid: item.paidAt ? clinicPaymentDate(item.paidAt) : "",
        status: item.status === "cancelled" ? "Cancelled" : item.paidAt ? "Paid" : "Awaiting payment",
      })
    }
    const term = search.trim().toLowerCase()
    return list.filter((row) => (category === "All types" || row.category === category)
      && (status === "All statuses" || row.status === status)
      && (row.patient + " " + row.description).toLowerCase().includes(term))
      .sort((a, b) => (b.paid || b.date).localeCompare(a.paid || a.date))
  }, [patients, visits, surgeries, services, category, status, search])

  const received = rows.filter((row) => row.paid >= start && row.paid <= end)
  const sum = (items: Charge[]) => formatPrice(items.reduce((total, row) => total + (row.price ?? 0), 0))
  return <section className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <input type="search" aria-label="Patient or procedure" placeholder="Patient or procedure" className={field} value={search} onChange={(event) => setSearch(event.target.value)} />
      <select className={field} aria-label="Charge type" value={category} onChange={(e) => setCategory(e.target.value)}>
        {["All types", ...types].map((type) => <option key={type}>{type}</option>)}
      </select>
      <select className={field} aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)}>
        {["All statuses", "Recorded", "Paid", "Awaiting payment", "Unpriced", "Cancelled"].map((name) => <option key={name}>{name}</option>)}
      </select>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {["Earnings", ...types, "Awaiting payment"].map((label) => <div key={label} className="rounded-lg border p-3">
        <p className="text-sm text-muted-foreground">{label}</p>
        <strong className="tabular-nums">{sum(label === "Earnings" ? received : label === "Awaiting payment"
          ? rows.filter((row) => row.status === label) : received.filter((row) => row.category === label))}</strong>
      </div>)}
    </div>
    <p className="text-sm text-muted-foreground">Visits count on check-in. Services and surgeries count on payment. Rows include activity or payment in the selected period.</p>
    {editing && <PriceEditor key={editing.ref.path} row={editing} close={() => setEditing(null)} />}
    <p className="text-sm text-muted-foreground">Select a price to edit it or review changes.</p>
    <h3 className="font-semibold">Payment history · {rows.length}</h3>
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-start text-sm">
        <thead className="bg-muted/50"><tr>{["Date", "Patient", "Type", "Status", "Price"].map((value) =>
          <th key={value} className="p-2 text-start">{value}</th>)}</tr></thead>
        <tbody className="divide-y">{rows.slice(0, visible).map((row) =>
          <tr key={row.ref.path}>
            <td className="whitespace-nowrap p-2">{row.date}</td><td className="p-2" dir="auto">{row.patient}</td>
            <td className="p-2">
              {row.category}
              {["Surgery", "Service"].includes(row.category) && <div dir="auto" className="max-w-60 break-words text-xs text-muted-foreground">{row.description}</div>}
            </td>
            <td className="p-2">{row.status}</td>
            <td className="whitespace-nowrap p-2"><Button size="sm" variant="outline" aria-label={`Edit price for ${row.patient} · ${row.description} · ${row.date}`} onClick={(event) => {
              setEditing(row)
              event.currentTarget.closest("section")?.scrollIntoView()
            }}>{row.price === null ? "Set price" : formatPrice(row.price)}</Button></td>
          </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p>No activity matches these filters.</p>}
    {visible < rows.length && <Button variant="outline" onClick={() => setVisible(visible + 80)}>Show more</Button>}
  </section>
}

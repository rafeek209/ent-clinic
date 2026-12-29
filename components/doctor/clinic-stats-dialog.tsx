"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { FinanceLedger } from "@/components/doctor/finance-ledger"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"
import { VisitRateSettings } from "@/components/doctor/visit-rate-settings"
import { serviceStatus } from "@/components/doctor/patient-services"
import { watchServicesInRange, type ClinicService } from "@/lib/clinic-services"
import { clinicPaymentDate, formatPrice } from "@/lib/money"
import { formatDate, type PatientDirectoryEntry } from "@/lib/patients"
import { watchSurgeryPayments, subscribeSurgeriesInRange, type Surgery } from "@/lib/surgeries"
import { billingKind, watchVisitAdjustments, visitCharge, watchVisitRates, type RateVersion } from "@/lib/visit-billing"
import { watchVisitsInRange, visitKey, type PatientVisit } from "@/lib/visits"

const cell = "px-3 py-2"
const pageSize = 60

type ClinicReport = {
  visits: PatientVisit[]
  adjustments: Map<string, number>
  createdServices: ClinicService[]
  collectedServices: ClinicService[]
  surgeries: Surgery[]
  paidSurgeries: Surgery[]
}

function tableAmount(price: number | null) {
  return price === null ? "Unpriced" : formatPrice(price)
}

function ReportTable({ headings, children }: { headings: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border border-border">
    <table className="w-full text-start text-sm">
      <thead className="bg-muted/50"><tr>{headings.map((heading) =>
        <th key={heading} scope="col" className={`${cell} whitespace-nowrap text-start`}>{heading}</th>
      )}</tr></thead>
      <tbody className="divide-y divide-border">{children}</tbody>
    </table>
  </div>
}

export function ClinicStatsDialog({ finance = false, patients, onClose, onOpenPatient }: {
  finance?: boolean
  patients: PatientDirectoryEntry[]
  onClose: () => void
  onOpenPatient: (patientId: string) => void
}) {
  const [range, setRange] = useState(() => {
    const today = clinicPaymentDate(new Date())
    const [year, month] = today.split("-").map(Number)
    const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
    return { start: today.slice(0, 8) + "01", end: lastDay }
  })
  const { start, end } = range
  const validRange = Boolean(start && end && start <= end)
  const [report, setReport] = useState<Partial<ClinicReport>>({})
  const [rates, setRates] = useState<RateVersion[] | null>(null)
  const [error, setError] = useState("")
  const [rateError, setRateError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [visiblePatients, setVisiblePatients] = useState(pageSize)
  const [visibleVisits, setVisibleVisits] = useState(pageSize)

  useEffect(() => watchVisitRates(setRates, () => setRateError(true)), [])

  useEffect(() => {
    setReport({})
    setError("")
    setVisiblePatients(pageSize)
    setVisibleVisits(pageSize)
    if (!validRange) return
    function update<Key extends keyof ClinicReport>(key: Key) {
      return (value: ClinicReport[Key]) => setReport((previous) => ({ ...previous, [key]: value }))
    }
    const unavailable = () => setError("Could not load the report.")
    const subscriptions = [
      watchVisitsInRange(start, end, update("visits"), unavailable),
      watchVisitAdjustments(start, end, update("adjustments"), unavailable),
      watchServicesInRange(start, end, "createdAt", update("createdServices"), unavailable),
      watchServicesInRange(start, end, "paidAt", update("collectedServices"), unavailable),
      watchSurgeryPayments(start, end, update("paidSurgeries"), unavailable),
      subscribeSurgeriesInRange(start, end, update("surgeries"), unavailable),
    ]
    return () => subscriptions.forEach((unsubscribe) => unsubscribe())
  }, [start, end, validRange, refresh])

  const data = useMemo(() => {
    const { adjustments, visits, surgeries, paidSurgeries, createdServices, collectedServices } = report
    if (!rates || !adjustments || !visits || !surgeries || !paidSurgeries || !createdServices || !collectedServices) return null
    let regular = 0
    let reexam = 0
    let regularRevenue = 0
    let reexamRevenue = 0
    const patientTotals = new Map<string, { regular: number; reexam: number; surgery: number; service: number; earned: number; lastVisit: string }>()
    function totalsFor(id: string) {
      const totals = patientTotals.get(id) ?? { regular: 0, reexam: 0, surgery: 0, service: 0, earned: 0, lastVisit: "" }
      patientTotals.set(id, totals)
      return totals
    }

    const visitRows = visits.map((visit) => {
      const price = visitCharge(visit, rates, adjustments.get(visitKey(visit)))
      const totals = totalsFor(visit.patientId)
      if (visit.dateStr > totals.lastVisit) totals.lastVisit = visit.dateStr
      if (billingKind(visit) === "free-reexam") {
        reexam++
        totals.reexam++
        reexamRevenue += price ?? 0
      } else {
        regular++
        totals.regular++
        regularRevenue += price ?? 0
      }
      totals.earned += price ?? 0
      return { visit, price, overridden: adjustments.has(visitKey(visit)) }
    }).sort((a, b) => b.visit.dateStr.localeCompare(a.visit.dateStr) || b.visit.createdAt.localeCompare(a.visit.createdAt))

    for (const item of surgeries) totalsFor(item.patientId).surgery++
    for (const item of createdServices) totalsFor(item.patientId).service++
    let surgeryRevenue = 0
    for (const item of paidSurgeries) {
      totalsFor(item.patientId).earned += item.price ?? 0
      surgeryRevenue += item.price ?? 0
    }
    let serviceRevenue = 0
    for (const item of collectedServices) {
      totalsFor(item.patientId).earned += item.price
      serviceRevenue += item.price
    }

    const surgeryRows = [...new Map([...surgeries, ...paidSurgeries].map((item) => [item.id, item])).values()]
      .sort((a, b) => b.dateStr.localeCompare(a.dateStr))
    const serviceRows = [...new Map([...createdServices, ...collectedServices].map((item) => [item.id, item])).values()]
      .sort((a, b) => +b.createdAt - +a.createdAt)
    const patientRows = patients.filter((patient) => patientTotals.has(patient.id)).sort((a, b) => {
      const first = patientTotals.get(a.id)
      const second = patientTotals.get(b.id)
      const visitCount = (row: typeof first) => row ? row.regular + row.reexam : 0
      return visitCount(second) - visitCount(first) || a.fullName.localeCompare(b.fullName)
    })

    return {
      regular, reexam, visitRows, surgeryRows, serviceRows, patientRows, patientTotals,
      seen: new Set(visits.map((visit) => visit.patientId)).size,
      surgeriesScheduled: surgeries.length, surgeriesPaid: paidSurgeries.length,
      servicesCreated: createdServices.length, servicesPaid: collectedServices.length,
      regularRevenue, reexamRevenue, surgeryRevenue, serviceRevenue,
      totalRevenue: regularRevenue + reexamRevenue + surgeryRevenue + serviceRevenue,
    }
  }, [patients, rates, report])

  return (
    <ScreenPanel labelledBy="clinic-stats-title" onClose={onClose} maxWidthClass="md:max-w-5xl">
      <header className="flex items-center justify-between border-b border-border p-4">
        <h2 id="clinic-stats-title" className="text-lg font-semibold">{finance ? "Finance" : "Clinic Stats"}</h2>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </header>
      <div className="flex-1 space-y-5 overflow-auto p-4">
        <div className="flex flex-wrap items-center gap-3">
          {finance && <select aria-label="Reporting period" className="rounded border border-input bg-background p-2 text-sm" value="" onChange={(event) => {
            const today = clinicPaymentDate(new Date())
            const start = new Date(today + "T00:00:00Z")
            const choice = event.target.value
            if (choice === "all") return setRange({ start: "1900-01-01", end: today })
            if (choice === "year") return setRange({ start: today.slice(0, 4) + "-01-01", end: today })
            if (choice === "month") start.setUTCDate(1)
            else start.setUTCDate(start.getUTCDate() - Number(choice) + 1)
            setRange({ start: start.toISOString().slice(0, 10), end: today })
          }}>
            <option value="" disabled>Quick dates</option>
            <option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
            <option value="month">This month to date</option><option value="year">This year to date</option><option value="all">All history through today</option>
          </select>}
          {(["start", "end"] as const).map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm font-medium">
              {key === "start" ? "Start date" : "End date"}
              <input type="date" value={range[key]} aria-invalid={!validRange} required onChange={(event) => {
                setRange({ ...range, [key]: event.target.value })
              }} className="rounded border border-input bg-background p-2" />
            </label>
          ))}
          <Button type="button" variant="outline" size="sm" disabled={!validRange} onClick={() => setRefresh((previous) => previous + 1)}>Refresh</Button>
        </div>
        {rates && <VisitRateSettings rate={rates.at(-1)} />}
        {rateError && <p role="alert" className="text-sm text-destructive">Could not load visit rates.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!validRange && <p role="alert" className="text-sm text-destructive">Select both dates. The end date must be on or after the start date.</p>}
        {validRange && !data && !error && !rateError && <p role="status" className="text-sm text-muted-foreground">Loading report…</p>}
        {validRange && data && (finance ? <FinanceLedger patients={patients} visits={data.visitRows} surgeries={data.surgeryRows} services={data.serviceRows} start={start} end={end} /> : <>
          <section className="space-y-2">
            <h3 className="font-semibold">Recorded earnings</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {[
                ["Total", data.totalRevenue],
                ["New visits", data.regularRevenue],
                ["Re-examinations", data.reexamRevenue],
                ["Surgery payments", data.surgeryRevenue],
                ["Service payments", data.serviceRevenue],
              ].map(([label, amount]) => <div key={label} className="rounded-lg border border-border bg-muted/20 p-3">
                <span className="block text-sm text-muted-foreground">{label}</span>
                <strong className="text-lg tabular-nums">{formatPrice(Number(amount))}</strong>
              </div>)}
            </div>
            <p className="text-sm text-muted-foreground">Visit charges count on the visit date. Surgery and service earnings count on the payment date.</p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">Patients and visits</h3>
            <p className="text-sm text-muted-foreground">{data.seen} patients seen · {data.regular} new visits · {data.reexam} re-examinations</p>
            {!data.patientRows.length ? <p className="text-sm text-muted-foreground">No patients with activity in this period.</p> :
            <ReportTable headings={["Patient", "Location", "Last visit", "New visits", "Re-examinations", "Total visits", "Surgeries", "Services", "Recorded earnings"]}>
              {data.patientRows.slice(0, visiblePatients).map((patient) => {
                const totals = data.patientTotals.get(patient.id)
                const regular = totals?.regular ?? 0
                const reexam = totals?.reexam ?? 0
                return <tr key={patient.id}>
                  <td className={cell}><button type="button" className="text-start font-medium text-primary hover:underline" dir="auto" onClick={() => onOpenPatient(patient.id)}>{patient.fullName}</button></td>
                  <td className={cell} dir="auto">{patient.address || "—"}</td>
                  <td className={`${cell} whitespace-nowrap`}>{totals?.lastVisit ? formatDate(totals.lastVisit) : "—"}</td>
                  <td className={cell}>{regular}</td><td className={cell}>{reexam}</td><td className={cell}>{regular + reexam}</td>
                  <td className={cell}>{totals?.surgery ?? 0}</td><td className={cell}>{totals?.service ?? 0}</td>
                  <td className={`${cell} whitespace-nowrap`}>{formatPrice(totals?.earned ?? 0)}</td>
                </tr>
              })}
            </ReportTable>}
            {data.patientRows.length > visiblePatients && <Button type="button" size="sm" variant="outline" onClick={() => setVisiblePatients((previous) => previous + pageSize)}>Show more patients</Button>}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">Visit charges</h3>
            {data.visitRows.length ? <ReportTable headings={["Visit date", "Patient", "Visit type", "Charge"]}>
              {data.visitRows.slice(0, visibleVisits).map(({ visit, price }) => <tr key={visitKey(visit)}>
                <td className={cell}>{formatDate(visit.dateStr)}</td><td className={cell} dir="auto">{visit.patientName}</td>
                <td className={cell}>{billingKind(visit) === "free-reexam" ? "Re-examination" : "New visit"}</td>
                <td className={cell}>{tableAmount(price)}</td>
              </tr>)}
            </ReportTable> : <p className="text-sm text-muted-foreground">No visits in this period.</p>}
            {data.visitRows.length > visibleVisits && <Button type="button" size="sm" variant="outline" onClick={() => setVisibleVisits((previous) => previous + pageSize)}>Show more visits</Button>}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">Surgeries</h3>
            <p className="text-sm text-muted-foreground">{data.surgeriesScheduled} scheduled · {data.surgeriesPaid} paid in this period</p>
            {data.surgeryRows.length ? <ReportTable headings={["Surgery date", "Patient", "Procedure", "Price", "Payment"]}>
              {data.surgeryRows.map((entry) => <tr key={entry.id}>
                <td className={cell}>{formatDate(entry.dateStr)}</td><td className={cell} dir="auto">{entry.patientName}</td>
                <td className={`${cell} min-w-32 whitespace-pre-wrap`} dir="auto">{entry.description}</td>
                <td className={`${cell} whitespace-nowrap`}>{tableAmount(entry.price)}</td>
                <td className={`${cell} whitespace-nowrap`}>{entry.paidAt ? formatDate(clinicPaymentDate(entry.paidAt)) : entry.price === null ? "—" : "Awaiting payment"}</td>
              </tr>)}
            </ReportTable> : <p className="text-sm text-muted-foreground">No surgeries scheduled or paid in this period.</p>}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">Services</h3>
            <p className="text-sm text-muted-foreground">{data.servicesCreated} added · {data.servicesPaid} paid in this period</p>
            {data.serviceRows.length ? <ReportTable headings={["Added", "Patient", "Service", "Price", "Status", "Paid date"]}>
              {data.serviceRows.map((entry) => <tr key={entry.id}>
                <td className={cell}>{formatDate(clinicPaymentDate(entry.createdAt))}</td>
                <td className={cell} dir="auto">{entry.patientName}</td><td className={cell} dir="auto">{entry.name}</td>
                <td className={`${cell} whitespace-nowrap`}>{formatPrice(entry.price)}</td>
                <td className={cell}>{serviceStatus[entry.status]}</td>
                <td className={cell}>{entry.paidAt ? formatDate(clinicPaymentDate(entry.paidAt)) : "—"}</td>
              </tr>)}
            </ReportTable> : <p className="text-sm text-muted-foreground">No services added or paid in this period.</p>}
          </section>
        </>)}
      </div>
    </ScreenPanel>
  )
}

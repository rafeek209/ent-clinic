"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"
import { localIsoDate } from "@/lib/local-date"
import { formatDate, type PatientDirectoryEntry } from "@/lib/patients"
import { subscribeSurgeriesForMonth, type Surgery } from "@/lib/surgeries"
import { fetchVisitsInRange, type PatientVisit } from "@/lib/visits"

const cell = "whitespace-nowrap px-3 py-2"

function tally(visits: PatientVisit[]) {
  let regular = 0
  let reexam = 0
  for (const visit of visits) {
    const isReexam = visit.kind === "free-reexam"
    if (isReexam) reexam++
    else regular++
  }
  return { regular, reexam }
}

export function ClinicStatsDialog({ patients, onClose, onOpenPatient }: {
  patients: PatientDirectoryEntry[]
  onClose: () => void
  onOpenPatient: (patientId: string) => void
}) {
  const [month, setMonth] = useState(() => localIsoDate().slice(0, 7))
  const [visits, setVisits] = useState<PatientVisit[] | null>(null)
  const [surgeries, setSurgeries] = useState<Surgery[] | null>(null)
  const [visitError, setVisitError] = useState(false)
  const [surgeryError, setSurgeryError] = useState(false)
  const [visible, setVisible] = useState(60)

  useEffect(() => {
    let current = true
    setVisits(null)
    setSurgeries(null)
    setVisitError(false)
    setSurgeryError(false)
    setVisible(60)
    const [year, number] = month.split("-").map(Number)
    void fetchVisitsInRange(`${month}-01`, `${month}-31`).then((rows) => {
      if (current) setVisits(rows)
    }).catch(() => { if (current) setVisitError(true) })
    const stop = subscribeSurgeriesForMonth(year, number, setSurgeries, () => setSurgeryError(true))
    return () => { current = false; stop() }
  }, [month])

  const patientVisits = useMemo(() => {
    const groups = new Map<string, PatientVisit[]>()
    for (const visit of visits ?? []) {
      const group = groups.get(visit.patientId) ?? []
      group.push(visit)
      groups.set(visit.patientId, group)
    }
    return groups
  }, [visits])
  const summaries = useMemo(() => patients.map((patient) => {
    const patientHistory = patientVisits.get(patient.id) ?? []
    return { patient, count: patientHistory.length, ...tally(patientHistory) }
  }).sort((a, b) => b.count - a.count || a.patient.fullName.localeCompare(b.patient.fullName)), [patients, patientVisits])
  const totals = tally(visits ?? [])
  const surgeryCounts = new Map<string, number>()
  for (const surgery of surgeries ?? []) {
    surgeryCounts.set(surgery.patientId, (surgeryCounts.get(surgery.patientId) ?? 0) + 1)
  }

  return (
    <ScreenPanel labelledBy="clinic-stats-title" onClose={onClose} maxWidthClass="md:max-w-4xl">
      <header className="flex items-center justify-between border-b border-border p-4">
        <h2 id="clinic-stats-title" className="text-lg font-semibold">Clinic Stats</h2>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </header>
      <div className="flex-1 space-y-5 overflow-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            Month
            <input type="month" value={month} onChange={(event) => {
              if (event.target.value) setMonth(event.target.value)
            }} className="rounded border border-input bg-background p-2" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Patients seen", visits && patientVisits.size],
            ["Total visits", visits && visits.length],
            ["New visits", visits && totals.regular],
            ["Re-examinations", visits && totals.reexam],
            ["Surgery entries", surgeries && surgeries.length],
          ].map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-muted/20 p-3 text-sm">
            <span className="block text-muted-foreground">{label}</span><strong className="text-xl">{value ?? "—"}</strong>
          </div>)}
        </div>
        <section className="space-y-2">
          <h3 className="font-semibold">Patients and visits</h3>
          {visitError ? <p role="alert" className="text-sm text-destructive">Could not load visits.</p> : !visits ? <p role="status" className="text-sm">Loading visits…</p> :
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-start text-sm">
                <thead className="bg-muted/50"><tr>{["Patient", "Location", "Last visit", "New visits", "Re-examinations", "Total visits", "Surgeries"].map((title) => <th key={title} scope="col" className={cell}>{title}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">
                  {summaries.slice(0, visible).map(({ patient, regular, reexam, count }) => <tr key={patient.id}>
                    <td className={cell}><button type="button" className="font-medium text-primary hover:underline" dir="auto" onClick={() => onOpenPatient(patient.id)}>{patient.fullName}</button></td>
                    <td className={cell} dir="auto">{patient.address || "—"}</td>
                    <td className={cell}>{formatDate(patient.lastVisit)}</td>
                    <td className={cell}>{regular}</td><td className={cell}>{reexam}</td><td className={cell}>{count}</td>
                    <td className={cell}>{surgeries ? surgeryCounts.get(patient.id) ?? 0 : "—"}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
          {visits && summaries.length > visible && <Button type="button" variant="outline" onClick={() => setVisible((previous) => previous + 60)}>Show more patients</Button>}
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Surgeries</h3>
          {surgeryError ? <p role="alert" className="text-sm text-destructive">Could not load surgeries.</p> : !surgeries ? <p role="status" className="text-sm">Loading surgeries…</p>
          : surgeries.length === 0 ? <p className="text-sm text-muted-foreground">No surgery entries this month.</p> :
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-start text-sm">
                <thead className="bg-muted/50"><tr>{["Date", "Patient", "Procedure"].map((title) => <th key={title} scope="col" className={cell}>{title}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">{surgeries.map((entry) => <tr key={entry.id}>
                  <td className={cell}>{formatDate(entry.dateStr)}</td><td className={cell} dir="auto">{entry.patientName}</td>
                  <td className="min-w-32 whitespace-pre-wrap px-3 py-2" dir="auto">{entry.description}</td>
                </tr>)}</tbody>
              </table>
            </div>}
        </section>
      </div>
    </ScreenPanel>
  )
}

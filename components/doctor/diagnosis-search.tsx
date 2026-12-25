"use client"

import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { Search, X } from "lucide-react"
import { subscribeVisitDiagnoses, type VisitDiagnosis } from "@/lib/medical-records"
import { formatDate, type Patient } from "@/lib/patients"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"

export function DiagnosisSearch({
  patients,
  onSelect,
  onClose,
}: {
  patients: Patient[]
  onSelect: (patientId: string, visitId: string) => void
  onClose: () => void
}) {
  const [notes, setNotes] = useState<VisitDiagnosis[] | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState("")
  const search = useDeferredValue(query.trim())

  useEffect(() => {
    return subscribeVisitDiagnoses(null, setNotes, () => setError(true))
  }, [])

  const matches = useMemo(() => {
    if (!search || !notes) return []
    const escaped = search.split(/\s+/).map((word) =>
      word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    ).join("\\s+")
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu")
    const patientsById = new Map(patients.map((patient) => [patient.id, patient]))
    return notes.flatMap((note) => {
      const patient = patientsById.get(note.patientId)
      const match = pattern.exec(note.diagnosis)
      if (!patient || !match) return []
      const start = Math.max(0, match.index - 55)
      const end = match.index + match[0].length
      return [{
        note,
        patient,
        before: (start ? "…" : "") + note.diagnosis.slice(start, match.index),
        term: match[0],
        after: note.diagnosis.slice(end, end + 90) + (end + 90 < note.diagnosis.length ? "…" : ""),
      }]
    }).sort((a, b) => b.note.dateStr.localeCompare(a.note.dateStr) || a.patient.fullName.localeCompare(b.patient.fullName))
  }, [notes, search, patients])

  return (
    <ScreenPanel labelledBy="diagnosis-search-title" onClose={onClose} maxWidthClass="md:max-w-2xl">
      <div className="border-b border-border p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="diagnosis-search-title" className="text-lg font-semibold">Search diagnoses</h2>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close diagnosis search">
            <X className="size-5" />
          </Button>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            autoFocus
            type="search"
            aria-label="Search all visit diagnoses"
            placeholder="Enter a word or phrase"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-lg border border-input bg-background py-2 ps-9 pe-3 text-sm"
          />
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {error ? <p role="alert">Could not load diagnoses.</p> :
          !notes ? <p role="status">Loading diagnoses…</p> :
          search && !matches.length ? <p role="status">No matching diagnoses.</p> :
          <ul className="space-y-2">
            {matches.map(({ note, patient, before, term, after }) => (
              <li key={`${patient.id}/${note.visitId}`}>
                <button
                  type="button"
                  onClick={() => onSelect(patient.id, note.visitId)}
                  className="w-full rounded-lg border border-border px-3 py-2.5 text-start hover:bg-accent/50"
                >
                  <span className="flex flex-wrap justify-between gap-1">
                    <span className="font-medium" dir="auto">{patient.fullName}</span>
                    <span className="text-xs font-semibold text-primary">{formatDate(note.dateStr)}</span>
                  </span>
                  <span className="mt-1 block break-words text-sm">
                    {before}<mark className="rounded bg-amber-200 text-amber-950">{term}</mark>{after}
                  </span>
                </button>
              </li>
            ))}
          </ul>}
      </div>
    </ScreenPanel>
  )
}

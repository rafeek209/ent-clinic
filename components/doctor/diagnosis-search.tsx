"use client"

import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { Search, X } from "lucide-react"
import { diagnosisExcerpt, indexDiagnosis, searchDiagnoses } from "@/lib/diagnosis-search"
import { subscribeVisitDiagnoses, type VisitDiagnosis } from "@/lib/medical-records"
import { formatDate, type PatientDirectoryEntry } from "@/lib/patients"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"

const PAGE_SIZE = 50

export function DiagnosisSearch({
  patients,
  onSelect,
  onClose,
}: {
  patients: PatientDirectoryEntry[]
  onSelect: (patientId: string, visitId: string) => void
  onClose: () => void
}) {
  const [notes, setNotes] = useState<VisitDiagnosis[] | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState("")
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const search = useDeferredValue(query.trim())
  const [started, setStarted] = useState(false)

  useEffect(() => {
    if (!started) return
    return subscribeVisitDiagnoses(null, setNotes, () => setError(true))
  }, [started])

  const indexedNotes = useMemo(() => {
    const patientsById = new Map(patients.map((patient) => [patient.id, patient]))
    return (notes ?? []).flatMap((note) => {
      const patient = patientsById.get(note.patientId)
      if (!patient || !note.diagnosis.trim()) return []
      return [indexDiagnosis({ note, patient }, note.diagnosis)]
    })
  }, [notes, patients])

  const matches = useMemo(() => searchDiagnoses(indexedNotes, search).sort((a, b) =>
    b.score - a.score ||
    b.entry.item.note.dateStr.localeCompare(a.entry.item.note.dateStr) ||
    a.entry.item.patient.fullName.localeCompare(b.entry.item.patient.fullName)
  ), [indexedNotes, search])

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
            placeholder="Enter a partial word or phrase"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              if (event.target.value.trim()) setStarted(true)
              setVisibleCount(PAGE_SIZE)
            }}
            className="w-full rounded-lg border border-input bg-background py-2 ps-9 pe-3 text-sm"
          />
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {error ? <p role="alert">Could not load diagnoses.</p> :
          started && !notes ? <p role="status">Loading diagnoses…</p> :
          search && !matches.length ? <p role="status">No matching diagnoses.</p> :
          <ul className="space-y-2">
            {matches.slice(0, visibleCount).map(({ entry, highlights }) => {
              const { note, patient } = entry.item
              const excerpt = diagnosisExcerpt(entry.text, highlights)
              return (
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
                      {excerpt.map((part, index) => part.highlight ? (
                        <mark key={index} className="rounded bg-amber-200 text-amber-950">{part.text}</mark>
                      ) : <span key={index}>{part.text}</span>)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>}
        {visibleCount < matches.length && (
          <Button variant="outline" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
            Show more matches ({matches.length - visibleCount})
          </Button>
        )}
      </div>
    </ScreenPanel>
  )
}

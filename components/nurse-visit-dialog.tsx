"use client"

import { useState } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"
import { NursePrescriptionInput } from "@/components/nurse-prescription-input"
import { VisitPrescriptionPhotos } from "@/components/visit-prescription-photos"
import { formatDate, type PatientDirectoryEntry } from "@/lib/patients"
import { localIsoDate } from "@/lib/local-date"
import type { PatientVisit } from "@/lib/visits"

export function NurseVisitDialog({
  patient,
  visits,
  historyLoading,
  historyUnavailableOffline,
  onSave,
  onClose,
}: {
  patient: PatientDirectoryEntry
  visits: PatientVisit[]
  historyLoading: boolean
  historyUnavailableOffline: boolean
  onSave: (photos: File[], existingVisitId?: string) => Promise<void>
  onClose: () => void
}) {
  const [chosenVisitId, setChosenVisitId] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const today = localIsoDate()
  const todayVisit = visits.find((visit) => visit.dateStr === today)
  const selectedVisit = visits.find((visit) => visit.id === chosenVisitId) ?? todayVisit
  const existingVisitId = selectedVisit?.id
  const chosenDate = selectedVisit?.dateStr ?? today

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave(photos, existingVisitId)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this visit.")
      setSaving(false)
    }
  }

  return (
    <ScreenPanel labelledBy="new-visit-title" onClose={onClose} closeDisabled={saving}>
      <header className="flex items-start justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 id="new-visit-title" className="text-lg font-semibold">{existingVisitId ? "Prescription photos" : "New visit"}</h2>
          <p className="text-sm text-muted-foreground" dir="auto">{patient.fullName} · {formatDate(chosenDate)}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={saving} onClick={onClose}>
          <X className="size-5" />
        </Button>
      </header>
      <form onSubmit={save} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {todayVisit && <p className="text-sm text-muted-foreground">A visit is already recorded for today. You can add photos to it here.</p>}
        {patient.freeReExam && !existingVisitId && (
          <p className="text-sm text-primary">
            Eligible for a free re-examination through {formatDate(patient.reExamWindow?.expiresOn)}. Eligibility is confirmed when the visit syncs.
          </p>
        )}
        {historyLoading && <p role="status" className="text-sm text-muted-foreground">Loading previous visits…</p>}
        {historyUnavailableOffline && (
          <p className="text-sm text-muted-foreground">Open this patient online to save their previous visit dates on this device.</p>
        )}
        {visits.length > 0 && (
          <details className="rounded-lg border border-border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Add photos to a previous visit</summary>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-muted-foreground">
              {visits.map((visit) => (
                <li key={visit.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio" name="photo-visit" value={visit.id}
                      checked={existingVisitId === visit.id} disabled={saving}
                      onChange={() => setChosenVisitId(visit.id)}
                    />
                    {formatDate(visit.dateStr)}{visit.createdAt && ` · ${new Date(visit.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
                    {visit.kind === "free-reexam" ? " · Free re-examination" : ""}
                  </label>
                </li>
              ))}
            </ul>
            {chosenVisitId && chosenVisitId !== todayVisit?.id && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setChosenVisitId("")} disabled={saving}>
                {todayVisit ? "Switch to today's visit" : "Switch to new visit"}
              </Button>
            )}
          </details>
        )}
        {existingVisitId && (
          <VisitPrescriptionPhotos key={`${patient.id}/${existingVisitId}`} patientId={patient.id} visitId={existingVisitId} />
        )}
        <NursePrescriptionInput photos={photos} onChange={setPhotos} disabled={saving} />
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving || Boolean(existingVisitId && !photos.length)}>
            {saving ? "Saving…" : existingVisitId ? "Save photos" : "Record visit"}
          </Button>
        </div>
      </form>
    </ScreenPanel>
  )
}

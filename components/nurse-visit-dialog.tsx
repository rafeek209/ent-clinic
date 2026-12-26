"use client"

import { useState } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"
import { NursePrescriptionInput } from "@/components/nurse-prescription-input"
import { VisitPrescriptionPhotos } from "@/components/visit-prescription-photos"
import { VisitTypePicker } from "@/components/visit-type-picker"
import { useClinicLocale } from "@/components/clinic-locale"
import { isReExamAvailable, type VisitKind } from "@/lib/re-examinations"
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
  onSave: (photos: File[], existingVisitId: string | undefined, requestedKind: VisitKind) => Promise<void>
  onClose: () => void
}) {
  const { t, locale, isNurse } = useClinicLocale()
  const [chosenVisitId, setChosenVisitId] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const today = localIsoDate()
  const todayVisit = visits.find((visit) => visit.dateStr === today)
  const selectedVisit = visits.find((visit) => visit.id === chosenVisitId) ?? todayVisit
  const existingVisitId = selectedVisit?.id
  const chosenDate = selectedVisit?.dateStr ?? today
  const eligible = isReExamAvailable(patient.reExamWindow ?? null, today)
  const [requestedKind, setRequestedKind] = useState<VisitKind | null>(null)
  const visitKind = eligible ? requestedKind : "regular"

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave(photos, existingVisitId, visitKind ?? "regular")
    } catch (reason) {
      setError(!isNurse && reason instanceof Error ? reason.message : "Could not save this visit.")
      setSaving(false)
    }
  }

  return (
    <ScreenPanel labelledBy="new-visit-title" onClose={onClose} closeDisabled={saving}>
      <header className="flex items-start justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 id="new-visit-title" className="text-lg font-semibold">{t(existingVisitId ? "Prescription photos" : "Visit")}</h2>
          <p className="text-sm text-muted-foreground" dir="auto">{patient.fullName} · {formatDate(chosenDate, locale)}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} disabled={saving} onClick={onClose}>
          <X className="size-5" />
        </Button>
      </header>
      <form onSubmit={save} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
        {!existingVisitId && <VisitTypePicker value={visitKind} onChange={setRequestedKind} eligible={eligible} disabled={saving} />}
        {selectedVisit && <p className="text-sm font-medium">{t(selectedVisit.kind === "free-reexam" ? "Re-examination" : "Regular visit")}
        </p>}
        {historyLoading && <p role="status" className="text-sm text-muted-foreground">{t("Loading previous visits…")}</p>}
        {historyUnavailableOffline && (
          <p className="text-sm text-muted-foreground">{t("Open this patient online to save their previous visit dates on this device.")}</p>
        )}
        {visits.length > 0 && (
          <details className="rounded-lg border border-border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Add photos to a previous visit")}</summary>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-muted-foreground">
              {visits.map((visit) => (
                <li key={visit.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio" name="photo-visit" value={visit.id}
                      checked={existingVisitId === visit.id} disabled={saving}
                      onChange={() => setChosenVisitId(visit.id)}
                    />
                    {formatDate(visit.dateStr, locale)}{visit.createdAt && ` · ${new Date(visit.createdAt).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}`}
                    {" · "}{t(visit.kind === "free-reexam" ? "Re-examination" : "Regular visit")}
                  </label>
                </li>
              ))}
            </ul>
            {chosenVisitId && chosenVisitId !== todayVisit?.id && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setChosenVisitId("")} disabled={saving}>
                {t(todayVisit ? "Switch to today's visit" : "Switch to new visit")}
              </Button>
            )}
          </details>
        )}
        {existingVisitId && (
          <VisitPrescriptionPhotos key={`${patient.id}/${existingVisitId}`} patientId={patient.id} visitId={existingVisitId} />
        )}
        <NursePrescriptionInput photos={photos} onChange={setPhotos} disabled={saving} />
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{t("Cancel")}</Button>
          <Button type="submit" disabled={saving || (existingVisitId ? !photos.length : !visitKind)}>
            {t(saving ? "Saving…" : existingVisitId ? "Save photos" : "Record visit")}
          </Button>
        </div>
      </form>
    </ScreenPanel>
  )
}

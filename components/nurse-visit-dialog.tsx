"use client"

import { useEffect, useState } from "react"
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
  const [photos, setPhotos] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [today] = useState(() => localIsoDate())
  const selectedVisit = visits.find((visit) => visit.dateStr === today)
  const existingVisitId = selectedVisit?.id
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!saving && today !== localIsoDate()) onClose()
    }, 20000)
    return () => window.clearInterval(timer)
  }, [today, saving, onClose])
  const alreadyRecorded = Boolean(existingVisitId) || (patient.lastVisit === today && (historyUnavailableOffline || historyLoading))
  const eligible = isReExamAvailable(patient.reExamWindow ?? null, today)
  const [requestedKind, setRequestedKind] = useState<VisitKind | null>(null)
  const visitKind = eligible ? requestedKind : "regular"

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (today !== localIsoDate()) return onClose()
    if (saving || (alreadyRecorded ? !photos.length : !visitKind)) return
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
          <p className="text-sm text-muted-foreground" dir="auto">{patient.fullName} · {formatDate(today, locale)}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Close")} disabled={saving} onClick={onClose}>
          <X className="size-5" />
        </Button>
      </header>
      <form onSubmit={save} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
        {!alreadyRecorded && <VisitTypePicker value={visitKind} onChange={setRequestedKind} eligible={eligible} disabled={saving} />}
        {selectedVisit && <p className="text-sm font-medium">{t(selectedVisit.kind === "free-reexam" ? "Re-examination" : "Regular visit")}
        </p>}
        {historyLoading && !existingVisitId && <p role="status" className="text-sm text-muted-foreground">{t("Loading today’s visit…")}</p>}
        {historyUnavailableOffline && patient.lastVisit === today && !existingVisitId && (
          <p className="text-sm text-muted-foreground">{t("Connect to open today’s visit.")}</p>
        )}
        {existingVisitId && (
          <VisitPrescriptionPhotos key={`${patient.id}/${existingVisitId}`} patientId={patient.id} visitId={existingVisitId} />
        )}
        <NursePrescriptionInput optional={!alreadyRecorded} photos={photos} onChange={setPhotos} disabled={saving} />
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{t("Cancel")}</Button>
          <Button type="submit" disabled={saving || (alreadyRecorded ? !photos.length : !visitKind)}>
            {t(saving ? "Saving…" : alreadyRecorded ? "Save photos" : visitKind === "free-reexam" ? "Record re-examination" : "Record visit")}
          </Button>
        </div>
      </form>
    </ScreenPanel>
  )
}

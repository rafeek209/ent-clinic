"use client"

import { MapPin, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useClinicLocale } from "@/components/clinic-locale"
import type { PatientDirectoryEntry } from "@/lib/patients"

export function PatientTable({ patients, onEdit, onNewVisit }: {
  patients: PatientDirectoryEntry[]
  onEdit?: (patient: PatientDirectoryEntry) => void
  onNewVisit: (patient: PatientDirectoryEntry) => void
}) {
  const { t } = useClinicLocale()
  if (!patients.length) {
    return <p className="rounded-xl border border-dashed border-border bg-card py-12 text-center text-sm">{t("No patients found")}</p>
  }
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      {patients.map((patient) => (
        <li key={patient.id} className="flex flex-wrap items-start justify-between gap-2 p-3 sm:items-center sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span dir="auto" className="font-medium break-words">{patient.fullName}</span>
              {patient.freeReExam && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">{t("Re-examination available")}</span>}
            </div>
            {patient.address && <span className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" /><span dir="auto">{patient.address}</span>
            </span>}
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => onNewVisit(patient)}>{t("Visit")}</Button>
            {onEdit && <Button type="button" size="sm" variant="outline" onClick={() => onEdit(patient)}><Pencil className="size-3.5" /> {t("Edit")}</Button>}
          </div>
        </li>
      ))}
    </ul>
  )
}

"use client"

import { useEffect, useState } from "react"
import { X, Loader2, AlertCircle, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { currentAge, emptyPatient, type Patient } from "@/lib/patients"
import { localIsoDate } from "@/lib/local-date"
import { NursePrescriptionInput } from "@/components/nurse-prescription-input"
import { useClinicLocale } from "@/components/clinic-locale"
import { ScreenPanel } from "@/components/screen-panel"

type PatientFormDialogProps = {
  open: boolean
  /** When provided, the dialog is in "edit" mode and pre-fills the form. */
  patient: Patient | null
  allowPrescriptionPhotos?: boolean
  onClose: () => void
  onSubmit: (values: Omit<Patient, "id">, id?: string, photos?: File[]) => Promise<void> | void
}

export function PatientFormDialog({
  open,
  patient,
  allowPrescriptionPhotos = false,
  onClose,
  onSubmit,
}: PatientFormDialogProps) {
  const { t, isNurse } = useClinicLocale()
  const [values, setValues] = useState<Omit<Patient, "id">>(emptyPatient)
  const [ageInput, setAgeInput] = useState({ age: "", ageMonths: "" })
  const [photos, setPhotos] = useState<File[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Sync form values whenever the dialog opens for a new/edited patient.
  useEffect(() => {
    if (open) {
      setPhotos([])
      const today = localIsoDate()
      const current = currentAge(patient ?? emptyPatient, today)
      setAgeInput({
        age: patient && (current.age || !current.ageMonths) ? String(current.age) : "",
        ageMonths: current.ageMonths ? String(current.ageMonths) : "",
      })
      setError(null)
      setIsSaving(false)
      if (patient) {
        setValues({
          fullName: patient.fullName,
          ...current,
          address: patient.address,
          phones: patient.phones?.some((phone) => phone !== "N/A") ? patient.phones.filter((phone) => phone !== "N/A") : [""],
          job: patient.job,
          lastVisit: patient.lastVisit || today,
          freeReExam: Boolean(patient.freeReExam),
        })
      } else {
        setValues({
          ...emptyPatient,
          phones: [""],
          lastVisit: today,
          freeReExam: false,
        })
      }
    }
  }, [open, patient])

  if (!open) return null

  const isEditing = Boolean(patient)

  function handleChange(key: keyof Omit<Patient, "id" | "phones">, raw: unknown) {
    setValues((prev) => ({
      ...prev,
      [key]: raw,
    }))
  }

  function handlePhoneChange(index: number, val: string) {
    setValues((prev) => {
      const nextPhones = [...prev.phones]
      const numbers = val.split(/[,،;؛\n]/)
      nextPhones.splice(index, 1, ...numbers.map((number) => number.trimStart()))
      return { ...prev, phones: nextPhones }
    })
  }

  function handleAddPhone() {
    setValues((prev) => ({
      ...prev,
      phones: [...prev.phones, ""],
    }))
  }

  function handleRemovePhone(index: number) {
    setValues((prev) => {
      if (prev.phones.length <= 1) return prev
      return {
        ...prev,
        phones: prev.phones.filter((_, i) => i !== index),
      }
    })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setIsSaving(true)

    const fullName = values.fullName.trim()
    const job = values.job.trim()
    const address = values.address.trim()
    if (!ageInput.age && !ageInput.ageMonths) {
      setError("Enter an age in years or months.")
      setIsSaving(false)
      return
    }
    if (Number(ageInput.age) > 130 || Number(ageInput.ageMonths) > 11) {
      setError("Enter 0–130 years and 0–11 months.")
      setIsSaving(false)
      return
    }
    if (!fullName || !job || !address) {
      setError("Please fill in the patient name, job, and address.")
      setIsSaving(false)
      return
    }

    const age = Number(ageInput.age)
    const ageMonths = Number(ageInput.ageMonths)
    const unchanged = patient && age === values.age && ageMonths === values.ageMonths
    try {
      await onSubmit(
        {
          ...values,
          age: unchanged ? patient.age : age,
          ageMonths: unchanged ? patient.ageMonths : ageMonths,
          ageRecordedOn: unchanged ? patient.ageRecordedOn : localIsoDate(),
          fullName,
          job,
          address,
        },
        patient?.id,
        photos,
      )
    } catch (err: unknown) {
      console.error("Save patient error:", err)
      setError(!isNurse && err instanceof Error ? err.message : "Could not save this patient. Please try again.")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <ScreenPanel labelledBy="patient-form-title" onClose={onClose} closeDisabled={isSaving}>
        <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6 sm:py-4">
          <h2 id="patient-form-title" className="text-lg font-semibold text-card-foreground text-balance">
            {t(isEditing ? "Edit Patient Details" : "Add New Patient")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label={t("Close")}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{t(error)}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Full Name */}
            <div className="sm:col-span-2">
              <label htmlFor="fullName" className="mb-1.5 block text-sm font-medium text-foreground">{t("Full Name")}</label>
              <input
                id="fullName"
                type="text"
                required
                disabled={isSaving}
                value={values.fullName}
                placeholder={t("e.g. Jane Doe")}
                onChange={(e) => handleChange("fullName", e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
              />
            </div>

            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium">{t("Age")}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["age", "ageMonths"] as const).map((field) => (
                  <label key={field} className="space-y-1 text-xs text-muted-foreground">
                    <span>{t(field === "age" ? "Years" : "Months")}</span>
                    <input id={field} type="text" inputMode="numeric" pattern={field === "age" ? "[0-9]{1,3}" : "0?[0-9]|1[01]"} disabled={isSaving} placeholder="0"
                      value={ageInput[field]}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
                        setAgeInput({ ...ageInput, [field]: digits })
                      }}
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground" />
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Job */}
            <div>
              <label htmlFor="job" className="mb-1.5 block text-sm font-medium text-foreground">{t("Job")}</label>
              <input
                id="job"
                type="text"
                required
                disabled={isSaving}
                value={values.job}
                placeholder={t("e.g. Teacher")}
                onChange={(e) => handleChange("job", e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
              />
            </div>

            {/* Address */}
            <div className="sm:col-span-2">
              <label htmlFor="address" className="mb-1.5 block text-sm font-medium text-foreground">{t("Address")}</label>
              <input
                id="address"
                type="text"
                required
                disabled={isSaving}
                value={values.address}
                placeholder={t("Street, City")}
                onChange={(e) => handleChange("address", e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
              />
            </div>

            {/* Last Visit Date */}
            {!isEditing && !isNurse && (
              <div className="sm:col-span-2">
                <label htmlFor="lastVisit" className="mb-1.5 block text-sm font-medium text-foreground">{t("First visit date")}</label>
                <input
                  id="lastVisit"
                  type="date"
                  max={localIsoDate()}
                  required
                  disabled={isSaving}
                  value={values.lastVisit || ""}
                  onChange={(e) => handleChange("lastVisit", e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
                />
              </div>
            )}

            {/* Multiple Phone Numbers */}
            <div className="sm:col-span-2 space-y-2">
              <label className="block text-sm font-medium text-foreground">{t("Phone Numbers")}</label>
              {values.phones.map((phone, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="tel" dir="ltr"
                    required={idx === 0}
                    disabled={isSaving}
                    value={phone}
                    placeholder={`${t("Phone")} ${idx + 1}`}
                    onChange={(e) => handlePhoneChange(idx, e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
                  />
                  {values.phones.length > 1 && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRemovePhone(idx)}
                      title={t("Remove phone number")}
                      className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
                onClick={handleAddPhone}
                className="mt-1 bg-transparent text-xs"
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />{t("Add Phone Number")}</Button>
            </div>

            {allowPrescriptionPhotos && !isEditing && (
              <div className="sm:col-span-2">
                <NursePrescriptionInput photos={photos} onChange={setPhotos} disabled={isSaving} />
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-col-reverse gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving} className="w-full sm:w-auto">{t("Cancel")}</Button>
            <Button type="submit" disabled={isSaving} className="w-full sm:w-auto">
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  {t("Saving…")}
                </>
              ) : isEditing ? (
                t("Save Changes")
              ) : (
                t("Save Patient")
              )}
            </Button>
          </div>
        </form>
    </ScreenPanel>
  )
}

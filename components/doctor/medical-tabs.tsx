"use client"

import { useState, useEffect } from "react"
import {
  FlaskConical,
  FileText,
  FileClock,
  Pill,
  Camera,
  Printer,
  Save,
  Plus,
  Activity,
  Loader2,
  CheckCircle2,
  Pencil,
  Trash2,
  AlertTriangle,
  Calendar,
  AlertCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { MultiImageUpload } from "@/components/doctor/multi-image-upload"
import { PhotoSourceButtons } from "@/components/doctor/photo-source-buttons"
import { ScreenPanel } from "@/components/screen-panel"
import { VisitPrescriptionPhotos } from "@/components/visit-prescription-photos"
import { CloudImage } from "@/components/doctor/cloud-image"
import type { ImageGalleryField, MedicalRecord } from "@/lib/medical-records"
import {
  scheduleSurgery,
  updateSurgery,
  markSurgeryPaid,
  deleteSurgery,
  subscribeSurgeriesForPatient,
  type Surgery,
} from "@/lib/surgeries"
import { formatDate } from "@/lib/patients"
import { localIsoDate } from "@/lib/local-date"
import { formatPrice, parsePrice, priceInput } from "@/lib/money"
import { PatientServices } from "@/components/doctor/patient-services"
import { VisitCharge } from "@/components/doctor/visit-charge"
import type { PatientVisit } from "@/lib/visits"

type TabKey = "diagnosis" | "investigations" | "history" | "prescriptions" | "examinations" | "surgery" | "services"

const TABS: { key: TabKey; label: string; icon: typeof FlaskConical }[] = [
  { key: "diagnosis", label: "Diagnosis", icon: FileText },
  { key: "investigations", label: "Investigations", icon: FlaskConical },
  { key: "history", label: "History", icon: FileClock },
  { key: "prescriptions", label: "Prescriptions", icon: Pill },
  { key: "examinations", label: "Examinations", icon: Camera },
  { key: "surgery", label: "Surgery", icon: Activity },
  { key: "services", label: "Services & billing", icon: Pill },
]

type MedicalTabsProps = {
  record: MedicalRecord
  diagnosisRequest: number
  patientName?: string
  visit?: PatientVisit
  previousDiagnoses: { id: string; dateStr: string; diagnosis: string }[]
  onOpenVisit: (visitId: string) => void
  onChange: (record: MedicalRecord) => void
  onSave: (record: MedicalRecord) => void
  onUploadImages: (field: ImageGalleryField, files: File[]) => void
  onRemoveGalleryImage: (field: ImageGalleryField, photoId: string) => void
  onUploadExamPhoto: (files: File[]) => void
  onRemoveExamPhoto: (examId: string) => void
  onPrintPrescription: (record: MedicalRecord) => void
  isSaving?: boolean
  saveSuccessMsg?: boolean
  uploadError?: string | null
  uploadingField?: string | null
}

export function MedicalTabs({
  record,
  diagnosisRequest,
  patientName = "Patient",
  visit,
  previousDiagnoses,
  onOpenVisit,
  onChange,
  onSave,
  onUploadImages,
  onRemoveGalleryImage,
  onUploadExamPhoto,
  onRemoveExamPhoto,
  onPrintPrescription,
  isSaving = false,
  saveSuccessMsg = false,
  uploadError = null,
  uploadingField = null,
}: MedicalTabsProps) {
  const [active, setActive] = useState<TabKey>(record.visitId ? "diagnosis" : "investigations")
  const [diagnosisSource, setDiagnosisSource] = useState("")
  const sourceVisit = previousDiagnoses.find((visit) => visit.id === record.continuedFromVisitId)

  useEffect(() => {
    if (record.visitId) setActive("diagnosis")
  }, [diagnosisRequest, record.visitId])

  // Surgery tab state
  const todayStr = localIsoDate()
  const [patientSurgeries, setPatientSurgeries] = useState<Surgery[]>([])
  const [loadingSurgeries, setLoadingSurgeries] = useState(true)
  const [surgeryError, setSurgeryError] = useState<string | null>(null)

  // Form state (both for creation and editing)
  const [editingSurgeryId, setEditingSurgeryId] = useState<string | null>(null)
  const [surgeryDesc, setSurgeryDesc] = useState("")
  const [surgeryDate, setSurgeryDate] = useState(todayStr)
  const [surgeryPrice, setSurgeryPrice] = useState("")
  const [payingSurgery, setPayingSurgery] = useState<string | null>(null)
  const [savingSurgery, setSavingSurgery] = useState(false)
  const [surgerySavedMsg, setSurgerySavedMsg] = useState(false)
  const [showForm, setShowForm] = useState(false)

  // Delete confirmation modal state
  const [deletingSurgery, setDeletingSurgery] = useState<Surgery | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const editingPaidSurgery = patientSurgeries.some((item) => item.id === editingSurgeryId && item.paidAt)

  // Subscribe to surgeries for active patient
  useEffect(() => {
    if (!record.patientId || active !== "surgery") return

    setLoadingSurgeries(true)
    setSurgeryError(null)
    const unsubscribe = subscribeSurgeriesForPatient(
      record.patientId,
      (list) => {
        setPatientSurgeries(list)
        setLoadingSurgeries(false)
      },
      () => {
        setSurgeryError("Could not load surgeries for this patient.")
        setLoadingSurgeries(false)
      }
    )

    return () => unsubscribe()
  }, [active, record.patientId])

  function handleStartNewSurgery() {
    setEditingSurgeryId(null)
    setSurgeryDesc("")
    setSurgeryDate(todayStr)
    setSurgeryPrice("")
    setShowForm(true)
  }

  function handleStartEditSurgery(s: Surgery) {
    setEditingSurgeryId(s.id)
    setSurgeryDesc(s.description)
    setSurgeryDate(s.dateStr || todayStr)
    setSurgeryPrice(priceInput(s.price))
    setShowForm(true)
  }

  function handleCancelForm() {
    setEditingSurgeryId(null)
    setSurgeryDesc("")
    setSurgeryDate(todayStr)
    setSurgeryPrice("")
    setShowForm(false)
  }

  async function handleSaveSurgery(e: React.FormEvent) {
    e.preventDefault()
    const price = parsePrice(surgeryPrice)
    if (!surgeryDesc.trim() || !surgeryDate || price === null) return

    setSavingSurgery(true)
    setSurgeryError(null)
    setSurgerySavedMsg(false)
    try {
      if (editingSurgeryId) {
        await updateSurgery(editingSurgeryId, surgeryDesc, surgeryDate, price)
      } else {
        await scheduleSurgery(record.patientId, patientName, surgeryDesc, surgeryDate, price)
      }
      setSurgerySavedMsg(true)
      handleCancelForm()
      setTimeout(() => setSurgerySavedMsg(false), 4000)
    } catch (err) {
      console.error("Error saving surgery:", err)
      setSurgeryError("Could not save this surgery. Please try again.")
    } finally {
      setSavingSurgery(false)
    }
  }

  async function handleSurgeryPayment(surgery: Surgery) {
    if (surgery.price === null || payingSurgery ||
      !window.confirm(`Record ${formatPrice(surgery.price)} received for this surgery?`)) return
    setPayingSurgery(surgery.id)
    setSurgeryError(null)
    try {
      await markSurgeryPaid(surgery)
    } catch {
      setSurgeryError("Could not record payment. Check the current surgery price and try again.")
    } finally {
      setPayingSurgery(null)
    }
  }

  async function handleConfirmDelete() {
    if (!deletingSurgery) return
    setIsDeleting(true)
    try {
      await deleteSurgery(deletingSurgery.id)
      setDeletingSurgery(null)
    } catch (err) {
      console.error("Error deleting surgery:", err)
      setSurgeryError("Could not delete this surgery. Please try again.")
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <fieldset disabled={isSaving || Boolean(uploadingField)} className="min-w-0">
      {/* Notifications / Errors */}
      {uploadError && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-600 dark:text-amber-400 border border-amber-500/20">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {saveSuccessMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Medical record changes saved successfully to Firestore!</span>
        </div>
      )}

      {/* Tab triggers */}
      <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1" role="tablist" aria-label="Medical record sections">
        {TABS.filter((tab) => record.visitId || tab.key !== "diagnosis").map((tab) => {
          const Icon = tab.icon
          const isActive = active === tab.key
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={isActive}
              onClick={() => setActive(tab.key)}
              className={`flex shrink-0 items-center gap-2 rounded-t-lg px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 ${
                isActive
                  ? "border-b-2 border-primary bg-primary/5 text-primary"
                  : "border-b-2 border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </button>
          )
        })}
      </div>

      <div className="py-6">
        {active === "diagnosis" && (
          <div className="grid gap-4">
            <div className="grid gap-2 text-sm font-medium">
              <label htmlFor="visit-reason">Reason for visit</label>
              <textarea
                id="visit-reason"
                rows={2}
                value={record.visitReason}
                onChange={(event) => onChange({ ...record, visitReason: event.target.value })}
                className="w-full resize-y rounded-lg border border-input bg-background p-3 font-normal"
              />
            </div>
            {previousDiagnoses.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="grid gap-2 text-sm font-medium">
                  <label htmlFor="previous-diagnosis">Previous diagnosis</label>
                  <select
                    id="previous-diagnosis"
                    value={diagnosisSource}
                    onChange={(event) => setDiagnosisSource(event.target.value)}
                    className="rounded-lg border border-input bg-background px-3 py-2 font-normal"
                  >
                    <option value="">Select a visit</option>
                    {previousDiagnoses.map((item) => (
                      <option key={item.id} value={item.id}>{formatDate(item.dateStr)} · {item.diagnosis.trim().slice(0, 55)}</option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!diagnosisSource}
                  onClick={() => {
                    const previous = previousDiagnoses.find((item) => item.id === diagnosisSource)
                    if (!previous) return
                    if (record.diagnosis.trim() && !window.confirm("Replace the current diagnosis text with the selected visit's diagnosis?")) return
                    onChange({ ...record, diagnosis: previous.diagnosis, continuedFromVisitId: previous.id })
                  }}
                >
                  Continue diagnosis
                </Button>
              </div>
            )}
            {sourceVisit && (
              <button
                type="button"
                className="justify-self-start text-xs text-primary underline underline-offset-2"
                onClick={() => onOpenVisit(sourceVisit.id)}
              >
                View source visit from {formatDate(sourceVisit.dateStr)}
              </button>
            )}
            <div className="grid gap-2 text-sm font-medium">
              <label htmlFor="visit-diagnosis">Diagnosis</label>
              <textarea
                id="visit-diagnosis"
                rows={10}
                value={record.diagnosis}
                onChange={(event) => onChange({ ...record, diagnosis: event.target.value })}
                className="w-full resize-y rounded-lg border border-input bg-background p-3 font-normal leading-relaxed"
              />
            </div>
            <Button type="button" variant="outline" className="justify-self-start" onClick={() => setActive("prescriptions")}>
              View prescription photos
            </Button>
          </div>
        )}

        {active === "investigations" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <label htmlFor="lab-notes" className="mb-2 block text-sm font-medium text-foreground">
                Lab Notes
              </label>
              <textarea
                id="lab-notes"
                value={record.labNotes}
                onChange={(e) => onChange({ ...record, labNotes: e.target.value })}
                rows={10}
                placeholder="Enter lab results and investigation notes..."
                className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm leading-relaxed outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <MultiImageUpload
              label="Upload X-Ray / Test Images"
              photos={record.xrayImages || []}
              uploading={uploadingField === "xrayImages"}
              removingId={uploadingField?.startsWith("remove:xrayImages:") ? uploadingField.slice("remove:xrayImages:".length) : null}
              onUpload={(files) => onUploadImages("xrayImages", files)}
              onRemove={(photoId) => onRemoveGalleryImage("xrayImages", photoId)}
              alt="Uploaded X-ray or test image"
            />
          </div>
        )}

        {active === "history" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <label htmlFor="history" className="mb-2 block text-sm font-medium text-foreground">
                Medical History &amp; Previous Surgeries
              </label>
              <textarea
                id="history"
                value={record.history}
                onChange={(e) => onChange({ ...record, history: e.target.value })}
                rows={14}
                placeholder="Document the patient's medical history, chronic conditions, previous surgeries, allergies, and family history..."
                className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm leading-relaxed outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <MultiImageUpload
              label="Upload History Documents / Images"
              photos={record.historyImages || []}
              uploading={uploadingField === "historyImages"}
              removingId={uploadingField?.startsWith("remove:historyImages:") ? uploadingField.slice("remove:historyImages:".length) : null}
              onUpload={(files) => onUploadImages("historyImages", files)}
              onRemove={(photoId) => onRemoveGalleryImage("historyImages", photoId)}
              alt="Uploaded medical history document"
            />
          </div>
        )}

        {active === "prescriptions" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <MultiImageUpload
              label="Upload Old Prescriptions"
              photos={record.oldPrescriptionImages || []}
              uploading={uploadingField === "oldPrescriptionImages"}
              removingId={uploadingField?.startsWith("remove:oldPrescriptionImages:") ? uploadingField.slice("remove:oldPrescriptionImages:".length) : null}
              onUpload={(files) => onUploadImages("oldPrescriptionImages", files)}
              onRemove={(photoId) => onRemoveGalleryImage("oldPrescriptionImages", photoId)}
              alt="Uploaded previous prescription"
            />
            <div>
              <label htmlFor="prescription" className="mb-2 block text-sm font-medium text-foreground">
                New Digital Prescription
              </label>
              <textarea
                id="prescription"
                value={record.newPrescription}
                onChange={(e) => onChange({ ...record, newPrescription: e.target.value })}
                rows={8}
                placeholder="Rx — write medication name, dosage, frequency, and duration..."
                className="w-full resize-y rounded-lg border border-input bg-background p-3 font-mono text-sm leading-relaxed outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
              <Button type="button" variant="outline" className="mt-3 bg-transparent" onClick={() => onPrintPrescription(record)}>
                <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
                Print
              </Button>
            </div>
            {record.visitId && <VisitPrescriptionPhotos key={`${record.patientId}/${record.visitId}`} patientId={record.patientId} visitId={record.visitId} />}
          </div>
        )}

        {active === "examinations" && (
          <div>
            <div className="mb-6">
              <label htmlFor="exam-notes" className="mb-2 block text-sm font-medium text-foreground">
                Examination Notes
              </label>
              <textarea
                id="exam-notes"
                value={record.examinationNotes}
                onChange={(e) => onChange({ ...record, examinationNotes: e.target.value })}
                rows={5}
                placeholder="Write down physical examination findings..."
                className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm leading-relaxed outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <div className="mb-4">
              <p className="text-sm text-muted-foreground">Examination photo gallery</p>
              <PhotoSourceButtons
                onFiles={onUploadExamPhoto}
                uploadLabel="Upload Examination Photos"
                uploading={uploadingField === "examinations"}
              />
            </div>
            {record.examinations.length === 0 ? (
              <div className="flex h-40 items-center justify-center rounded-lg border-2 border-dashed border-border bg-muted/40 text-sm text-muted-foreground">
                No examination photos yet
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {record.examinations.map((exam) => (
                  <div key={exam.id} className="rounded-lg border border-border bg-card p-2">
                    <div className="flex h-40 items-center justify-center overflow-hidden rounded-md bg-muted">
                      {exam.url ? (
                        <CloudImage
                          src={exam.url}
                          alt={exam.description || "Examination photo"}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Camera className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
                      )}
                    </div>
                    <input
                      type="text"
                      value={exam.description}
                      placeholder="Add a description..."
                      onChange={(e) =>
                        onChange({
                          ...record,
                          examinations: record.examinations.map((x) =>
                            x.id === exam.id ? { ...x, description: e.target.value } : x,
                          ),
                        })
                      }
                      className="mt-2 w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                    />
                    <button
                      type="button"
                      disabled={uploadingField === "examinations" || uploadingField === `remove:${exam.id}`}
                      onClick={() => onRemoveExamPhoto(exam.id)}
                      className="mt-2 text-xs font-medium text-destructive hover:underline disabled:opacity-50"
                    >
                      {uploadingField === `remove:${exam.id}` ? "Removing photo..." : "Remove photo"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {active === "services" && (
          <div className="space-y-5">
            {visit && <VisitCharge visit={visit} />}
            <PatientServices patientId={record.patientId} patientName={patientName} visitId={record.visitId} />
          </div>
        )}

        {/* Surgery Tab */}
        {active === "surgery" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
              <div>
                <h3 className="text-base font-semibold text-foreground">Scheduled Surgeries for {patientName}</h3>
              </div>
              {!showForm && (
                <Button onClick={handleStartNewSurgery} size="sm">
                  <Plus className="mr-1.5 h-4 w-4" />
                  Schedule Surgery
                </Button>
              )}
            </div>

            {surgeryError && (
              <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{surgeryError}</span>
              </div>
            )}

            {surgerySavedMsg && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Surgery saved successfully! Updated on Doctor Calendar.</span>
              </div>
            )}

            {/* Form for Creating / Editing Surgery */}
            {showForm && (
              <form onSubmit={handleSaveSurgery} className="rounded-xl border border-border bg-card p-6 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <h4 className="text-sm font-semibold text-foreground">
                    {editingSurgeryId ? "Edit Surgery Entry" : "Schedule New Surgery"}
                  </h4>
                  <button
                    type="button"
                    onClick={handleCancelForm}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>

                <div>
                  <label htmlFor="surgery-date" className="mb-1.5 block text-sm font-medium text-foreground">
                    Surgery Date
                  </label>
                  <input
                    id="surgery-date"
                    type="date"
                    required
                    disabled={savingSurgery}
                    value={surgeryDate}
                    onChange={(e) => setSurgeryDate(e.target.value)}
                    className="w-full max-w-xs rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                  />
                </div>

                <label className="block max-w-xs space-y-1.5 text-sm font-medium">
                  <span>Surgery price (EGP)</span>
                  <input inputMode="decimal" value={surgeryPrice} onChange={(e) => setSurgeryPrice(e.target.value)}
                    required readOnly={editingPaidSurgery} disabled={savingSurgery}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2" />
                </label>

                <div>
                  <label htmlFor="surgery-desc" className="mb-1.5 block text-sm font-medium text-foreground">
                    Surgery Description &amp; Surgical Notes
                  </label>
                  <textarea
                    id="surgery-desc"
                    required
                    value={surgeryDesc}
                    onChange={(e) => setSurgeryDesc(e.target.value)}
                    disabled={savingSurgery}
                    rows={5}
                    placeholder="Describe the procedure, preparation instructions, anesthesia type, or surgical goals..."
                    className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm leading-relaxed outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCancelForm}
                    disabled={savingSurgery}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={savingSurgery || !surgeryDesc.trim() || !surgeryDate || parsePrice(surgeryPrice) === null}
                  >
                    {savingSurgery ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving Surgery...
                      </>
                    ) : (
                      <>
                        <Save className="mr-2 h-4 w-4" />
                        {editingSurgeryId ? "Update Surgery" : "Schedule Surgery"}
                      </>
                    )}
                  </Button>
                </div>
              </form>
            )}

            {/* List of Previously Scheduled Surgeries */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Surgery History &amp; Upcoming Operations ({patientSurgeries.length})
              </h4>

              {loadingSurgeries ? (
                <div className="flex h-32 items-center justify-center rounded-xl border border-border bg-card">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : patientSurgeries.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card py-10 text-center text-muted-foreground">
                  <Activity className="h-8 w-8 mb-2 opacity-40" />
                  <p className="text-sm font-medium text-foreground">No surgeries recorded for this patient</p>
                </div>
              ) : (
                patientSurgeries.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 shadow-xs hover:border-primary/40 transition-colors"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDate(s.dateStr)}
                        </span>
                        <span className="text-sm font-medium">{s.price === null ? "Unpriced" : formatPrice(s.price)}</span>
                        {s.price !== null && <span className="text-xs text-muted-foreground">{s.paidAt ? "Paid" : "Awaiting payment"}</span>}
                      </div>
                      <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap pt-1">
                        {s.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-border">
                      {s.price !== null && !s.paidAt && (
                        <Button type="button" size="sm" disabled={Boolean(payingSurgery)} onClick={() => void handleSurgeryPayment(s)}>Mark paid</Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleStartEditSurgery(s)}
                        className="bg-transparent"
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDeletingSurgery(s)}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30"
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Deletion Confirmation Modal */}
            {deletingSurgery && (
              <ScreenPanel
                labelledBy="delete-surgery-title"
                onClose={() => setDeletingSurgery(null)}
                closeDisabled={isDeleting}
                maxWidthClass="md:max-w-md"
              >
                <div className="flex flex-1 flex-col justify-center p-6">
                  <div className="mb-3 flex items-center gap-3 text-destructive">
                    <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10">
                      <AlertTriangle className="size-5" />
                    </div>
                    <h3 id="delete-surgery-title" className="text-lg font-semibold text-foreground">Confirm Deletion</h3>
                  </div>
                  <p className="mb-6 text-sm text-muted-foreground">
                    Are you sure you want to delete this surgery scheduled for <strong className="text-foreground">{formatDate(deletingSurgery.dateStr)}</strong>?
                    {deletingSurgery.paidAt && " Its payment will also be removed from earnings."} This cannot be undone.
                  </p>
                  <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
                    <Button
                      variant="outline"
                      onClick={() => setDeletingSurgery(null)}
                      disabled={isDeleting}
                      className="w-full sm:w-auto"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleConfirmDelete}
                      disabled={isDeleting}
                      className="w-full bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:w-auto"
                    >
                      {isDeleting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                      Confirm Delete
                    </Button>
                  </div>
                </div>
              </ScreenPanel>
            )}
          </div>
        )}
      </div>

      <div id="prescription-print" className="hidden print:block">
        <h1 className="text-xl font-semibold">{patientName}</h1>
        <p className="mt-4 whitespace-pre-wrap font-mono text-sm">
          {record.newPrescription || "No prescription written."}
        </p>
      </div>

      {/* Save bar for other tabs */}
      {active !== "surgery" && active !== "services" && (
        <div className="flex justify-end border-t border-border pt-4">
          <Button type="button" disabled={isSaving} onClick={() => onSave(record)} className="w-full sm:w-auto">
            {isSaving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving to Firestore...
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" aria-hidden="true" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      )}
    </fieldset>
  )
}


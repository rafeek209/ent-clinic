"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { LogOut, UserRound, Pencil, Loader2, ShieldAlert, Calendar as CalendarIcon, CheckCircle2, FileText, ArrowLeft, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DiagnosisSearch } from "@/components/doctor/diagnosis-search"
import { VisitHistory } from "@/components/doctor/visit-history"
import { grantPatientReExam, recordPatientVisit, subscribePatientVisits, type PatientVisit } from "@/lib/visits"
import { localIsoDate } from "@/lib/local-date"
import { MedicalTabs } from "@/components/doctor/medical-tabs"
import { PatientFormDialog } from "@/components/patient-form-dialog"
import { DailyLogsDialog } from "@/components/doctor/daily-logs-dialog"
import { SurgeryCalendarDialog } from "@/components/doctor/surgery-calendar-dialog"
import { ThemeToggle } from "@/components/theme-toggle"
import { ClinicBrand } from "@/components/clinic-brand"
import { PatientSearchFilters } from "@/components/patient-search-filters"
import {
  type Patient,
  subscribePatients,
  savePatientToFirestore,
  deletePatientFromFirestore,
  formatDate,
} from "@/lib/patients"
import {
  subscribeVisitDiagnoses,
  type VisitDiagnosis,
  subscribeMedicalRecord,
  saveMedicalRecordToFirestore,
  uploadMedicalImageToStorage,
  type ImageGalleryField,
  type MedicalRecord,
  type RecordPhoto,
} from "@/lib/medical-records"
import { deleteStoredClinicImage } from "@/lib/cloud-images"
import {
  searchPatients,
  type PatientStatusFilter,
} from "@/lib/search"
import {
  subscribeInvestigationSummaries,
  uniqueInvestigationSummaries,
} from "@/lib/investigation-summaries"
import { useAuth } from "@/lib/auth-context"
import { LoginForm } from "@/components/login-form"

export function DoctorDashboard() {
  // 1. Call all React Hooks at the very top level before any conditional returns
  const { user, role, loading: authLoading, roleError, logout } = useAuth()
  const [patients, setPatients] = useState<Patient[]>([])
  const [loadingPatients, setLoadingPatients] = useState(true)
  const [patientsError, setPatientsError] = useState<string | null>(null)
  const [recordError, setRecordError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState<PatientStatusFilter>("all")
  const [investigationFilter, setInvestigationFilter] = useState("all")
  const [savedSummaries, setSavedSummaries] = useState<string[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null)
  const [legacyOpen, setLegacyOpen] = useState(false)
  const [hasLegacy, setHasLegacy] = useState(false)
  const [visitHistory, setVisitHistory] = useState<PatientVisit[] | null>(null)
  const [visitNotes, setVisitNotes] = useState<VisitDiagnosis[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [diagnosisSearchOpen, setDiagnosisSearchOpen] = useState(false)
  const [diagnosisRequest, setDiagnosisRequest] = useState(0)
  const [creatingVisit, setCreatingVisit] = useState(false)
  const recordKey = selectedId && (selectedVisitId || legacyOpen)
    ? `${selectedId}/${selectedVisitId ?? "legacy"}`
    : null
  const selectedVisit = visitHistory?.find((visit) => visit.id === selectedVisitId)
  const [records, setRecords] = useState<Record<string, MedicalRecord>>({})
  const recordKeyRef = useRef<string | null>(null)
  const recordsRef = useRef<Record<string, MedicalRecord>>({})
  const dirtyRef = useRef(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [logsDialogOpen, setLogsDialogOpen] = useState(false)
  const [calendarDialogOpen, setCalendarDialogOpen] = useState(false)
  const [updatingFreeExam, setUpdatingFreeExam] = useState(false)

  // Medical Record Save & Upload States
  const [isSavingRecord, setIsSavingRecord] = useState(false)
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadingField, setUploadingField] = useState<string | null>(null)

  // Subscribe to real-time Firestore patient updates
  useEffect(() => {
    if (!user || role !== "doctor") return

    setLoadingPatients(true)
    setPatientsError(null)
    const unsubscribe = subscribePatients(
      (updatedPatients) => {
        setPatients(updatedPatients)
        setPatientsError(null)
        setLoadingPatients(false)
      },
      () => {
        setPatientsError("Could not load patients from the clinic database.")
        setLoadingPatients(false)
      }
    )

    return () => unsubscribe()
  }, [user, role])

  useEffect(() => {
    recordKeyRef.current = recordKey
  }, [recordKey])

  useEffect(() => {
    recordsRef.current = records
  }, [records])

  useEffect(() => {
    if (!user || role !== "doctor") return
    const unsubscribe = subscribeInvestigationSummaries(setSavedSummaries)
    return () => unsubscribe()
  }, [user, role])

  useEffect(() => {
    if (!selectedId || !user || role !== "doctor") return
    const unsubscribeVisits = subscribePatientVisits(selectedId, setVisitHistory, () => {
      setHistoryError("Could not load visit history.")
    })
    const unsubscribeNotes = subscribeVisitDiagnoses(selectedId, setVisitNotes, () => {
      setHistoryError("Could not load visit diagnoses.")
    })
    const unsubscribeLegacy = subscribeMedicalRecord(selectedId, null, (record) => {
      setHasLegacy(Boolean(record))
    })
    return () => {
      unsubscribeVisits()
      unsubscribeNotes()
      unsubscribeLegacy()
    }
  }, [selectedId, user, role])

  const selectedVisitDate = selectedVisit?.dateStr
  useEffect(() => {
    if (!selectedId || !recordKey || !user || role !== "doctor") return
    if (selectedVisitId && selectedVisitDate === undefined) return

    const unsubscribe = subscribeMedicalRecord(
      selectedId,
      selectedVisitId,
      (updatedRecord) => {
        if (dirtyRef.current && recordKeyRef.current === recordKey) return
        if (updatedRecord) {
          setRecords((prev) => ({ ...prev, [recordKey]: { ...updatedRecord, visitDate: selectedVisitDate } }))
        }
        setRecordError(null)
      },
      () => setRecordError("Could not load this medical record from the clinic database.")
    )
    return () => unsubscribe()
  }, [selectedId, selectedVisitId, selectedVisitDate, recordKey, user, role])

  const investigationSummaries = useMemo(
    () =>
      uniqueInvestigationSummaries([
        ...savedSummaries,
        ...patients.map((patient) => patient.investigationSummary),
      ]),
    [savedSummaries, patients]
  )

  const filtered = useMemo(
    () =>
      searchPatients(patients, {
        query,
        status: statusFilter,
        investigationSummary: investigationFilter,
      }),
    [patients, query, statusFilter, investigationFilter]
  )

  const selectedPatient = patients.find((p) => p.id === selectedId) ?? null
  const activeRecord = recordKey ? records[recordKey] : undefined

  // 2. Early returns AFTER all hooks have been executed
  if (authLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!user) {
    return <LoginForm />
  }

  if (roleError) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Clinic access unavailable</h1>
        <p className="max-w-md text-sm text-muted-foreground">{roleError}</p>
        <Button variant="outline" onClick={() => logout()}>
          Logout
        </Button>
      </div>
    )
  }

  // Role Guard: Restrict Doctor View to users with the "doctor" role
  if (role !== "doctor") {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Access Denied</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Doctor View is restricted to accounts with the <span className="font-semibold text-foreground">Doctor</span> role. Your current account (<span className="font-medium text-foreground">{user.email}</span>) is assigned the <span className="font-semibold text-foreground">{role || "nurse"}</span> role.
        </p>
        <div className="mt-2 flex items-center gap-3">
          <Button variant="outline" onClick={() => logout()}>
            Logout
          </Button>
        </div>
      </div>
    )
  }

  function openPatient(id: string | null, visitId: string | null = null, legacy = false) {
    if (isSavingRecord || uploadingField || updatingFreeExam || creatingVisit) return false
    if (id === selectedId && visitId === selectedVisitId && legacy === legacyOpen) return true
    if (dirtyRef.current && !window.confirm("This medical record has unsaved changes. Leave without saving?")) return false
    if (recordKey) {
      setRecords((previous) => {
        const next = { ...previous }
        delete next[recordKey]
        return next
      })
    }
    dirtyRef.current = false
    setRecordError(null)
    setUploadError(null)
    setSaveSuccessMsg(false)
    if (id !== selectedId) {
      setVisitHistory(null)
      setVisitNotes([])
      setHasLegacy(false)
      setHistoryError(null)
    }
    setSelectedId(id)
    setSelectedVisitId(visitId)
    setLegacyOpen(legacy)
    return true
  }

  function handleRecordChange(record: MedicalRecord) {
    if (!recordKey) return
    dirtyRef.current = true
    setRecords((prev) => ({ ...prev, [recordKey]: record }))
  }

  async function handleSaveRecord(record: MedicalRecord) {
    if (!recordKey) return
    setIsSavingRecord(true)
    setSaveSuccessMsg(false)
    setUploadError(null)
    try {
      await saveMedicalRecordToFirestore(record)
      setRecords((prev) => ({ ...prev, [recordKey]: record }))
      dirtyRef.current = false
      setSaveSuccessMsg(true)
      setTimeout(() => setSaveSuccessMsg(false), 4000)
    } catch (err) {
      console.error("Failed to save medical record to Firestore:", err)
      setUploadError("Could not save this medical record. Please try again.")
    } finally {
      setIsSavingRecord(false)
    }
  }

  async function handleEditPatient(values: Omit<Patient, "id">, id?: string) {
    if (!id) return
    await savePatientToFirestore(values, id)
    setEditDialogOpen(false)
  }

  async function handleAddPatient(values: Omit<Patient, "id">) {
    const savedId = await savePatientToFirestore(values)
    setAddDialogOpen(false)
    openPatient(savedId)
  }

  async function handleGrantFreeReExam() {
    if (!selectedPatient) return
    setUpdatingFreeExam(true)
    setUploadError(null)
    try {
      await grantPatientReExam(selectedPatient.id, localIsoDate())
    } catch (err) {
      console.error("Failed to grant a free re-examination:", err)
      setUploadError("Could not grant a free re-examination.")
    } finally {
      setUpdatingFreeExam(false)
    }
  }

  async function handleNewVisit() {
    if (!selectedPatient || creatingVisit) return
    if (!window.confirm(`Record a new visit today for ${selectedPatient.fullName}?`)) return
    const patientId = selectedPatient.id
    const visitId = crypto.randomUUID()
    setCreatingVisit(true)
    setUploadError(null)
    try {
      await recordPatientVisit({
        id: visitId, patientId, dateStr: localIsoDate(), createdAt: new Date().toISOString(),
      })
      openPatient(patientId, visitId)
    } catch (err) {
      console.error("Failed to record a visit:", err)
      setUploadError("Could not record this visit.")
    } finally {
      setCreatingVisit(false)
    }
  }

  async function handleDeletePatient(idToDelete: string) {
    if (selectedId === idToDelete && !openPatient(null)) return
    await deletePatientFromFirestore(idToDelete)
  }

  function withGalleryPhotos(
    record: MedicalRecord,
    field: ImageGalleryField,
    photos: RecordPhoto[]
  ): MedicalRecord {
    const firstUrl = photos.find((photo) => photo.url)?.url || null
    if (field === "xrayImages") {
      return { ...record, xrayImages: photos, xrayImageUrl: firstUrl }
    }
    if (field === "historyImages") {
      return { ...record, historyImages: photos, historyImageUrl: firstUrl }
    }
    return { ...record, oldPrescriptionImages: photos, oldPrescriptionUrl: firstUrl }
  }

  async function handleUploadImages(field: ImageGalleryField, files: File[]) {
    const patientId = selectedId
    const startingRecord = recordKey ? recordsRef.current[recordKey] : undefined
    if (!startingRecord || !recordKey || !patientId || files.length === 0) return
    const wasDirty = dirtyRef.current
    setUploadingField(field)
    setUploadError(null)
    dirtyRef.current = true

    const previewPhotos = files.map((file, index) => ({
      id: `tmp-${field}-${Date.now()}-${index}`,
      url: URL.createObjectURL(file),
    }))
    setRecords((prev) => ({
      ...prev,
      [recordKey]: withGalleryPhotos(startingRecord, field, [
        ...startingRecord[field],
        ...previewPhotos,
      ]),
    }))

    const uploaded: RecordPhoto[] = []
    try {
      for (const [index, file] of files.entries()) {
        const storageUrl = await uploadMedicalImageToStorage(patientId, file, field)
        uploaded.push({ id: previewPhotos[index].id, url: storageUrl })
      }
      const latestRecord = recordsRef.current[recordKey] ?? startingRecord
      const updatedRecord = withGalleryPhotos(latestRecord, field, [
        ...latestRecord[field].filter((photo) => !previewPhotos.some((preview) => preview.id === photo.id)),
        ...uploaded,
      ])
      setRecords((prev) => ({ ...prev, [recordKey]: updatedRecord }))
      await saveMedicalRecordToFirestore(updatedRecord)
      if (recordKeyRef.current === recordKey) dirtyRef.current = false
    } catch (err) {
      console.error("Cloud image upload error:", err)
      setRecords((prev) => {
        const current = prev[recordKey] ?? startingRecord
        return {
          ...prev,
          [recordKey]: withGalleryPhotos(
            current,
            field,
            current[field].filter((photo) => !previewPhotos.some((preview) => preview.id === photo.id))
          ),
        }
      })
      setUploadError(
        "Image upload failed. The photos were not saved. Text notes can still be saved."
      )
      dirtyRef.current = wasDirty
    } finally {
      setUploadingField(null)
    }
  }

  async function handleRemoveGalleryImage(field: ImageGalleryField, photoId: string) {
    const patientId = selectedId
    const startingRecord = recordKey ? recordsRef.current[recordKey] : undefined
    const photo = startingRecord?.[field].find((item) => item.id === photoId)
    if (!startingRecord || !recordKey || !patientId || !photo) return
    if (!window.confirm("Remove this image from the medical record?")) return

    const wasDirty = dirtyRef.current
    setUploadingField(`remove:${field}:${photoId}`)
    setUploadError(null)
    dirtyRef.current = true
    const updatedRecord = withGalleryPhotos(
      startingRecord,
      field,
      startingRecord[field].filter((item) => item.id !== photoId)
    )
    setRecords((prev) => ({ ...prev, [recordKey]: updatedRecord }))

    try {
      await saveMedicalRecordToFirestore(updatedRecord)
      await deleteStoredClinicImage(photo.url)
      if (recordKeyRef.current === recordKey) dirtyRef.current = false
    } catch (err) {
      console.error("Cloud image remove error:", err)
      setRecords((prev) => ({ ...prev, [recordKey]: startingRecord }))
      setUploadError("The image could not be removed. Please try again.")
      dirtyRef.current = wasDirty
    } finally {
      setUploadingField(null)
    }
  }

  async function handleUploadExamPhoto(files: File[]) {
    const patientId = selectedId
    const startingRecord = recordKey ? recordsRef.current[recordKey] : undefined
    if (!startingRecord || !recordKey || !patientId || files.length === 0) return
    const wasDirty = dirtyRef.current
    setUploadingField("examinations")
    setUploadError(null)
    dirtyRef.current = true

    const previewExams = files.map((file, index) => ({
      id: `e-${Date.now()}-${index}`,
      url: URL.createObjectURL(file),
      description: "",
    }))
    setRecords((prev) => ({
      ...prev,
      [recordKey]: {
        ...startingRecord,
        examinations: [...startingRecord.examinations, ...previewExams],
      },
    }))

    try {
      const uploadedExams = []
      for (const [index, file] of files.entries()) {
        const storageUrl = await uploadMedicalImageToStorage(patientId, file, "examinations")
        uploadedExams.push({ id: previewExams[index].id, url: storageUrl, description: "" })
      }
      const latestRecord = recordsRef.current[recordKey] ?? startingRecord
      const updatedRecord = {
        ...latestRecord,
        examinations: [
          ...latestRecord.examinations.filter((exam) => !previewExams.some((preview) => preview.id === exam.id)),
          ...uploadedExams,
        ],
      }
      setRecords((prev) => ({ ...prev, [recordKey]: updatedRecord }))
      await saveMedicalRecordToFirestore(updatedRecord)
      if (recordKeyRef.current === recordKey) dirtyRef.current = false
    } catch (err) {
      console.error("Cloud examination upload error:", err)
      setRecords((prev) => {
        const current = prev[recordKey] ?? startingRecord
        return {
          ...prev,
          [recordKey]: {
            ...current,
            examinations: current.examinations.filter(
              (exam) => !previewExams.some((preview) => preview.id === exam.id)
            ),
          },
        }
      })
      setUploadError(
        "Examination photo upload failed. The photos were not saved. Text notes can still be saved."
      )
      dirtyRef.current = wasDirty
    } finally {
      setUploadingField(null)
    }
  }

  async function handleRemoveExamPhoto(examId: string) {
    const patientId = selectedId
    const startingRecord = recordKey ? recordsRef.current[recordKey] : undefined
    const exam = startingRecord?.examinations.find((item) => item.id === examId)
    if (!startingRecord || !recordKey || !patientId || !exam) return
    if (!window.confirm("Remove this examination photo?")) return

    const wasDirty = dirtyRef.current
    setUploadingField(`remove:${examId}`)
    setUploadError(null)
    dirtyRef.current = true
    const updatedRecord = {
      ...startingRecord,
      examinations: startingRecord.examinations.filter((item) => item.id !== examId),
    }
    setRecords((prev) => ({ ...prev, [recordKey]: updatedRecord }))

    try {
      await saveMedicalRecordToFirestore(updatedRecord)
      await deleteStoredClinicImage(exam.url)
      if (recordKeyRef.current === recordKey) dirtyRef.current = false
    } catch (err) {
      console.error("Cloud examination remove error:", err)
      setRecords((prev) => ({ ...prev, [recordKey]: startingRecord }))
      setUploadError("The examination photo could not be removed. Please try again.")
      dirtyRef.current = wasDirty
    } finally {
      setUploadingField(null)
    }
  }

  function handlePrintPrescription(_record: MedicalRecord) {
    window.print()
  }

  async function handleLogout() {
    await logout()
  }

  return (
    <div className="flex h-dvh flex-col bg-background">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <ClinicBrand
            subtitle={
              <p className="hidden truncate text-xs text-muted-foreground sm:block">Doctor View • {user.email}</p>
            }
          />
          <div className="hidden border-l border-border pl-3 sm:block">
            <ThemeToggle />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <div className="sm:hidden">
            <ThemeToggle />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLogsDialogOpen(true)}
            className="bg-transparent px-2 font-medium sm:px-3"
            aria-label="Logs"
          >
            <FileText className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">Logs</span>
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={() => setCalendarDialogOpen(true)}
            className="px-2 font-medium shadow-xs sm:px-3"
            aria-label="Calendar"
          >
            <CalendarIcon className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">Calendar</span>
          </Button>

          <Button variant="outline" size="sm" onClick={handleLogout} className="bg-transparent px-2 sm:px-3" aria-label="Logout">
            <LogOut className="h-4 w-4 sm:mr-2" aria-hidden="true" />
            <span className="hidden sm:inline">Logout</span>
          </Button>
        </div>
      </header>

      {/* Split screen */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left sidebar — full width on mobile when no patient selected, fixed width on desktop */}
        <aside
          className={`${
            selectedId ? "hidden md:flex" : "flex"
          } w-full flex-col border-r border-border bg-card md:w-80 md:flex`}
        >
          <div className="border-b border-border p-4">
            <PatientSearchFilters
              compact
              query={query}
              onQueryChange={setQuery}
              status={statusFilter}
              onStatusChange={setStatusFilter}
              investigationSummary={investigationFilter}
              onInvestigationSummaryChange={setInvestigationFilter}
              investigationSummaries={investigationSummaries}
              placeholder="Search by name or phone number..."
            />
            <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => setDiagnosisSearchOpen(true)}>
              <FileText className="size-4" /> Search diagnoses
            </Button>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {filtered.length} patient{filtered.length === 1 ? "" : "s"}
              </p>
              <Button size="sm" onClick={() => setAddDialogOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Patient
              </Button>
            </div>
          </div>

          <nav className="flex-1 space-y-1.5 overflow-y-auto p-3" aria-label="Patient list">
            {loadingPatients ? (
              <div className="flex h-32 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : patientsError ? (
              <p className="px-2 py-6 text-center text-sm text-destructive">{patientsError}</p>
            ) : filtered.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">No patients found</p>
            ) : (
              filtered.map((patient) => {
                const isActive = patient.id === selectedId
                return (
                  <div
                    key={patient.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors ${
                      isActive
                        ? "border-primary bg-primary/5"
                        : "border-transparent hover:border-border hover:bg-accent/50"
                    }`}
                  >
                    <button
                      onClick={() => openPatient(patient.id)}
                      aria-current={isActive ? "true" : undefined}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          isActive ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        <UserRound className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium text-foreground text-sm">
                          <span dir="auto" className="truncate">{patient.fullName}</span>
                          {patient.investigationSummary ? (
                            <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              {patient.investigationSummary}
                            </span>
                          ) : null}
                          {patient.freeReExam && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-label="Free Re-Exam Approved" />
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate">
                          Age {patient.age} · {formatDate(patient.lastVisit)}
                        </span>
                      </span>
                    </button>
                  </div>
                )
              })
            )}
          </nav>
        </aside>

        {/* Right main area — full width on mobile when a patient IS selected, always visible on desktop */}
        <main
          className={`${
            selectedPatient ? "flex" : "hidden md:flex"
          } min-w-0 flex-1 flex-col overflow-y-auto`}
        >
          {selectedPatient ? (
            <div className="mx-auto w-full max-w-4xl p-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
              <button
                onClick={() => recordKey ? openPatient(selectedId) : openPatient(null)}
                className={`mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground ${recordKey ? "" : "md:hidden"}`}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {recordKey ? "Back to visit history" : "Back to patient list"}
              </button>

              <div className="mb-6 rounded-xl border border-border bg-card p-4 space-y-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary sm:h-14 sm:w-14">
                      <UserRound className="h-5 w-5 sm:h-7 sm:w-7" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 dir="auto" className="flex flex-wrap items-center gap-2 text-xl font-semibold text-foreground break-words">
                        <span>{selectedPatient.fullName}</span>
                        {selectedPatient.investigationSummary ? (
                          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                            {selectedPatient.investigationSummary}
                          </span>
                        ) : null}
                      </h2>
                      <p dir="auto" className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <span>Age {selectedPatient.age}</span>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 truncate">{selectedPatient.job}</span>
                      </p>
                      <p className="mt-1.5 inline-flex items-center gap-1 text-sm font-medium text-primary">
                        <CalendarIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Last Visit: {formatDate(selectedPatient.lastVisit)}
                      </p>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Phone(s): <span className="font-mono text-foreground">{selectedPatient.phones.join(", ")}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-end">
                    <Button variant="outline" onClick={() => setEditDialogOpen(true)} className="w-full bg-transparent sm:w-auto">
                      <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                      Edit Details
                    </Button>
                    <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                      Medical Dashboard
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-4 py-2.5">
                  <span className="text-sm">
                    {selectedPatient.freeReExam
                      ? `Free re-examination available through ${formatDate(selectedPatient.reExamWindow?.expiresOn)}`
                      : "No free re-examination available"}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {!selectedPatient.freeReExam && (
                      <Button type="button" variant="outline" size="sm" disabled={updatingFreeExam || creatingVisit} onClick={handleGrantFreeReExam}>
                        Grant free re-examination
                      </Button>
                    )}
                    {!recordKey && (
                      <Button type="button" size="sm" disabled={creatingVisit || updatingFreeExam} onClick={handleNewVisit}>
                        <Plus className="size-4" /> New visit
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {historyError && <p role="alert" className="mb-4 text-sm text-destructive">{historyError}</p>}
              {!recordKey && uploadError && <p role="alert" className="mb-4 text-sm text-destructive">{uploadError}</p>}
              {!recordKey ? (
                <VisitHistory
                  visits={visitHistory}
                  notes={visitNotes}
                  onSelect={(id) => openPatient(selectedId, id)}
                  onOpenLegacy={hasLegacy ? () => openPatient(selectedId, null, true) : undefined}
                />
              ) : recordError || (selectedVisitId && visitHistory && !selectedVisit) ? (
                <p role="alert" className="text-sm text-destructive">{recordError || "This visit is unavailable."}</p>
              ) : activeRecord ? (
                <>
                  <h3 className="mb-3 text-lg font-semibold">
                    {legacyOpen ? "Legacy notes" : formatDate(selectedVisit?.dateStr)}
                    {selectedVisit?.kind === "free-reexam" && (
                      <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Free re-examination</span>
                    )}
                  </h3>
                  <MedicalTabs
                    key={recordKey}
                    diagnosisRequest={diagnosisRequest}
                    record={activeRecord}
                    patientName={selectedPatient.fullName}
                    previousDiagnoses={(visitHistory ?? []).flatMap((visit) => {
                      const note = visitNotes.find((item) => item.visitId === visit.id)
                      if (visit.id === selectedVisitId) return []
                      if (!note?.diagnosis.trim() || !selectedVisit) return []
                      const earlier = visit.dateStr < selectedVisit.dateStr ||
                        (visit.dateStr === selectedVisit.dateStr && visit.createdAt < selectedVisit.createdAt)
                      return earlier ? [{ id: visit.id, dateStr: visit.dateStr, diagnosis: note.diagnosis }] : []
                    })}
                    onOpenVisit={(id) => openPatient(selectedId, id)}
                    onChange={handleRecordChange}
                    onSave={handleSaveRecord}
                    onUploadImages={handleUploadImages}
                    onRemoveGalleryImage={handleRemoveGalleryImage}
                    onUploadExamPhoto={handleUploadExamPhoto}
                    onRemoveExamPhoto={handleRemoveExamPhoto}
                    onPrintPrescription={handlePrintPrescription}
                    isSaving={isSavingRecord}
                    saveSuccessMsg={saveSuccessMsg}
                    uploadError={uploadError}
                    uploadingField={uploadingField}
                  />
                </>
              ) : <p role="status" className="text-sm text-muted-foreground">Loading medical record…</p>}
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <ClinicBrand size="empty" />
              <h2 className="text-lg font-medium text-foreground">Select a patient</h2>
            </div>
          )}
        </main>
      </div>

      <PatientFormDialog
        open={editDialogOpen}
        patient={selectedPatient}
        investigationSummaries={investigationSummaries}
        onClose={() => setEditDialogOpen(false)}
        onSubmit={handleEditPatient}
      />

      <PatientFormDialog
        open={addDialogOpen}
        patient={null}
        investigationSummaries={investigationSummaries}
        onClose={() => setAddDialogOpen(false)}
        onSubmit={handleAddPatient}
      />

      {diagnosisSearchOpen && (
        <DiagnosisSearch
          patients={patients}
          onClose={() => setDiagnosisSearchOpen(false)}
          onSelect={(patientId, visitId) => {
            if (openPatient(patientId, visitId)) {
              setDiagnosisRequest((request) => request + 1)
              setDiagnosisSearchOpen(false)
            }
          }}
        />
      )}

      <DailyLogsDialog
        open={logsDialogOpen}
        onClose={() => setLogsDialogOpen(false)}
        onOpenVisit={(visit) => {
          if (openPatient(visit.patientId, visit.id)) setLogsDialogOpen(false)
        }}
      />

      <SurgeryCalendarDialog
        open={calendarDialogOpen}
        onClose={() => setCalendarDialogOpen(false)}
        patients={patients}
      />
    </div>
  )
}

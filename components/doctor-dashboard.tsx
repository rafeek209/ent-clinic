"use client"

import dynamic from "next/dynamic"
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { LogOut, UserRound, Pencil, Loader2, ShieldAlert, Calendar as CalendarIcon, CheckCircle2, FileText, ArrowLeft, Plus, Settings, ChartColumn } from "lucide-react"
import { Button } from "@/components/ui/button"
import { VisitHistory } from "@/components/doctor/visit-history"
import { grantPatientReExam, recordPatientVisit, removePatientVisit, subscribePatientVisits, watchVisitsInRange, type PatientVisit } from "@/lib/visits"
import { localIsoDate } from "@/lib/local-date"
import { PatientFormDialog } from "@/components/patient-form-dialog"
import { ThemeToggle } from "@/components/theme-toggle"
import { ClinicBrand } from "@/components/clinic-brand"
import { usePatientDirectory } from "@/components/use-patient-directory"
import { getProjectedDocument } from "@/lib/firestore-projection"
import { PatientSearchFilters } from "@/components/patient-search-filters"
import {
  type Patient,
  subscribePatientDetails,
  savePatientToFirestore,
  deletePatientFromFirestore,
  formatDate,
  formatAge,
  currentAge,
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
import { useAuth } from "@/lib/auth-context"
import { staffDisplayName } from "@/lib/staff-sign-in"
import { LoginForm } from "@/components/login-form"
import { ScreenPanel } from "@/components/screen-panel"
import { VisitTypePicker } from "@/components/visit-type-picker"
import { isReExamAvailable, ReExamUnavailable, type VisitKind } from "@/lib/re-examinations"

const DiagnosisSearch = dynamic(() => import("@/components/doctor/diagnosis-search").then((module) => module.DiagnosisSearch))
const MedicalTabs = dynamic(
  () => import("@/components/doctor/medical-tabs").then((module) => module.MedicalTabs),
  { loading: () => <p role="status" className="text-sm text-muted-foreground">Opening medical record…</p> },
)
const DailyLogsDialog = dynamic(() => import("@/components/doctor/daily-logs-dialog").then((module) => module.DailyLogsDialog))
const ClinicStatsDialog = dynamic(() => import("@/components/doctor/clinic-stats-dialog").then((module) => module.ClinicStatsDialog))
const SurgeryCalendarDialog = dynamic(() => import("@/components/doctor/surgery-calendar-dialog").then((module) => module.SurgeryCalendarDialog))
const PatientServices = dynamic(() => import("@/components/doctor/patient-services").then((module) => module.PatientServices))

const StaffSettings = dynamic(() => import("@/components/doctor/staff-settings").then(module => module.StaffSettings))

export function DoctorDashboard() {
  const [staffOpen, setStaffOpen] = useState(false)
  // 1. Call all React Hooks at the very top level before any conditional returns
  const { user, role, loading: authLoading, roleError, logout } = useAuth()
  const directory = usePatientDirectory(role === "doctor" ? user?.uid : undefined)
  const patients = directory.directory?.patients ?? []
  const [patientDetails, setPatientDetails] = useState<Patient | null>(null)
  const [recordError, setRecordError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const directoryQuery = useDeferredValue(query)
  const [visibleCount, setVisibleCount] = useState(60)
  const [today, setToday] = useState(localIsoDate)
  const [dayFilter, setDayFilter] = useState("today")
  const visitDay = dayFilter === "today" ? today : dayFilter
  const [attendanceRetry, setAttendanceRetry] = useState(0)
  const [attendance, setAttendance] = useState<{
    day: string
    visits: Map<string, PatientVisit>
    failed?: boolean
  } | null>(null)
  const daily = attendance?.day === visitDay ? attendance : null
  const [statusFilter, setStatusFilter] = useState<PatientStatusFilter>("all")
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
  const [choosingVisit, setChoosingVisit] = useState(false)
  const [chosenKind, setChosenKind] = useState<VisitKind | null>(null)
  const [statsOpen, setStatsOpen] = useState(false)
  const [servicesOpen, setServicesOpen] = useState(false)
  const [removingVisit, setRemovingVisit] = useState(false)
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

  useEffect(() => {
    recordKeyRef.current = recordKey
  }, [recordKey])

  useEffect(() => {
    recordsRef.current = records
  }, [records])

  useEffect(() => {
    if (!selectedId || !user || role !== "doctor") return
    const controller = new AbortController()
    const unsubscribePatient = subscribePatientDetails(selectedId, setPatientDetails, () => {
      setHistoryError("Could not load patient details.")
    })
    const unsubscribeVisits = subscribePatientVisits(selectedId, setVisitHistory, () => {
      setHistoryError("Could not load visit history.")
    })
    const unsubscribeNotes = subscribeVisitDiagnoses(selectedId, setVisitNotes, () => {
      setHistoryError("Could not load visit diagnoses.")
    })
    void getProjectedDocument(["medicalRecords", selectedId], ["patientId"], controller.signal)
      .then((record) => {
        if (!controller.signal.aborted) setHasLegacy(Boolean(record))
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError("Could not check for legacy notes.")
      })
    return () => {
      controller.abort()
      unsubscribePatient()
      unsubscribeVisits()
      unsubscribeNotes()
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

  useEffect(() => {
    const updateDay = () => setToday(localIsoDate())
    const timer = window.setInterval(updateDay, 60_000)
    window.addEventListener("focus", updateDay)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", updateDay)
    }
  }, [])

  useEffect(() => {
    setAttendance(null)
    setVisibleCount(60)
    if (!visitDay || !user || role !== "doctor") return
    return watchVisitsInRange(visitDay, visitDay, (visits) => {
      const byPatient = new Map<string, PatientVisit>()
      for (const visit of visits) byPatient.set(visit.patientId, visit)
      setAttendance({ day: visitDay, visits: byPatient })
      if (visits.length) directory.refresh()
    }, () => setAttendance({ day: visitDay, visits: new Map(), failed: true }))
  }, [visitDay, user, role, directory.refresh, attendanceRetry])

  const filtered = useMemo(() => {
    const candidates = visitDay ? patients.filter(patient => daily?.visits.has(patient.id)) : patients
    return searchPatients(candidates, { query: directoryQuery, status: statusFilter })
  }, [patients, directoryQuery, statusFilter, visitDay, daily])

  const selectedProfile = patientDetails?.id === selectedId ? patientDetails : null
  const age = selectedProfile && currentAge(selectedProfile, today)
  const selectedPatient = selectedProfile ?? patients.find((p) => p.id === selectedId) ?? null
  const todayVisit = visitHistory?.find((visit) => visit.patientId === selectedId && visit.dateStr === today)
  const activeRecord = recordKey ? records[recordKey] : undefined

  useEffect(() => {
    function blockUpdate(event: Event) {
      if (dirtyRef.current || isSavingRecord || uploadingField || creatingVisit || choosingVisit || removingVisit || editDialogOpen || addDialogOpen || calendarDialogOpen) {
        event.preventDefault()
      }
    }
    window.addEventListener("clinic-before-update", blockUpdate)
    return () => window.removeEventListener("clinic-before-update", blockUpdate)
  }, [isSavingRecord, uploadingField, creatingVisit, choosingVisit, removingVisit, editDialogOpen, addDialogOpen, calendarDialogOpen])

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
          Doctor View is restricted to accounts with the <span className="font-semibold text-foreground">Doctor</span> role. Your current account (<span className="font-medium text-foreground">{staffDisplayName(user.email)}</span>) is assigned the <span className="font-semibold text-foreground">{role || "nurse"}</span> role.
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
      setPatientDetails(null)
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
    directory.refresh()
    setEditDialogOpen(false)
  }

  async function handleAddPatient(values: Omit<Patient, "id">) {
    const savedId = await savePatientToFirestore(values)
    directory.refresh()
    setAddDialogOpen(false)
    openPatient(savedId)
  }

  async function handleGrantFreeReExam() {
    if (!selectedPatient) return
    setUpdatingFreeExam(true)
    setUploadError(null)
    try {
      await grantPatientReExam(selectedPatient.id, localIsoDate())
      directory.refresh()
    } catch (err) {
      console.error("Failed to grant a re-examination:", err)
      setUploadError("Could not grant a re-examination.")
    } finally {
      setUpdatingFreeExam(false)
    }
  }

  async function handleNewVisit(requestedKind: VisitKind) {
    if (!selectedPatient || creatingVisit) return
    const patientId = selectedPatient.id
    setCreatingVisit(true)
    setUploadError(null)
    try {
      const visitId = await recordPatientVisit({
        id: crypto.randomUUID(), patientId, dateStr: localIsoDate(), createdAt: new Date().toISOString(), requestedKind,
      })
      directory.refresh()
      setChoosingVisit(false)
      openPatient(patientId, visitId)
    } catch (err) {
      console.error("Failed to record a visit:", err)
      setUploadError(err instanceof ReExamUnavailable ? err.message : "Could not record this visit.")
    } finally {
      setCreatingVisit(false)
    }
  }

  async function handleDeletePatient(idToDelete: string) {
    if (selectedId === idToDelete && !openPatient(null)) return
    await deletePatientFromFirestore(idToDelete)
    directory.remove(idToDelete)
  }

  async function handleRemoveVisit(visit: PatientVisit): Promise<boolean> {
    if (removingVisit || isSavingRecord || uploadingField || updatingFreeExam || creatingVisit) return false
    const key = `${visit.patientId}/${visit.id}`
    const unsaved = recordKeyRef.current === key && dirtyRef.current ? " Unsaved changes will be discarded." : ""
    if (!window.confirm(`Remove the ${formatDate(visit.dateStr)} visit for ${visit.patientName} from active history? The visit will be archived.${unsaved}`)) return false
    setRemovingVisit(true)
    setUploadError(null)
    try {
      await removePatientVisit(visit)
      if (recordKeyRef.current === key) {
        dirtyRef.current = false
        openPatient(visit.patientId)
      }
      directory.refresh()
      return true
    } finally {
      setRemovingVisit(false)
    }
  }

  function removeVisitFromHistory(visit: PatientVisit) {
    void handleRemoveVisit(visit).catch(() => setUploadError("Could not remove the visit. Please try again."))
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
              <p className="hidden truncate text-xs text-muted-foreground sm:block">Doctor View • {staffDisplayName(user.email)}</p>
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
          <Button variant="outline" size="sm" aria-label="Staff accounts" title="Staff accounts" onClick={() => setStaffOpen(true)} className="bg-transparent px-2 sm:px-3">
            <Settings className="size-4" /> <span className="hidden sm:inline">Accounts</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setStatsOpen(true)} aria-label="Stats" className="bg-transparent px-2 sm:px-3">
            <ChartColumn className="size-4" /> <span className="hidden sm:inline">Stats</span>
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
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                aria-label="Visit date"
                className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"
                value={visitDay}
                onChange={(event) => setDayFilter(event.target.value === today ? "today" : event.target.value)}
              />
              <Button size="sm" variant={dayFilter === "today" ? "default" : "outline"}
                aria-pressed={dayFilter === "today"} onClick={() => setDayFilter("today")}>Today</Button>
              <Button size="sm" variant={!visitDay ? "default" : "outline"}
                aria-pressed={!visitDay} onClick={() => setDayFilter("")}>All dates</Button>
            </div>
            <PatientSearchFilters
              compact
              query={query}
              onQueryChange={(term) => { setQuery(term); setVisibleCount(60) }}
              status={statusFilter}
              onStatusChange={(status) => { setStatusFilter(status); setVisibleCount(60) }}
              placeholder="Search by name or phone number..."
            />
            <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => setDiagnosisSearchOpen(true)}>
              <FileText className="size-4" /> Search diagnoses
            </Button>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {filtered.length} patient{filtered.length === 1 ? "" : "s"}
                {directory.refreshing && " · Syncing"}
              </p>
              <Button variant="ghost" size="sm" disabled={directory.refreshing} onClick={() => {
                if (daily?.failed) setAttendanceRetry(attempt => attempt + 1)
                directory.refresh(true)
              }}>
                Refresh
              </Button>
              <Button size="sm" onClick={() => setAddDialogOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Patient
              </Button>
            </div>
          </div>

          <nav className="flex-1 space-y-1.5 overflow-y-auto p-3" aria-label="Patient list">
            {directory.error && (
              <p role="alert" className="px-2 py-2 text-sm text-destructive">{directory.error}</p>
            )}
            {daily?.failed ? (
              <p role="alert" className="px-2 py-3 text-sm text-destructive">Could not load visits for this day. Press Refresh to retry.</p>
            ) : directory.loading || (visitDay && !daily) ? (
              <div className="flex h-32 items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : filtered.length === 0 && !directory.refreshing ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">{visitDay && !directoryQuery.trim() && statusFilter === "all" ? "No visits recorded for this day" : "No patients found"}</p>
            ) : (
              filtered.slice(0, visibleCount).map((patient) => {
                const isActive = patient.id === selectedId
                const encounter = daily?.visits.get(patient.id)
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
                          {patient.freeReExam && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-label="Re-examination available" />
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate">
                          {encounter
                            ? formatDate(encounter.dateStr) + (encounter.kind === "free-reexam" ? " · Re-examination" : " · Visit")
                            : formatDate(patient.lastVisit)}
                        </span>
                      </span>
                    </button>
                  </div>
                )
              })
            )}
            {filtered.length > visibleCount && (
              <Button variant="outline" size="sm" className="w-full" onClick={() => setVisibleCount((count) => count + 60)}>
                Show more patients
              </Button>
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
                      </h2>
                      {selectedProfile && age && (
                        <p dir="auto" className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                          <span>Age {formatAge(age.age, age.ageMonths)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="min-w-0 truncate">{selectedProfile.job}</span>
                        </p>
                      )}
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
                    <Button variant="outline" disabled={!selectedProfile} onClick={() => setEditDialogOpen(true)} className="w-full bg-transparent sm:w-auto">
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
                      ? `Re-examination available through ${formatDate(selectedPatient.reExamWindow?.expiresOn)}`
                      : "No re-examination available"}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {!selectedPatient.freeReExam && (
                      <Button type="button" variant="outline" size="sm" disabled={updatingFreeExam || creatingVisit} onClick={handleGrantFreeReExam}>
                        Grant re-examination
                      </Button>
                    )}
                    {!recordKey && (
                      <>
                        <Button type="button" variant="outline" size="sm" onClick={() => setServicesOpen(true)}>Services</Button>
                        {todayVisit ? (
                          <Button type="button" size="sm" onClick={() => openPatient(selectedId, todayVisit.id)}>
                            Open today’s visit
                          </Button>
                        ) : (
                          <Button type="button" size="sm" disabled={creatingVisit || updatingFreeExam} onClick={() => { setChosenKind(null); setChoosingVisit(true); setUploadError(null) }}>
                            <Plus className="size-4" /> {selectedPatient.freeReExam ? "Record visit" : "New visit"}
                          </Button>
                        )}
                      </>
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
                  onRemove={removeVisitFromHistory}
                  removing={removingVisit}
                  onOpenLegacy={hasLegacy ? () => openPatient(selectedId, null, true) : undefined}
                />
              ) : recordError || (selectedVisitId && visitHistory && !selectedVisit) ? (
                <p role="alert" className="text-sm text-destructive">{recordError || "This visit is unavailable."}</p>
              ) : activeRecord ? (
                <>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">
                      {legacyOpen ? "Legacy notes" : formatDate(selectedVisit?.dateStr)}
                      {selectedVisit && <span className={selectedVisit.kind === "free-reexam"
                        ? "ms-2 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                        : "ms-2 rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300"}>
                        {selectedVisit.kind === "free-reexam" ? "Re-examination" : "New visit"}
                      </span>}
                    </h3>
                    {selectedVisit && (
                      <Button type="button" variant="outline" size="sm" className="text-destructive"
                        disabled={removingVisit || isSavingRecord || Boolean(uploadingField)} onClick={() => removeVisitFromHistory(selectedVisit)}>
                        Remove visit
                      </Button>
                    )}
                  </div>
                  <MedicalTabs
                    key={recordKey}
                    diagnosisRequest={diagnosisRequest}
                    record={activeRecord}
                    patientName={selectedPatient.fullName}
                    visit={selectedVisit}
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
        patient={selectedProfile}
        onClose={() => setEditDialogOpen(false)}
        onSubmit={handleEditPatient}
      />

      <PatientFormDialog
        open={addDialogOpen}
        patient={null}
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

      {logsDialogOpen && (
        <DailyLogsDialog
          onClose={() => setLogsDialogOpen(false)}
          onRemoveVisit={handleRemoveVisit}
          onOpenVisit={(visit) => {
            if (openPatient(visit.patientId, visit.id)) setLogsDialogOpen(false)
          }}
        />
      )}

      {staffOpen && <StaffSettings onClose={() => setStaffOpen(false)} />}
      {statsOpen && <ClinicStatsDialog patients={patients} onClose={() => setStatsOpen(false)} onOpenPatient={(id) => {
        if (openPatient(id)) setStatsOpen(false)
      }} />}

      {servicesOpen && selectedPatient && (
        <ScreenPanel labelledBy="doctor-patient-services" onClose={() => setServicesOpen(false)}>
          <header className="flex items-center justify-between gap-3 border-b border-border p-4">
            <h2 id="doctor-patient-services" className="font-semibold"><bdi>{selectedPatient.fullName}</bdi></h2>
            <Button type="button" variant="outline" onClick={() => setServicesOpen(false)}>Close</Button>
          </header>
          <div className="overflow-auto p-4">
            <PatientServices key={selectedPatient.id} patientId={selectedPatient.id} patientName={selectedPatient.fullName} visitId={null} />
          </div>
        </ScreenPanel>
      )}

      {choosingVisit && selectedPatient && (() => {
        const eligible = isReExamAvailable(selectedPatient.reExamWindow ?? null, localIsoDate())
        const choice = eligible ? chosenKind : "regular"
        return <ScreenPanel labelledBy="doctor-visit-type" closeDisabled={creatingVisit} onClose={() => setChoosingVisit(false)}>
          <div className="space-y-4 p-4">
            <h2 id="doctor-visit-type" className="text-lg font-semibold">Record visit</h2>
            <p dir="auto" className="text-sm">{selectedPatient.fullName}</p>
            <VisitTypePicker value={choice} onChange={setChosenKind} eligible={eligible} disabled={creatingVisit} />
            {uploadError && <p role="alert" className="text-sm text-destructive">{uploadError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setChoosingVisit(false)} disabled={creatingVisit}>Cancel</Button>
              <Button type="button" disabled={creatingVisit || !choice} onClick={() => choice && void handleNewVisit(choice)}>{choice === "free-reexam" ? "Record re-examination" : "Record visit"}</Button>
            </div>
          </div>
        </ScreenPanel>
      })()}

      {calendarDialogOpen && (
        <SurgeryCalendarDialog open onClose={() => setCalendarDialogOpen(false)} patients={patients} />
      )}
    </div>
  )
}

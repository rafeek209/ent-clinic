"use client"

import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { LogOut, Plus, Loader2, Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { NurseVisitDialog } from "@/components/nurse-visit-dialog"
import { usePatientDirectory } from "@/components/use-patient-directory"
import { useNurseVisitHistory } from "@/components/use-nurse-visit-history"
import { useNurseOffline } from "@/components/use-nurse-offline"
import { localIsoDate } from "@/lib/local-date"
import { isReExamAvailable } from "@/lib/re-examinations"
import { PatientTable } from "@/components/patient-table"
import { PatientFormDialog } from "@/components/patient-form-dialog"
import { ThemeToggle } from "@/components/theme-toggle"
import { ClinicBrand } from "@/components/clinic-brand"
import { PatientSearchFilters } from "@/components/patient-search-filters"
import {
  type Patient,
  type PatientDirectoryEntry,
  fetchPatientDetails,
  savePatientToFirestore,
  deletePatientFromFirestore,
} from "@/lib/patients"
import {
  searchPatients,
  type PatientStatusFilter,
} from "@/lib/search"
import { useAuth } from "@/lib/auth-context"
import { staffDisplayName } from "@/lib/staff-sign-in"
import { LoginForm } from "@/components/login-form"

type InstallPrompt = Event & {
  prompt: () => Promise<void>
}

export function NurseDashboard() {
  const { user, role, loading: authLoading, logout } = useAuth()
  const directory = usePatientDirectory(user?.uid, true)
  const offline = useNurseOffline(user?.uid, directory.refresh)
  const [visitPatient, setVisitPatient] = useState<PatientDirectoryEntry | null>(null)
  const visitHistory = useNurseVisitHistory(user?.uid, visitPatient?.id)
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null)
  const [shellReady, setShellReady] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  const directoryQuery = useDeferredValue(searchTerm)
  const [visibleCount, setVisibleCount] = useState(60)
  const [statusFilter, setStatusFilter] = useState<PatientStatusFilter>("all")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null)
  const [openingDetails, setOpeningDetails] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)

  useEffect(() => {
    if (!user || !("serviceWorker" in navigator)) return
    let active = true
    async function prepareApp() {
      if (!navigator.onLine) return
      try {
        await navigator.serviceWorker.register("/clinic-sw.js", { updateViaCache: "none" })
        const registration = await navigator.serviceWorker.ready
        if (!active) return
        const channel = new MessageChannel()
        channel.port1.onmessage = (event) => {
          if (active) setShellReady(Boolean(event.data))
          channel.port1.close()
        }
        const assets = performance.getEntriesByType("resource").map((entry) => entry.name)
          .filter((name) => name.startsWith(`${location.origin}/_next/static/`))
        registration.active?.postMessage({ type: "prepare-nurse-shell", path: location.pathname, assets }, [channel.port2])
      } catch (error) {
        console.error("Could not set up the installable clinic app:", error)
      }
    }

    function handleInstall(event: Event) {
      event.preventDefault()
      setInstallPrompt(event as InstallPrompt)
    }

    void prepareApp()
    window.addEventListener("online", prepareApp)
    window.addEventListener("beforeinstallprompt", handleInstall)
    return () => {
      active = false
      window.removeEventListener("online", prepareApp)
      window.removeEventListener("beforeinstallprompt", handleInstall)
    }
  }, [user])

  useEffect(() => {
    function blockUpdate(event: Event) {
      if (dialogOpen || visitPatient || openingDetails) event.preventDefault()
    }
    window.addEventListener("clinic-before-update", blockUpdate)
    return () => window.removeEventListener("clinic-before-update", blockUpdate)
  }, [dialogOpen, visitPatient, openingDetails])

  const today = localIsoDate()
  const pendingPatients = new Set(offline.pending.map((visit) => visit.patientId))
  const patients = useMemo(() => {
    const result = new Map((directory.directory?.patients ?? []).map((patient) => [
      patient.id, { ...patient, freeReExam: isReExamAvailable(patient.reExamWindow ?? null, today) },
    ]))
    for (const visit of offline.pending) {
      if (visit.attachToVisitId) continue
      const patient = result.get(visit.patientId) ?? (visit.newPatient && {
        ...visit.newPatient, id: visit.patientId,
      })
      if (!patient) continue
      result.set(patient.id, {
        ...patient,
        lastVisit: !patient.lastVisit || patient.lastVisit < visit.dateStr ? visit.dateStr : patient.lastVisit,
        freeReExam: false,
      })
    }
    return [...result.values()]
  }, [directory.directory, offline.pending, today])

  const filteredPatients = useMemo(
    () =>
      searchPatients(patients, {
        query: directoryQuery,
        status: statusFilter,
      }),
    [patients, directoryQuery, statusFilter]
  )

  // 2. Early returns AFTER all hooks have been invoked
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

  async function handleSavePatient(values: Omit<Patient, "id">, id?: string, photos: File[] = []) {
    if (id) {
      await savePatientToFirestore(values, id)
      directory.refresh()
    } else await offline.queueVisit(values, photos)
    closeDialog()
  }

  async function handleDeletePatient(patient: PatientDirectoryEntry) {
    if (pendingPatients.has(patient.id)) throw new Error("Wait for pending visits to sync before deleting this patient.")
    await deletePatientFromFirestore(patient.id)
    directory.remove(patient.id)
  }

  async function handleEditPatient(patient: PatientDirectoryEntry) {
    if (openingDetails || pendingPatients.has(patient.id)) return
    setOpeningDetails(true)
    setProfileError(null)
    try {
      const profile = await fetchPatientDetails(patient.id)
      if (!profile) {
        directory.remove(patient.id)
        setProfileError("This patient is no longer in the directory.")
        return
      }
      setEditingPatient(profile)
      setDialogOpen(true)
    } catch {
      setProfileError("Could not load the patient details.")
    } finally {
      setOpeningDetails(false)
    }
  }

  function openAddDialog() {
    setEditingPatient(null)
    setDialogOpen(true)
  }

  function closeDialog() {
    setDialogOpen(false)
    setEditingPatient(null)
  }

  async function handleLogout() {
    await logout()
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-2 sm:px-6 sm:py-3">
          {/* Top-Left: Logo, title, and ThemeToggle */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <ClinicBrand
              subtitle={
                <div className="min-w-0 text-xs text-muted-foreground">
                  <p className="truncate font-medium capitalize text-foreground">
                    {role ? `${role} View` : "Nurse View"}
                  </p>
                  <p className="hidden truncate sm:block">{staffDisplayName(user.email)}</p>
                </div>
              }
            />
            <div className="hidden border-l border-border pl-3 sm:block">
              <ThemeToggle />
            </div>
          </div>

          {/* Top-Right: Role-specific controls */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="sm:hidden">
              <ThemeToggle />
            </div>
            {installPrompt && (
              <Button variant="outline" size="sm" onClick={async () => {
                await installPrompt.prompt()
                setInstallPrompt(null)
              }}>
                <Download className="size-4" /> Install app
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        {/* Toolbar: search + add */}
        <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="w-full lg:max-w-3xl">
            <PatientSearchFilters
              query={searchTerm}
              onQueryChange={(term) => { setSearchTerm(term); setVisibleCount(60) }}
              status={statusFilter}
              onStatusChange={(status) => { setStatusFilter(status); setVisibleCount(60) }}
              placeholder="Search by name or phone number..."
            />
          </div>
          <Button onClick={openAddDialog} className="w-full shrink-0 sm:w-auto">
            <Plus className="size-4" />
            Add New Patient
          </Button>
        </div>

        {/* Count */}
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {filteredPatients.length} patient{filteredPatients.length === 1 ? "" : "s"}
            {searchTerm || statusFilter !== "all" ? " found" : ""}
          </p>
          <div className="flex items-center gap-3">
            <span role="status" className="text-xs font-medium text-muted-foreground">
              {!offline.online
                ? directory.directory && !directory.cached ? "Offline · partial directory" : "Offline"
                : directory.refreshing ? "Syncing directory…" : directory.connected
                ? (shellReady && directory.cached ? "Offline access ready" : "Connected") : "Connecting…"}
            </span>
            {offline.online && (
              <Button variant="ghost" size="sm" disabled={directory.refreshing} onClick={() => directory.refresh(true)}>
                Refresh
              </Button>
            )}
          </div>
        </div>

        {offline.pending.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm">
            <span role="status">
              {offline.pending.length} pending {offline.pending.length === 1 ? "sync item" : "sync items"}
              {offline.syncError && " · Sync will retry automatically"}
            </span>
            {offline.online && (
              <Button variant="outline" size="sm" onClick={offline.sync}>Sync now</Button>
            )}
          </div>
        )}
        {offline.storageError && (
          <p role="alert" className="mb-3 text-sm text-destructive">Could not access offline storage on this device.</p>
        )}

        {(directory.error || profileError) && (
          <p role="alert" className="mb-3 text-sm text-destructive">{profileError ?? directory.error}</p>
        )}
        {openingDetails && <p role="status" className="mb-3 text-sm text-muted-foreground">Loading patient details…</p>}

        {(directory.loading || directory.refreshing) && !filteredPatients.length ? (
          <div className="flex h-64 w-full items-center justify-center rounded-xl border border-border bg-card">
            <Loader2 className="size-6 animate-spin text-primary" />
            <span className="ml-2 text-sm text-muted-foreground">{searchTerm ? "Searching patients…" : "Loading patients…"}</span>
          </div>
        ) : (
          <>
            {!directory.directory && !offline.online && (
              <p className="mb-3 text-sm text-muted-foreground">Connect once to download the clinic's patient directory.</p>
            )}
            <PatientTable
              patients={filteredPatients.slice(0, visibleCount)}
              onNewVisit={setVisitPatient}
              onEdit={offline.online && directory.connected ? handleEditPatient : undefined}
              onDelete={offline.online && directory.connected ? handleDeletePatient : undefined}
            />
            {filteredPatients.length > visibleCount && (
              <Button variant="outline" className="mt-3 w-full" onClick={() => setVisibleCount((count) => count + 60)}>
                Show more patients
              </Button>
            )}
          </>
        )}
      </main>

      <PatientFormDialog
        open={dialogOpen}
        patient={editingPatient}
        onClose={closeDialog}
        onSubmit={handleSavePatient}
        allowPrescriptionPhotos
      />
      {visitPatient && (
        <NurseVisitDialog
          patient={visitPatient}
          visits={[...new Map([
            ...offline.pending.filter((visit) => !visit.attachToVisitId),
            ...(visitHistory.visits ?? []),
          ].filter((visit) => visit.patientId === visitPatient.id).map((visit) => [visit.id, visit])).values()]
            .sort((a, b) => b.dateStr.localeCompare(a.dateStr) || b.createdAt.localeCompare(a.createdAt))}
          historyLoading={visitHistory.loading}
          historyUnavailableOffline={!offline.online && !visitHistory.visits && Boolean(visitPatient.lastVisit)}
          onClose={() => setVisitPatient(null)}
          onSave={async (photos, existingVisitId) => {
            await offline.queueVisit(visitPatient, photos, existingVisitId)
            setVisitPatient(null)
          }}
        />
      )}
    </div>
  )
}

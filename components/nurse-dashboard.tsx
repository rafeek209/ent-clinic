"use client"

import { useEffect, useMemo, useState } from "react"
import { LogOut, Plus, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PatientTable } from "@/components/patient-table"
import { PatientFormDialog } from "@/components/patient-form-dialog"
import { ThemeToggle } from "@/components/theme-toggle"
import { ClinicBrand } from "@/components/clinic-brand"
import { PatientSearchFilters } from "@/components/patient-search-filters"
import {
  type Patient,
  subscribePatients,
  savePatientToFirestore,
  deletePatientFromFirestore,
} from "@/lib/patients"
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
import Link from "next/link"

export function NurseDashboard() {
  // 1. Call all React Hooks at the very top level before any conditional returns
  const { user, role, loading: authLoading, logout } = useAuth()
  const [patients, setPatients] = useState<Patient[]>([])
  const [loadingPatients, setLoadingPatients] = useState(true)
  const [patientsError, setPatientsError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState<PatientStatusFilter>("all")
  const [investigationFilter, setInvestigationFilter] = useState("all")
  const [savedSummaries, setSavedSummaries] = useState<string[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null)

  // Subscribe to real-time Firestore patient updates
  useEffect(() => {
    if (!user) return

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
  }, [user])

  useEffect(() => {
    if (!user) return
    const unsubscribe = subscribeInvestigationSummaries(setSavedSummaries)
    return () => unsubscribe()
  }, [user])

  const investigationSummaries = useMemo(
    () =>
      uniqueInvestigationSummaries([
        ...savedSummaries,
        ...patients.map((patient) => patient.investigationSummary),
      ]),
    [savedSummaries, patients]
  )

  const filteredPatients = useMemo(
    () =>
      searchPatients(patients, {
        query: searchTerm,
        status: statusFilter,
        investigationSummary: investigationFilter,
      }),
    [patients, searchTerm, statusFilter, investigationFilter]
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

  // 3. Event handlers and main render logic
  async function handleSavePatient(values: Omit<Patient, "id">, id?: string) {
    await savePatientToFirestore(values, id)
    closeDialog()
  }

  async function handleDeletePatient(patient: Patient) {
    await deletePatientFromFirestore(patient.id)
  }

  function handleEditPatient(patient: Patient) {
    setEditingPatient(patient)
    setDialogOpen(true)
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
                  <p className="hidden truncate sm:block">{user.email}</p>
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
            {role === "doctor" && (
              <Link href="/doctor">
                <Button variant="outline" size="sm" className="hidden sm:inline-flex">
                  Doctor View
                </Button>
              </Link>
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
              onQueryChange={setSearchTerm}
              status={statusFilter}
              onStatusChange={setStatusFilter}
              investigationSummary={investigationFilter}
              onInvestigationSummaryChange={setInvestigationFilter}
              investigationSummaries={investigationSummaries}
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
            {searchTerm || investigationFilter !== "all" || statusFilter !== "all" ? " found" : ""}
          </p>
          <span
            className={`flex items-center gap-1.5 text-xs font-medium ${
              patientsError
                ? "text-destructive"
                : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                patientsError ? "bg-destructive" : "bg-emerald-500 animate-pulse"
              }`}
            />
            {patientsError ? "Database unavailable" : "Firestore Connected"}
          </span>
        </div>

        {/* Patient list */}
        {loadingPatients ? (
          <div className="flex h-64 w-full items-center justify-center rounded-xl border border-border bg-card">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <span className="ml-2 text-sm text-muted-foreground">Loading patients from Firestore...</span>
          </div>
        ) : patientsError ? (
          <div className="flex h-64 w-full items-center justify-center rounded-xl border border-destructive/30 bg-card px-6 text-center">
            <p className="text-sm text-destructive">{patientsError}</p>
          </div>
        ) : (
          <PatientTable
            patients={filteredPatients}
            onEdit={handleEditPatient}
            onDelete={handleDeletePatient}
          />
        )}
      </main>

      <PatientFormDialog
        open={dialogOpen}
        patient={editingPatient}
        investigationSummaries={investigationSummaries}
        onClose={closeDialog}
        onSubmit={handleSavePatient}
      />
    </div>
  )
}

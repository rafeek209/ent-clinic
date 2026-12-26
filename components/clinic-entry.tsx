"use client"

import dynamic from "next/dynamic"
import { useAuth, type UserRole } from "@/lib/auth-context"
import { LoginForm } from "@/components/login-form"
import { Loader2 } from "lucide-react"
import { NurseLocale, useClinicLocale } from "@/components/clinic-locale"
import { ClinicUpdate } from "@/components/clinic-update"

function LoadingClinic() {
  const { t } = useClinicLocale()
  return (
    <div role="status" aria-label={t("Loading clinic")} className="flex h-screen w-screen items-center justify-center bg-background">
      <Loader2 className="size-8 animate-spin text-primary" />
    </div>
  )
}

const NurseDashboard = dynamic(
  () => import("@/components/nurse-dashboard").then((module) => module.NurseDashboard),
  { loading: LoadingClinic },
)
const DoctorDashboard = dynamic(
  () => import("@/components/doctor-dashboard").then((module) => module.DoctorDashboard),
  { loading: LoadingClinic },
)

export function ClinicEntry({ onlyRole }: { onlyRole?: UserRole }) {
  return onlyRole === "nurse"
    ? <NurseLocale><ClinicEntryContent onlyRole={onlyRole} /></NurseLocale>
    : <ClinicEntryContent onlyRole={onlyRole} />
}

function ClinicEntryContent({ onlyRole }: { onlyRole?: UserRole }) {
  const { user, role, loading, roleError, logout } = useAuth()
  const { t, isNurse } = useClinicLocale()

  if (loading) return <LoadingClinic />

  if (!user) {
    return <><LoginForm /><ClinicUpdate /></>
  }

  if (roleError || (onlyRole && role !== onlyRole)) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("Clinic access unavailable")}</h1>
        <p className="max-w-md text-sm text-muted-foreground">{isNurse ? t("Sign in with a nurse account to open the nurse app.") : roleError || (onlyRole === "nurse"
          ? t("Sign in with a nurse account to open the nurse app.")
          : "Sign in with a doctor account to open the doctor view.")}</p>
        <button
          type="button"
          onClick={() => logout()}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground"
        >
          {t("Logout")}
        </button>
      </div>
    )
  }

  // Automatically land on Doctor View if Firestore role === "doctor", otherwise Nurse View
  if (role === "doctor") {
    return <><DoctorDashboard /><ClinicUpdate /></>
  }

  return isNurse ? <><NurseDashboard /><ClinicUpdate /></> : <NurseLocale><NurseDashboard /><ClinicUpdate /></NurseLocale>
}

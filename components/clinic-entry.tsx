"use client"

import dynamic from "next/dynamic"
import { useAuth, type UserRole } from "@/lib/auth-context"
import { LoginForm } from "@/components/login-form"
import { Loader2 } from "lucide-react"

function LoadingClinic() {
  return (
    <div role="status" aria-label="Loading clinic" className="flex h-screen w-screen items-center justify-center bg-background">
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
  const { user, role, loading, roleError, logout } = useAuth()

  if (loading) return <LoadingClinic />

  if (!user) {
    return <LoginForm />
  }

  if (roleError || (onlyRole && role !== onlyRole)) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Clinic access unavailable</h1>
        <p className="max-w-md text-sm text-muted-foreground">{roleError || (onlyRole === "nurse"
          ? "Sign in with a nurse account to open the nurse app."
          : "Sign in with a doctor account to open the doctor view.")}</p>
        <button
          type="button"
          onClick={() => logout()}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground"
        >
          Logout
        </button>
      </div>
    )
  }

  // Automatically land on Doctor View if Firestore role === "doctor", otherwise Nurse View
  if (role === "doctor") {
    return <DoctorDashboard />
  }

  return <NurseDashboard />
}

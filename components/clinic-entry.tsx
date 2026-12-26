"use client"

import { useAuth } from "@/lib/auth-context"
import { NurseDashboard } from "@/components/nurse-dashboard"
import { DoctorDashboard } from "@/components/doctor-dashboard"
import { LoginForm } from "@/components/login-form"
import { Loader2 } from "lucide-react"

export function ClinicEntry({ nurseOnly = false }: { nurseOnly?: boolean }) {
  const { user, role, loading, roleError, logout } = useAuth()

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!user) {
    return <LoginForm />
  }

  if (roleError || (nurseOnly && role !== "nurse")) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Clinic access unavailable</h1>
        <p className="max-w-md text-sm text-muted-foreground">{roleError || "Sign in with a nurse account to open the nurse app."}</p>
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

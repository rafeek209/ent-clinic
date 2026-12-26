"use client"

import { useState } from "react"
import { signInWithEmailAndPassword } from "firebase/auth"
import { Lock, UserRound, AlertCircle, Loader2 } from "lucide-react"
import { auth } from "@/lib/firebase"
import { staffSignInEmail } from "@/lib/staff-sign-in"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { NurseLanguageButton, useClinicLocale } from "@/components/clinic-locale"
import { ClinicBrand } from "@/components/clinic-brand"

export function LoginForm() {
  const { t, isNurse } = useClinicLocale()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    const email = staffSignInEmail(username)
    if (!email || !password) {
      setError("Enter your clinic username and password.")
      return
    }

    setLoading(true)

    try {
      await signInWithEmailAndPassword(auth, email, password)
    } catch (err: unknown) {
      const firebaseError = err as { code?: string; message?: string }
      console.error("Auth error:", firebaseError)

      switch (firebaseError.code) {
        case "auth/user-not-found":
        case "auth/wrong-password":
        case "auth/invalid-credential":
          setError("Invalid username or password.")
          break
        case "auth/invalid-email":
          setError("Enter a valid clinic username.")
          break
        default:
          setError((!isNurse && firebaseError.message) || "Authentication failed. Please try again.")
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-background px-4 py-8 sm:py-12">
      <div className="absolute end-4 top-4 flex gap-2 sm:end-8 sm:top-6">
        <NurseLanguageButton />
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="text-center flex flex-col items-center">
          <ClinicBrand size="login" />
          <h1 className="sr-only">ENT Clinic</h1>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-xl sm:p-8">
          {/* Feedback Messages */}
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{t(error)}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="username" className="block text-sm font-medium text-foreground">{t("Username")}</label>
              <div className="relative mt-1.5">
                <UserRound className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username" dir="ltr"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={32}
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background py-2.5 ps-10 pe-3 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-foreground">{t("Password")}</label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password" dir="ltr"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-input bg-background py-2.5 ps-10 pe-3 text-sm text-foreground outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
              </div>
            </div>

            <Button type="submit" disabled={loading} className="w-full py-2.5 font-semibold mt-2">
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("Signing In...")}
                </>
              ) : (
                t("Sign In")
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}

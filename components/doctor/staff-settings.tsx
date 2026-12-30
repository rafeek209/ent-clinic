"use client"

import { useEffect, useState, type FormEvent } from "react"
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth"
import { useAuth, type UserRole } from "@/lib/auth-context"
import { auth } from "@/lib/firebase"
import { staffSignInEmail } from "@/lib/staff-sign-in"
import { ScreenPanel } from "@/components/screen-panel"
import { Button } from "@/components/ui/button"

const field = "w-full rounded-md border border-input bg-background px-3 py-2 text-base"

async function settings(payload: Record<string, string>) {
  const token = await auth.currentUser?.getIdToken(true)
  if (!token) throw new Error("Sign in again.")
  const response = await fetch("/api/staff", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || "Unable to open staff settings.")
  return result
}

export function StaffSettings({ onClose }: { onClose: () => void }) {
  const { logout } = useAuth()
  const [names, setNames] = useState<Record<UserRole, string> | null>(null)
  const [role, setRole] = useState<UserRole>("doctor")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")

  useEffect(() => {
    let active = true
    settings({ action: "list" }).then(result => {
      if (active) setNames(result)
    }).catch(reason => {
      if (active) setError(reason.message)
    })
    return () => { active = false }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const user = auth.currentUser
    if (busy || !names || !user?.email) return
    const values = new FormData(form)
    const username = String(values.get("username"))
    const password = String(values.get("password"))
    setError("")
    setMessage("")
    if (!staffSignInEmail(username)) return setError("Use 1–32 English letters or digits. Dots, underscores and hyphens are allowed after the first character.")
    if (password !== values.get("confirm")) return setError("New passwords must match.")
    setBusy(true)
    try {
      const credential = EmailAuthProvider.credential(user.email, String(values.get("current")))
      await reauthenticateWithCredential(user, credential)
    } catch {
      setError("Could not verify your doctor password. Check your password and connection.")
      setBusy(false)
      return
    }
    try {
      await settings({ action: "save", role, username, password, previousEmail: staffSignInEmail(names[role])! })
      if (role === "doctor") return await logout()
      setNames({ ...names, nurse: username.trim().toLowerCase() })
      form.reset()
      setMessage("Nurse login updated. Use the updated login on the website and app.")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update account.")
    } finally {
      setBusy(false)
    }
  }

  return <ScreenPanel labelledBy="staff-title" onClose={onClose} closeDisabled={busy}>
    <header className="flex items-center justify-between border-b p-4">
      <h2 id="staff-title" className="text-lg font-semibold">Staff accounts</h2>
      <Button variant="outline" disabled={busy} onClick={onClose}>Close</Button>
    </header>
    <div className="space-y-4 overflow-auto p-4 text-sm">
      {names ? <>
        <div className="flex gap-2">
          {(["doctor", "nurse"] as const).map(target =>
            <Button key={target} disabled={busy} aria-pressed={role === target} variant={role === target ? "default" : "outline"}
              onClick={() => { setRole(target); setError(""); setMessage("") }}>
              {target === "doctor" ? "Doctor" : "Nurse"}
            </Button>)}
        </div>
        <form key={role + names[role]} onSubmit={submit} className="space-y-3">
          <label className="block">Username
            <input className={field} name="username" autoComplete="off" defaultValue={names[role]} maxLength={32} required />
          </label>
          <label className="block">New password
            <input className={field} name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} placeholder="Leave blank to keep current password" />
          </label>
          <label className="block">Confirm new password
            <input className={field} name="confirm" type="password" autoComplete="new-password" maxLength={128} />
          </label>
          <label className="block border-t pt-3">Your current doctor password
            <input className={field} name="current" type="password" autoComplete="current-password" required />
          </label>
          {role === "doctor" && <p>Saving signs you out. Sign in again with your updated login.</p>}
          <Button disabled={busy} type="submit">{busy ? "Saving…" : role === "doctor" ? "Save doctor login" : "Save nurse login"}</Button>
        </form>
      </> : !error && <p role="status">Loading accounts…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {message && <p role="status">{message}</p>}
    </div>
  </ScreenPanel>
}

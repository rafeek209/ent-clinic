"use client"

import React, { createContext, useContext, useEffect, useState } from "react"
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth"
import { doc, onSnapshot } from "firebase/firestore"
import { clearNurseDirectory, readNurseDirectory } from "@/lib/nurse-offline"
import { auth, db } from "@/lib/firebase"

export type UserRole = "doctor" | "nurse"

type AuthContextType = {
  user: User | null
  role: UserRole | null
  loading: boolean
  roleError: string | null
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  loading: true,
  roleError: null,
  logout: async () => {},
})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<UserRole | null>(null)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let unsubscribeDoc: (() => void) | null = null
    let session = 0

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      const currentSession = ++session
      let resolvedByServer = false
      unsubscribeDoc?.()
      unsubscribeDoc = null
      setRole(null)
      setLoading(Boolean(currentUser))
      setUser(currentUser)
      setRoleError(null)

      if (currentUser) {
        const userDocRef = doc(db, "users", currentUser.uid)

        // Real-time listener for the user's Firestore document
        unsubscribeDoc = onSnapshot(
          userDocRef,
          { includeMetadataChanges: true },
          async (docSnap) => {
            if (currentSession !== session) return
            if (docSnap.metadata.fromCache) {
              const directory = await readNurseDirectory(currentUser.uid).catch(() => undefined)
              if (!resolvedByServer && currentSession === session && directory) {
                setRole("nurse")
                setLoading(false)
              } else if (!resolvedByServer && currentSession === session && !navigator.onLine) {
                setRoleError("Connect to the internet to set up offline access for this account.")
                setLoading(false)
              }
              return
            }

            resolvedByServer = true
            const assignedRole = docSnap.data()?.role
            const validRole = assignedRole === "doctor" || assignedRole === "nurse"
            setRole(validRole ? assignedRole : null)
            setRoleError(validRole ? null : "A clinic administrator needs to grant this account access.")
            setLoading(false)
            if (assignedRole !== "nurse") {
              void clearNurseDirectory(currentUser.uid).catch(console.error)
            }
          },
          (error) => {
            if (currentSession !== session) return
            resolvedByServer = true
            setRole(null)
            console.error("Error listening to user role in Firestore:", error)
            setRoleError(error.code === "permission-denied"
              ? "Sign out and sign in again with your clinic username."
              : "Could not load this account role from the clinic database.")
            setLoading(false)
          }
        )
      } else {
        setRole(null)
        setRoleError(null)
        setLoading(false)
      }
    })

    return () => {
      session += 1
      unsubscribeAuth()
      if (unsubscribeDoc) unsubscribeDoc()
    }
  }, [])

  async function logout() {
    try {
      const uid = auth.currentUser?.uid
      await firebaseSignOut(auth)
      if (uid) await clearNurseDirectory(uid).catch(console.error)
      setRole(null)
      setRoleError(null)
      // Clear the current document's in-memory financial and medical data on a shared workstation.
      if (role === "doctor") window.location.reload()
    } catch (error) {
      console.error("Error signing out:", error)
    }
  }

  return (
    <AuthContext.Provider value={{ user, role, loading, roleError, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}

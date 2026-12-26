"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import { readNurseDirectory, saveNurseDirectory } from "@/lib/nurse-offline"
import { scanPatientDirectory, type DirectorySnapshot } from "@/lib/patient-directory"

const FULL_REFRESH_MS = 30 * 60 * 1000
const CHECK_CHANGES_MS = 45_000

export function usePatientDirectory(uid: string | undefined, keepOffline = false) {
  const [directory, setDirectory] = useState<DirectorySnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [connected, setConnected] = useState(false)
  const [cached, setCached] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const refreshRef = useRef<(full: boolean) => void>(() => {})
  const removeRef = useRef<(id: string) => void>(() => {})
  const refresh = useCallback((full = false) => refreshRef.current(full), [])
  const remove = useCallback((id: string) => removeRef.current(id), [])

  useEffect(() => {
    setDirectory(null)
    setLoading(Boolean(uid))
    setRefreshing(false)
    setCached(false)
    setConnected(false)
    setError(null)
    if (!uid) return
    const controller = new AbortController()
    const removed = new Set<string>()
    let snapshot: DirectorySnapshot | null = null
    let running = false
    let ready = false
    let queuedRefresh: "full" | "delta" | null = null

    function setSnapshot(next: DirectorySnapshot) {
      snapshot = { ...next, patients: next.patients.filter((patient) => !removed.has(patient.id)) }
      setDirectory(snapshot)
    }

    async function sync(full: boolean) {
      if (controller.signal.aborted || !navigator.onLine || auth.currentUser?.uid !== uid) return
      if (!ready || running) {
        if (full || !queuedRefresh) queuedRefresh = full ? "full" : "delta"
        return
      }

      running = true
      setRefreshing(true)
      let partialWrite: Promise<unknown> | undefined
      try {
        const result = await scanPatientDirectory({
          previous: snapshot,
          nurse: keepOffline,
          full: full || !snapshot?.readTime,
          signal: controller.signal,
          onFirstBatch(patients) {
            if (controller.signal.aborted) return
            const partial = { patients: patients.filter((patient) => !removed.has(patient.id)) }
            setDirectory(partial)
            setLoading(false)
            if (keepOffline) partialWrite = saveNurseDirectory(uid!, partial).catch(() => {
              if (!controller.signal.aborted) setError("Could not save the patient directory for offline use.")
            })
          },
        })
        if (controller.signal.aborted || auth.currentUser?.uid !== uid) return
        setSnapshot(result)
        setConnected(true)
        setError(null)
        if (keepOffline && snapshot) {
          try {
            await partialWrite
            if (controller.signal.aborted || auth.currentUser?.uid !== uid) return
            await saveNurseDirectory(uid!, snapshot)
            if (!controller.signal.aborted) setCached(true)
          } catch {
            if (!controller.signal.aborted) setError("Could not save the patient directory for offline use.")
          }
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          console.error("Could not refresh the patient directory:", reason)
          setConnected(false)
          setError("Could not refresh the patient directory.")
        }
      } finally {
        running = false
        if (!controller.signal.aborted) {
          setLoading(false)
          setRefreshing(false)
          const next = queuedRefresh
          queuedRefresh = null
          if (next) void sync(next === "full")
        }
      }
    }

    function needsFullRefresh() {
      return !snapshot?.scannedAt || Date.now() - snapshot.scannedAt > FULL_REFRESH_MS
    }

    function onFocus() {
      if (document.visibilityState === "visible") void sync(needsFullRefresh())
    }

    function onOffline() {
      setConnected(false)
      setLoading(false)
    }

    refreshRef.current = (full) => { void sync(full) }
    removeRef.current = (id) => {
      removed.add(id)
      if (!snapshot) return
      const next = snapshot
      setSnapshot(next)
      if (keepOffline && snapshot) void saveNurseDirectory(uid, snapshot).catch(() => {
        if (!controller.signal.aborted) setError("Could not update the offline patient directory.")
      })
    }
    void (async () => {
      if (keepOffline) {
        try {
          const saved = await readNurseDirectory(uid)
          if (controller.signal.aborted) return
          if (saved) {
            const safe = saved.nurseProjection ? saved : {
              patients: saved.patients.map((patient) => ({ ...patient, phones: [] })),
            }
            setSnapshot(safe)
            if (!saved.nurseProjection) await saveNurseDirectory(uid, safe)
            if (controller.signal.aborted) return
            setCached(Boolean(saved.scannedAt))
            setLoading(false)
          }
        } catch {
          if (!controller.signal.aborted) setError("Could not load the offline patient directory.")
        }
      }
      if (controller.signal.aborted) return
      ready = true
      if (!navigator.onLine) {
        setLoading(false)
        return
      }
      const force = queuedRefresh === "full"
      queuedRefresh = null
      void sync(force || needsFullRefresh())
    })()

    const interval = window.setInterval(onFocus, CHECK_CHANGES_MS)
    window.addEventListener("online", onFocus)
    window.addEventListener("focus", onFocus)
    window.addEventListener("offline", onOffline)
    return () => {
      controller.abort()
      refreshRef.current = () => {}
      removeRef.current = () => {}
      window.clearInterval(interval)
      window.removeEventListener("online", onFocus)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("offline", onOffline)
    }
  }, [uid, keepOffline])

  return { directory, loading, refreshing, connected, cached, error, refresh, remove }
}

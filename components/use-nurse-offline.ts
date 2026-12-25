"use client"

import { useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import { preparePrescriptionPhoto } from "@/lib/cloud-images"
import { localIsoDate } from "@/lib/local-date"
import { patientProfile, subscribePatients, type Patient } from "@/lib/patients"
import {
  readNurseDirectory,
  readPendingNurseVisits,
  removePendingNurseVisit,
  saveNurseDirectory,
  savePendingNurseVisit,
  type NurseDirectory,
  type PendingNurseVisit,
} from "@/lib/nurse-offline"
import { recordPatientVisit, subscribeClinicVisitDates } from "@/lib/visits"
import { saveVisitPrescriptionPhotos } from "@/lib/visit-prescriptions"
import { rememberInvestigationSummary } from "@/lib/investigation-summaries"

export function useNurseOffline(uid: string | undefined) {
  const [directory, setDirectory] = useState<NurseDirectory | null>(null)
  const [pending, setPending] = useState<PendingNurseVisit[]>([])
  const [online, setOnline] = useState(true)
  const [loading, setLoading] = useState(true)
  const [connected, setConnected] = useState(false)
  const [storageError, setStorageError] = useState(false)
  const [syncError, setSyncError] = useState(false)
  const runSync = useRef<() => void>(() => {})

  useEffect(() => {
    if (!uid) return
    let active = true
    let syncing = false
    let anotherPass = false
    let liveDirectory: NurseDirectory | undefined
    let visits: NurseDirectory["visits"]
    setOnline(navigator.onLine)
    setLoading(true)

    function updateDirectory(update: NurseDirectory) {
      if (!active) return
      liveDirectory = update
      setDirectory(update)
      void saveNurseDirectory(uid!, update).catch(() => {
        if (active) setStorageError(true)
      })
    }

    void readNurseDirectory(uid).then((cache) => {
      if (!active) return
      if (!liveDirectory && cache) {
        liveDirectory = { ...cache, visits: visits ?? cache.visits }
        setDirectory(liveDirectory)
      } else if (liveDirectory && !visits && cache?.visits) {
        updateDirectory({ ...liveDirectory, visits: cache.visits })
      }
      if (cache || !navigator.onLine) setLoading(false)
    }).catch(() => {
      if (active) {
        setStorageError(true)
        if (!navigator.onLine) setLoading(false)
      }
    })

    const stopPatients = subscribePatients((patients) => {
      updateDirectory({ patients, visits: visits ?? liveDirectory?.visits })
      setConnected(true)
      setLoading(false)
    }, () => {
      if (!active) return
      setConnected(false)
      setLoading(false)
    }, true)
    const stopVisits = subscribeClinicVisitDates((result) => {
      visits = result
      if (liveDirectory) updateDirectory({ ...liveDirectory, visits })
    }, () => {
      if (active) setConnected(false)
    })

    async function sync() {
      if (!active) return
      if (syncing) {
        anotherPass = true
        return
      }
      syncing = true
      try {
        const queued = await readPendingNurseVisits(uid!)
        if (!active) return
        setPending(queued)
        if (!navigator.onLine || !queued.length) return

        let failed = false
        for (const visit of queued) {
          if (!active || !navigator.onLine || auth.currentUser?.uid !== uid) break
          try {
            const profile = visit.newPatient && patientProfile(visit.newPatient)
            if (!visit.attachToVisitId) await recordPatientVisit({ ...visit, newPatient: profile })
            if (!active || auth.currentUser?.uid !== uid) break
            const photos = await Promise.all(visit.photos.map(async (photo) => ({
              id: photo.id,
              bytes: new Uint8Array(await photo.blob.arrayBuffer()),
            })))
            await saveVisitPrescriptionPhotos(visit.patientId, visit.attachToVisitId ?? visit.id, uid!, photos)
            await removePendingNurseVisit(visit.id)
            if (profile?.investigationSummary) {
              void rememberInvestigationSummary(profile.investigationSummary).catch(() => {})
            }
          } catch (error) {
            console.error("Could not sync a nurse visit:", error)
            failed = true
          }
        }
        const remaining = await readPendingNurseVisits(uid!)
        if (active) {
          setPending(remaining)
          setSyncError(failed && remaining.length > 0)
        }
      } catch (error) {
        console.error("Could not access the offline visit queue:", error)
        if (active) setStorageError(true)
      } finally {
        syncing = false
        if (anotherPass && active) {
          anotherPass = false
          void sync()
        }
      }
    }

    function handleConnection() {
      setOnline(navigator.onLine)
      if (!navigator.onLine) setLoading(false)
      void sync()
    }

    runSync.current = () => { void sync() }
    void sync()
    const interval = window.setInterval(sync, 20_000)
    window.addEventListener("online", handleConnection)
    window.addEventListener("offline", handleConnection)
    window.addEventListener("focus", handleConnection)
    return () => {
      active = false
      stopPatients()
      stopVisits()
      window.clearInterval(interval)
      window.removeEventListener("online", handleConnection)
      window.removeEventListener("offline", handleConnection)
      window.removeEventListener("focus", handleConnection)
      runSync.current = () => {}
    }
  }, [uid])

  async function queueVisit(patient: Patient | Omit<Patient, "id">, files: File[], attachToVisitId?: string) {
    if (!uid) throw new Error("Sign in to save a visit.")
    if (attachToVisitId && !files.length) throw new Error("Choose at least one prescription photo.")
    const creating = !("id" in patient)
    const now = new Date()
    const entry: PendingNurseVisit = {
      id: crypto.randomUUID(),
      uid,
      patientId: creating ? crypto.randomUUID() : patient.id,
      patientName: patient.fullName,
      dateStr: creating && patient.lastVisit ? patient.lastVisit : localIsoDate(now),
      createdAt: now.toISOString(),
      newPatient: creating ? patient : undefined,
      attachToVisitId,
      photos: await Promise.all(files.map(async (file) => ({
        id: crypto.randomUUID(),
        blob: await preparePrescriptionPhoto(file),
      }))),
    }
    await savePendingNurseVisit(entry)
    setPending((previous) => [...previous.filter((visit) => visit.id !== entry.id), entry])
    runSync.current()
  }

  return { directory, pending, online, loading, connected, storageError, syncError, queueVisit, sync: () => runSync.current() }
}

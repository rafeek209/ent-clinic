"use client"

import { useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import { preparePrescriptionPhoto } from "@/lib/cloud-images"
import { localIsoDate } from "@/lib/local-date"
import { patientProfile, type Patient, type PatientDirectoryEntry } from "@/lib/patients"
import {
  readPendingNurseVisits,
  removePendingNurseVisit,
  replacePendingNurseVisit,
  savePendingNurseVisit,
  type PendingNurseVisit,
} from "@/lib/nurse-offline"
import { recordPatientVisit } from "@/lib/visits"
import { saveVisitPrescriptionPhotos } from "@/lib/visit-prescriptions"
import { ReExamUnavailable, type VisitKind } from "@/lib/re-examinations"

export function useNurseOffline(uid: string | undefined, onDirectoryChange: () => void) {
  const [pending, setPending] = useState<PendingNurseVisit[]>([])
  const [online, setOnline] = useState(true)
  const [storageError, setStorageError] = useState(false)
  const [syncError, setSyncError] = useState(false)
  const [reexamConflicts, setReexamConflicts] = useState<PendingNurseVisit[]>([])
  const runSync = useRef<() => void>(() => {})

  useEffect(() => {
    if (!uid) return
    let active = true
    let syncing = false
    let anotherPass = false
    setOnline(navigator.onLine)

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
        const conflicts: PendingNurseVisit[] = []
        let directoryChanged = false
        for (const visit of queued) {
          if (!active || !navigator.onLine || auth.currentUser?.uid !== uid) break
          try {
            const profile = visit.newPatient && patientProfile(visit.newPatient, visit.dateStr)
            const visitId = visit.attachToVisitId ?? await recordPatientVisit({
              ...visit,
              newPatient: profile,
              photoReservation: visit.photos.length ? {
                photoOwner: uid!, queuedPhotoIds: visit.photos.map((photo) => photo.id),
              } : undefined,
            })
            if (!visit.attachToVisitId) directoryChanged = true
            if (!active || auth.currentUser?.uid !== uid) break
            const photos = await Promise.all(visit.photos.map(async (photo) => ({
              id: photo.id,
              bytes: new Uint8Array(await photo.blob.arrayBuffer()),
            })))
            await saveVisitPrescriptionPhotos(visit.patientId, visitId, uid!, photos)
            await removePendingNurseVisit(visit.id)
          } catch (error) {
            if (error instanceof ReExamUnavailable) {
              conflicts.push(visit)
              continue
            }
            console.error("Could not sync a nurse visit:", error)
            failed = true
          }
        }
        if (active && directoryChanged) onDirectoryChange()
        const remaining = await readPendingNurseVisits(uid!)
        if (active) {
          setPending(remaining)
          setReexamConflicts(conflicts)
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
      window.clearInterval(interval)
      window.removeEventListener("online", handleConnection)
      window.removeEventListener("offline", handleConnection)
      window.removeEventListener("focus", handleConnection)
      runSync.current = () => {}
    }
  }, [uid, onDirectoryChange])

  async function queueVisit(patient: PatientDirectoryEntry | Omit<Patient, "id">, files: File[], attachToVisitId?: string, requestedKind: VisitKind = "regular") {
    if (!uid) throw new Error("Sign in to save a visit.")
    if (attachToVisitId && !files.length) throw new Error("Choose at least one prescription photo.")
    const creating = !("id" in patient)
    const now = new Date()
    const pendingTarget = attachToVisitId && pending.find((visit) =>
      visit.id === attachToVisitId && visit.dateStr === localIsoDate(now) && !visit.attachToVisitId && !creating && visit.patientId === patient.id)
    const entry: PendingNurseVisit = {
      id: crypto.randomUUID(),
      uid,
      patientId: creating ? crypto.randomUUID() : patient.id,
      patientName: patient.fullName,
      dateStr: localIsoDate(now),
      createdAt: now.toISOString(),
      newPatient: creating ? patient : undefined,
      attachToVisitId: pendingTarget ? undefined : attachToVisitId,
      requestedKind: pendingTarget ? pendingTarget.requestedKind : requestedKind,
      photos: await Promise.all(files.map(async (file) => ({
        id: crypto.randomUUID(),
        blob: await preparePrescriptionPhoto(file),
      }))),
    }
    await savePendingNurseVisit(entry)
    setPending((previous) => [...previous.filter((visit) => visit.id !== entry.id), entry])
    runSync.current()
  }

  async function chooseNewVisit(conflict: PendingNurseVisit) {
    if (!uid || conflict.uid !== uid) return
    const queued = (await readPendingNurseVisits(uid)).find((item) => item.id === conflict.id)
    if (!queued) return
    await replacePendingNurseVisit({ ...queued, requestedKind: "regular" })
    setReexamConflicts((previous) => previous.filter((item) => item.id !== conflict.id))
    runSync.current()
  }

  return { pending, online, storageError, syncError, queueVisit, reexamConflicts, chooseNewVisit, sync: () => runSync.current() }
}

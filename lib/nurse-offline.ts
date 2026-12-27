import { localIsoDate } from "@/lib/local-date"
import type { DirectorySnapshot } from "@/lib/patient-directory"
import type { Patient, PatientDirectoryEntry } from "@/lib/patients"
import type { PatientVisit } from "@/lib/visits"
import type { VisitKind } from "@/lib/re-examinations"

export type PendingNurseVisit = {
  id: string
  uid: string
  patientId: string
  patientName: string
  dateStr: string
  createdAt: string
  attachToVisitId?: string
  requestedKind?: VisitKind
  newPatient?: Omit<Patient, "id">
  photos: { id: string; blob: Blob }[]
}

const DB_NAME = "clinic-nurse-offline"

function openOfflineDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 3)
    request.onupgradeneeded = (event) => {
      const db = request.result
      if (event.oldVersion === 0) {
        db.createObjectStore("directory")
        db.createObjectStore("visits", { keyPath: "id" }).createIndex("uid", "uid")
      }
      const today = localIsoDate()
      if (event.oldVersion === 2) {
        const previous = request.transaction!.objectStore("patientHistory").openCursor()
        previous.onsuccess = () => {
          const cursor = previous.result
          if (!cursor) return
          const visits = (cursor.value.visits as PatientVisit[]).filter((visit) => visit.dateStr === today)
          if (visits.length) cursor.update({ ...cursor.value, visits })
          else cursor.delete()
          cursor.continue()
        }
        return
      }
      const history = db.createObjectStore("patientHistory", { keyPath: ["uid", "patientId"] })
      history.createIndex("uid", "uid")
      if (event.oldVersion !== 1) return

      // Keep visit dates downloaded by the old app and remove profile details from its directory.
      const cursorRequest = request.transaction!.objectStore("directory").openCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return
        const old = cursor.value as { patients?: PatientDirectoryEntry[]; visits?: PatientVisit[] }
        const byPatient = new Map<string, PatientVisit[]>()
        for (const visit of old.visits ?? []) {
          if (visit.dateStr !== today) continue
          const visits = byPatient.get(visit.patientId) ?? []
          visits.push(visit)
          byPatient.set(visit.patientId, visits)
        }
        for (const [patientId, visits] of byPatient) history.put({ uid: cursor.key, patientId, visits })
        cursor.update({
          scannedAt: Date.now(),
          patients: (old.patients ?? []).map(({ id, fullName, phones, lastVisit, freeReExam, reExamWindow }) =>
            ({ id, fullName, phones, lastVisit, freeReExam, reExamWindow })
          ),
        })
        cursor.continue()
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function useStore<T>(
  name: "directory" | "visits" | "patientHistory",
  mode: IDBTransactionMode,
  execute: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openOfflineDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(name, mode)
      const request = execute(transaction.objectStore(name))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not save data on this device."))
    })
  } finally {
    database.close()
  }
}

export function readNurseDirectory(uid: string): Promise<DirectorySnapshot | undefined> {
  return useStore("directory", "readonly", (store) => store.get(uid))
}

export function saveNurseDirectory(uid: string, directory: DirectorySnapshot) {
  return useStore("directory", "readwrite", (store) => store.put(directory, uid))
}

export async function readNurseVisitHistory(uid: string, patientId: string): Promise<PatientVisit[] | undefined> {
  const history = await useStore("patientHistory", "readonly", (store) => store.get([uid, patientId]))
  return history?.visits?.filter((visit: PatientVisit) => visit.dateStr === localIsoDate())
}

export function saveNurseVisitHistory(uid: string, patientId: string, visits: PatientVisit[]) {
  return useStore("patientHistory", "readwrite", (store) => store.put({ uid, patientId, visits }))
}

export async function clearNurseDirectory(uid: string) {
  const database = await openOfflineDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(["directory", "patientHistory"], "readwrite")
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore("directory").delete(uid)
      const request = transaction.objectStore("patientHistory").index("uid").openCursor(uid)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        cursor.delete()
        cursor.continue()
      }
    })
  } finally {
    database.close()
  }
}

export function savePendingNurseVisit(visit: PendingNurseVisit) {
  return useStore("visits", "readwrite", (store) => store.add(visit))
}

export function replacePendingNurseVisit(visit: PendingNurseVisit) {
  return useStore("visits", "readwrite", (store) => store.put(visit))
}

export async function readPendingNurseVisits(uid: string): Promise<PendingNurseVisit[]> {
  const entries: PendingNurseVisit[] = await useStore("visits", "readonly", (store) => store.index("uid").getAll(uid))
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function removePendingNurseVisit(visitId: string) {
  return useStore("visits", "readwrite", (store) => store.delete(visitId))
}

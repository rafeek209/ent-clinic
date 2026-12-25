import type { Patient } from "@/lib/patients"
import type { PatientVisit } from "@/lib/visits"

export type PendingNurseVisit = {
  id: string
  uid: string
  patientId: string
  patientName: string
  dateStr: string
  createdAt: string
  attachToVisitId?: string
  newPatient?: Omit<Patient, "id">
  photos: { id: string; blob: Blob }[]
}

const DB_NAME = "clinic-nurse-offline"

async function useStore<T>(
  name: "directory" | "visits",
  mode: IDBTransactionMode,
  execute: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("directory")
      request.result.createObjectStore("visits", { keyPath: "id" }).createIndex("uid", "uid")
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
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

export type NurseDirectory = {
  patients: Patient[]
  visits?: PatientVisit[]
}

export function readNurseDirectory(uid: string): Promise<NurseDirectory | undefined> {
  return useStore("directory", "readonly", (store) => store.get(uid))
}

export function saveNurseDirectory(uid: string, directory: NurseDirectory) {
  return useStore("directory", "readwrite", (store) => store.put(directory, uid))
}

export function clearNurseDirectory(uid: string) {
  return useStore("directory", "readwrite", (store) => store.delete(uid))
}

export function savePendingNurseVisit(visit: PendingNurseVisit) {
  return useStore("visits", "readwrite", (store) => store.add(visit))
}

export async function readPendingNurseVisits(uid: string): Promise<PendingNurseVisit[]> {
  const entries: PendingNurseVisit[] = await useStore("visits", "readonly", (store) => store.index("uid").getAll(uid))
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function removePendingNurseVisit(visitId: string) {
  return useStore("visits", "readwrite", (store) => store.delete(visitId))
}

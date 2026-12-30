import {
  collection,
  onSnapshot,
  doc,
  getDocs,
  getDocFromServer,
  serverTimestamp,
  updateDoc,
  deleteDoc,
  query,
  where,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import { localIsoDate } from "@/lib/local-date"
import { patientVisits, recordPatientVisit, storedLastVisit, storedReExamWindow } from "@/lib/visits"
import { isReExamAvailable, type ReExamWindow } from "@/lib/re-examinations"
import { deleteClinicImagesForPatient } from "@/lib/cloud-images"
import { cancelPendingPatientServices } from "@/lib/clinic-services"

export type PatientDirectoryEntry = {
  id: string
  fullName: string
  phones: string[]
  address?: string
  lastVisit?: string
  freeReExam?: boolean
  reExamWindow?: ReExamWindow | null
}

export type Patient = PatientDirectoryEntry & {
  age: number
  ageMonths?: number
  ageRecordedOn?: string
  address: string
  job: string
}

export const emptyPatient: Omit<Patient, "id"> = {
  fullName: "",
  age: 0,
  address: "",
  phones: [""],
  job: "",
  lastVisit: localIsoDate(),
  freeReExam: false,
}

const PATIENTS_COLLECTION = "patients"

function phoneList(values: string[]) {
  return values.flatMap((value) => value.split(/[,،;؛\n]/))
    .map((phone) => phone.trim().replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15)))
    .filter((phone) => phone && phone !== "N/A")
}

/**
 * Formats a "YYYY-MM-DD" string or date into a readable format like "Aug 17, 2026".
 */
export function formatDate(dateStr?: string, locale = "en-US"): string {
  if (!dateStr) return "N/A"

  const parts = dateStr.split("-").map(Number)
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    const [year, month, day] = parts
    const d = new Date(year, month - 1, day)
    return d.toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }

  return dateStr
}

// Older profiles recorded an age without the day it was entered.
const legacyAgeDay = "2026-12-30"

export function currentAge(patient: Pick<Patient, "age" | "ageMonths" | "ageRecordedOn">, today: string) {
  const [year, month, day] = today.split("-").map(Number)
  const [startYear, startMonth, startDay] = (patient.ageRecordedOn || legacyAgeDay).split("-").map(Number)
  const anniversary = Math.min(startDay, new Date(year, month, 0).getDate())
  const elapsed = (year - startYear) * 12 + month - startMonth - Number(day < anniversary)
  const total = patient.age * 12 + (patient.ageMonths ?? 0) + (elapsed > 0 ? elapsed : 0)
  return { age: Math.floor(total / 12), ageMonths: total % 12 }
}

export function formatAge(years: number, months = 0) {
  const parts: string[] = []
  if (years || !months) parts.push(`${years} ${years === 1 ? "year" : "years"}`)
  if (months) parts.push(`${months} ${months === 1 ? "month" : "months"}`)
  return parts.join(" ")
}

export function readPatientDirectoryEntry(id: string, data: Record<string, unknown>): PatientDirectoryEntry {
  const reExamWindow = storedReExamWindow(data)
  const phones = phoneList(Array.isArray(data.phones) && data.phones.length > 0
    ? data.phones.map(String).filter((phone) => phone.trim())
    : typeof data.phone === "string" ? [data.phone] : [])
  return {
    id,
    fullName: typeof data.fullName === "string" ? data.fullName : "",
    phones: phones.length ? phones : ["N/A"],
    address: typeof data.address === "string" ? data.address : undefined,
    lastVisit: storedLastVisit(data),
    freeReExam: isReExamAvailable(reExamWindow, localIsoDate()),
    reExamWindow,
  }
}

function parsePatient(id: string, data: Record<string, unknown>): Patient {
  return {
    ...readPatientDirectoryEntry(id, data),
    age: Number(data.age) || 0,
    ageMonths: Number(data.ageMonths) || 0,
    ageRecordedOn: typeof data.ageRecordedOn === "string" ? data.ageRecordedOn : legacyAgeDay,
    address: typeof data.address === "string" ? data.address : "",
    job: typeof data.job === "string" ? data.job : "",
  }
}

export async function fetchPatientDetails(id: string): Promise<Patient | null> {
  const snapshot = await getDocFromServer(doc(db, PATIENTS_COLLECTION, id))
  return snapshot.exists() ? parsePatient(id, snapshot.data()) : null
}

export function subscribePatientDetails(
  id: string,
  onChange: (patient: Patient | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(doc(db, PATIENTS_COLLECTION, id), { includeMetadataChanges: true }, (snapshot) => {
    if (!snapshot.exists() && snapshot.metadata.fromCache) return
    onChange(snapshot.exists() ? parsePatient(id, snapshot.data()) : null)
  }, onError)
}

export function patientProfile(values: Omit<Patient, "id">, recordedOn = localIsoDate()) {
  const phones = phoneList(values.phones)
  return {
    fullName: values.fullName,
    age: values.age,
    ageMonths: values.ageMonths ?? 0,
    ageRecordedOn: values.ageRecordedOn || recordedOn,
    address: values.address,
    phones: phones.length ? phones : ["N/A"],
    job: values.job,
  }
}

export async function savePatientToFirestore(
  values: Omit<Patient, "id">,
  id?: string
): Promise<string> {
  const profile = patientProfile(values)
  const savedId = id ?? doc(collection(db, PATIENTS_COLLECTION)).id
  if (id) {
    await updateDoc(doc(db, PATIENTS_COLLECTION, id), { ...profile, directoryUpdatedAt: serverTimestamp() })
  } else {
    await recordPatientVisit({
      patientId: savedId,
      id: crypto.randomUUID(),
      dateStr: values.lastVisit || localIsoDate(),
      createdAt: new Date().toISOString(),
      newPatient: profile,
    })
  }

  return savedId
}

async function deleteQueryDocs(
  docsQuery: Parameters<typeof getDocs>[0]
): Promise<void> {
  const snapshot = await getDocs(docsQuery)
  const refs = snapshot.docs.map((docSnap) => docSnap.ref)
  for (let index = 0; index < refs.length; index += 20) {
    await Promise.all(refs.slice(index, index + 20).map((ref) => deleteDoc(ref)))
  }
}

/**
 * Delete a patient and the related visits, record, surgeries, and stored photos.
 */
export async function deletePatientFromFirestore(id: string): Promise<void> {
  await cancelPendingPatientServices(id)
  const visits = await getDocs(patientVisits(id))
  for (const visit of visits.docs) {
    await deleteQueryDocs(query(collection(visit.ref, "prescriptionPhotos")))
    await deleteDoc(doc(db, "medicalRecords", id, "visitRecords", visit.id))
    await deleteDoc(doc(db, "medicalRecords", id, "visitDiagnoses", visit.id))
    await deleteDoc(visit.ref)
  }
  await deleteQueryDocs(query(collection(db, PATIENTS_COLLECTION, id, "reExamGrants")))
  await deleteQueryDocs(query(collection(db, "medicalRecords", id, "visitCharges")))

  try {
    await deleteDoc(doc(db, "medicalRecords", id))
  } catch (error) {
    console.warn("Could not delete the medical record for this patient:", error)
  }

  try {
    await deleteQueryDocs(query(collection(db, "surgeries"), where("patientId", "==", id)))
  } catch (error) {
    console.warn("Could not delete surgeries for this patient:", error)
  }

  await deleteClinicImagesForPatient(id)
  await deleteDoc(doc(db, PATIENTS_COLLECTION, id))
}

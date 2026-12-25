import {
  collection,
  onSnapshot,
  doc,
  getDocs,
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
import {
  normalizeInvestigationSummary,
  rememberInvestigationSummary,
} from "@/lib/investigation-summaries"

export type Patient = {
  id: string
  fullName: string
  age: number
  address: string
  phones: string[]
  job: string
  lastVisit?: string // Stored as "YYYY-MM-DD" for form inputs, derived from Firestore Timestamp
  freeReExam?: boolean
  reExamWindow?: ReExamWindow | null
  investigationSummary?: string
}

export const emptyPatient: Omit<Patient, "id"> = {
  fullName: "",
  age: 0,
  address: "",
  phones: [""],
  job: "",
  lastVisit: localIsoDate(),
  freeReExam: false,
  investigationSummary: "",
}

const PATIENTS_COLLECTION = "patients"

/**
 * Formats a "YYYY-MM-DD" string or date into a readable format like "Aug 17, 2026".
 */
export function formatDate(dateStr?: string): string {
  if (!dateStr) return "N/A"

  const parts = dateStr.split("-").map(Number)
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    const [year, month, day] = parts
    const d = new Date(year, month - 1, day)
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }

  return dateStr
}

/**
 * Subscribe to real-time updates from Firestore 'patients' collection.
 */
export function subscribePatients(
  callback: (patients: Patient[]) => void,
  onError?: (error: Error) => void,
  serverOnly = false,
) {
  const colRef = collection(db, PATIENTS_COLLECTION)

  return onSnapshot(
    colRef,
    { includeMetadataChanges: serverOnly },
    (snapshot) => {
      if (serverOnly && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) return
      if (snapshot.empty) {
        callback([])
        return
      }

      const list: Patient[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data()
        const reExamWindow = storedReExamWindow(data)

        // Parse phones array (support legacy single string `phone` field)
        let parsedPhones: string[] = []
        if (Array.isArray(data.phones) && data.phones.length > 0) {
          parsedPhones = data.phones.map(String).filter((p) => p.trim() !== "")
        } else if (data.phone && typeof data.phone === "string") {
          parsedPhones = [data.phone]
        }
        if (parsedPhones.length === 0) {
          parsedPhones = ["N/A"]
        }

        return {
          id: docSnap.id,
          fullName: data.fullName || "",
          age: Number(data.age) || 0,
          address: data.address || "",
          phones: parsedPhones,
          job: data.job || "",
          lastVisit: storedLastVisit(data),
          freeReExam: isReExamAvailable(reExamWindow, localIsoDate()),
          reExamWindow,
          investigationSummary: normalizeInvestigationSummary(
            typeof data.investigationSummary === "string" ? data.investigationSummary : ""
          ),
        }
      })
      list.sort((a, b) =>
        a.fullName.localeCompare(b.fullName, ["ar", "en"], { sensitivity: "base" })
      )
      callback(list)
    },
    (err) => {
      console.error("Firestore patients subscription error:", err)
      if (onError) onError(err)
    }
  )
}

export function patientProfile(values: Omit<Patient, "id">) {
  const phones = values.phones.map((phone) => phone.trim()).filter(Boolean)
  return {
    fullName: values.fullName,
    age: values.age,
    address: values.address,
    phones: phones.length ? phones : ["N/A"],
    job: values.job,
    investigationSummary: normalizeInvestigationSummary(values.investigationSummary),
  }
}

export async function savePatientToFirestore(
  values: Omit<Patient, "id">,
  id?: string
): Promise<string> {
  const profile = patientProfile(values)
  const savedId = id ?? doc(collection(db, PATIENTS_COLLECTION)).id
  if (id) {
    await updateDoc(doc(db, PATIENTS_COLLECTION, id), profile)
  } else {
    await recordPatientVisit({
      patientId: savedId,
      id: crypto.randomUUID(),
      dateStr: values.lastVisit || localIsoDate(),
      createdAt: new Date().toISOString(),
      newPatient: profile,
    })
  }

  if (profile.investigationSummary) {
    void rememberInvestigationSummary(profile.investigationSummary).catch((error) => {
      console.warn("Could not save the investigation summary to the clinic list:", error)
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
  const visits = await getDocs(patientVisits(id))
  for (const visit of visits.docs) {
    await deleteQueryDocs(query(collection(visit.ref, "prescriptionPhotos")))
    await deleteDoc(doc(db, "medicalRecords", id, "visitRecords", visit.id))
    await deleteDoc(doc(db, "medicalRecords", id, "visitDiagnoses", visit.id))
    await deleteDoc(visit.ref)
  }
  await deleteQueryDocs(query(collection(db, PATIENTS_COLLECTION, id, "reExamGrants")))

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

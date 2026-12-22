import {
  collection,
  onSnapshot,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  deleteDoc,
  query,
  where,
  Timestamp,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import { localIsoDate } from "@/lib/local-date"
import { recordPatientVisit } from "@/lib/visits"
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
 * Parses raw Firestore values (Timestamp, Date, string) for 'last visit' into "YYYY-MM-DD" string.
 */
export function parseLastVisit(raw: unknown): string {
  if (!raw) return localIsoDate()

  if (
    typeof raw === "object" &&
    raw !== null &&
    "toDate" in raw &&
    typeof (raw as { toDate: () => Date }).toDate === "function"
  ) {
    const d = (raw as { toDate: () => Date }).toDate()
    return localIsoDate(d)
  }

  if (raw instanceof Date) {
    return localIsoDate(raw)
  }

  if (typeof raw === "string") {
    return raw.slice(0, 10)
  }

  return localIsoDate()
}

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
  onError?: (error: Error) => void
) {
  const colRef = collection(db, PATIENTS_COLLECTION)

  return onSnapshot(
    colRef,
    (snapshot) => {
      if (snapshot.empty) {
        callback([])
        return
      }

      const list: Patient[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data()
        const rawLastVisit = data["last visit"] ?? data.lastVisit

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
          lastVisit: parseLastVisit(rawLastVisit),
          freeReExam: Boolean(data.freeReExam),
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

/**
 * Save a patient to Firestore, writing 'last visit' as a Firestore Timestamp and logging a visit history entry.
 */
export async function savePatientToFirestore(
  values: Omit<Patient, "id">,
  id?: string
): Promise<string> {
  const cleanPhones = values.phones.map((p) => p.trim()).filter(Boolean)

  const payload: Record<string, unknown> = {
    fullName: values.fullName,
    age: values.age,
    address: values.address,
    phones: cleanPhones.length > 0 ? cleanPhones : ["N/A"],
    job: values.job,
    freeReExam: Boolean(values.freeReExam),
    investigationSummary: normalizeInvestigationSummary(values.investigationSummary),
  }

  if (values.lastVisit) {
    const [y, m, d] = values.lastVisit.split("-").map(Number)
    if (y && m && d) {
      payload["last visit"] = Timestamp.fromDate(new Date(y, m - 1, d))
    }
  }

  let savedId = id
  let previousLastVisit: string | null = null
  if (savedId) {
    const docRef = doc(db, PATIENTS_COLLECTION, savedId)
    const existing = await getDoc(docRef)
    if (existing.exists()) {
      const data = existing.data()
      previousLastVisit = parseLastVisit(data["last visit"] ?? data.lastVisit)
    }
    await setDoc(docRef, payload, { merge: true })
  } else {
    const docRef = await addDoc(collection(db, PATIENTS_COLLECTION), payload)
    savedId = docRef.id
  }

  // Record a visit only for a new patient or a changed last-visit date.
  const shouldRecordVisit =
    Boolean(values.lastVisit && savedId) &&
    (!id || previousLastVisit !== values.lastVisit)
  if (shouldRecordVisit && savedId && values.lastVisit) {
    try {
      await recordPatientVisit(savedId, values.fullName, values.lastVisit)
    } catch (err) {
      console.error("Error logging visit history entry:", err)
    }
  }

  const summary = normalizeInvestigationSummary(values.investigationSummary)
  if (summary) {
    try {
      await rememberInvestigationSummary(summary)
    } catch (err) {
      console.error("Could not save the investigation summary to the clinic list:", err)
    }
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
  await deleteQueryDocs(query(collection(db, PATIENTS_COLLECTION, id, "visits")))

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

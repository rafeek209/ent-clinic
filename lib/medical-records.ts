import { collection, doc, setDoc, onSnapshot } from "firebase/firestore"
import { ref, uploadBytes, getDownloadURL } from "firebase/storage"
import { db, storage } from "@/lib/firebase"
import {
  sanitizePersistedImageUrl,
  uploadImageWithCloudFallback,
} from "@/lib/cloud-images"

export type ExaminationPhoto = {
  id: string
  url: string | null
  description: string
}

export type MedicalRecord = {
  patientId: string
  labNotes: string
  xrayImageUrl: string | null
  history: string
  historyImageUrl: string | null
  oldPrescriptionUrl: string | null
  newPrescription: string
  examinationNotes: string
  examinations: ExaminationPhoto[]
}

// Image fields that accept a single uploaded picture across the tabs.
export type ImageField = "xrayImageUrl" | "historyImageUrl" | "oldPrescriptionUrl"

const COLLECTION_NAME = "medicalRecords"

function parseMedicalRecord(patientId: string, data: Record<string, unknown>): MedicalRecord {
  return {
    patientId,
    labNotes: (data.labNotes as string) ?? "",
    xrayImageUrl: sanitizePersistedImageUrl(data.xrayImageUrl as string | null),
    history: (data.history as string) ?? "",
    historyImageUrl: sanitizePersistedImageUrl(data.historyImageUrl as string | null),
    oldPrescriptionUrl: sanitizePersistedImageUrl(data.oldPrescriptionUrl as string | null),
    newPrescription: (data.newPrescription as string) ?? "",
    examinationNotes: (data.examinationNotes as string) ?? "",
    examinations: Array.isArray(data.examinations)
      ? (data.examinations as ExaminationPhoto[]).map((exam) => ({
          ...exam,
          url: sanitizePersistedImageUrl(exam.url),
        }))
      : [],
  }
}

export function getDefaultMedicalRecord(patientId: string): MedicalRecord {
  return {
    patientId,
    labNotes: "",
    xrayImageUrl: null,
    history: "",
    historyImageUrl: null,
    oldPrescriptionUrl: null,
    newPrescription: "",
    examinationNotes: "",
    examinations: [],
  }
}

/**
 * Subscribe to a patient's medical record document in Firestore in real-time.
 */
export function subscribeMedicalRecord(
  patientId: string,
  callback: (record: MedicalRecord) => void,
  onError?: (error: Error) => void
) {
  const docRef = doc(db, COLLECTION_NAME, patientId)

  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        callback(parseMedicalRecord(patientId, docSnap.data() as Record<string, unknown>))
      } else {
        callback(getDefaultMedicalRecord(patientId))
      }
    },
    (err) => {
      console.error("Error subscribing to medical record:", err)
      if (onError) onError(err)
    }
  )
}

/**
 * Subscribe to every medical record so doctor search can match examination text.
 */
export function subscribeMedicalRecords(
  callback: (records: Record<string, MedicalRecord>) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    collection(db, COLLECTION_NAME),
    (snapshot) => {
      const records: Record<string, MedicalRecord> = {}
      for (const docSnap of snapshot.docs) {
        records[docSnap.id] = parseMedicalRecord(
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        )
      }
      callback(records)
    },
    (err) => {
      console.error("Error subscribing to medical records:", err)
      if (onError) onError(err)
    }
  )
}

/**
 * Save medical record text notes & data directly to Firestore.
 */
export async function saveMedicalRecordToFirestore(record: MedicalRecord): Promise<void> {
  const docRef = doc(db, COLLECTION_NAME, record.patientId)
  await setDoc(
    docRef,
    {
      patientId: record.patientId,
      labNotes: record.labNotes || "",
      xrayImageUrl: sanitizePersistedImageUrl(record.xrayImageUrl),
      history: record.history || "",
      historyImageUrl: sanitizePersistedImageUrl(record.historyImageUrl),
      oldPrescriptionUrl: sanitizePersistedImageUrl(record.oldPrescriptionUrl),
      newPrescription: record.newPrescription || "",
      examinationNotes: record.examinationNotes || "",
      examinations: (record.examinations || []).map((exam) => ({
        ...exam,
        url: sanitizePersistedImageUrl(exam.url),
      })),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  )
}

async function uploadMedicalImageToFirebaseStorage(
  patientId: string,
  file: File,
  folder: string
): Promise<string> {
  const fileExt = file.name.split(".").pop() || "jpg"
  const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`
  const storageRef = ref(storage, `medical-records/${patientId}/${folder}/${fileName}`)

  const snapshot = await uploadBytes(storageRef, file)
  const downloadUrl = await getDownloadURL(snapshot.ref)
  return downloadUrl
}

/**
 * Upload an image to the clinic image server.
 * If that server is unreachable, try Firebase Storage, then Firestore.
 */
export async function uploadMedicalImageToStorage(
  patientId: string,
  file: File,
  folder: string
): Promise<string> {
  return uploadImageWithCloudFallback(
    patientId,
    file,
    folder,
    uploadMedicalImageToFirebaseStorage
  )
}

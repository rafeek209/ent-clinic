import { doc, setDoc, onSnapshot } from "firebase/firestore"
import { db } from "@/lib/firebase"
import {
  sanitizePersistedImageUrl,
  uploadImageWithCloudFallback,
} from "@/lib/cloud-images"

export type ExaminationPhoto = {
  id: string
  url: string | null
  description: string
}

export type RecordPhoto = {
  id: string
  url: string | null
}

export type MedicalRecord = {
  patientId: string
  labNotes: string
  xrayImageUrl: string | null
  xrayImages: RecordPhoto[]
  history: string
  historyImageUrl: string | null
  historyImages: RecordPhoto[]
  oldPrescriptionUrl: string | null
  oldPrescriptionImages: RecordPhoto[]
  newPrescription: string
  examinationNotes: string
  examinations: ExaminationPhoto[]
}

export type ImageGalleryField = "xrayImages" | "historyImages" | "oldPrescriptionImages"

const COLLECTION_NAME = "medicalRecords"

function parsePhotoList(rawList: unknown, legacyUrl: unknown): RecordPhoto[] {
  const photos: RecordPhoto[] = []

  if (Array.isArray(rawList)) {
    rawList.forEach((item, index) => {
      if (typeof item === "string") {
        const url = sanitizePersistedImageUrl(item)
        if (url) photos.push({ id: `legacy-${index}`, url })
        return
      }
      if (item && typeof item === "object") {
        const photo = item as { id?: string; url?: string | null }
        const url = sanitizePersistedImageUrl(photo.url)
        if (url) photos.push({ id: photo.id || `photo-${index}`, url })
      }
    })
  }

  const legacy = sanitizePersistedImageUrl(typeof legacyUrl === "string" ? legacyUrl : null)
  if (legacy && !photos.some((photo) => photo.url === legacy)) {
    photos.unshift({ id: "legacy-single", url: legacy })
  }

  return photos
}

function firstPhotoUrl(photos: RecordPhoto[]): string | null {
  return photos.find((photo) => photo.url)?.url || null
}

function parseMedicalRecord(patientId: string, data: Record<string, unknown>): MedicalRecord {
  const xrayImages = parsePhotoList(data.xrayImages, data.xrayImageUrl)
  const historyImages = parsePhotoList(data.historyImages, data.historyImageUrl)
  const oldPrescriptionImages = parsePhotoList(data.oldPrescriptionImages, data.oldPrescriptionUrl)

  return {
    patientId,
    labNotes: (data.labNotes as string) ?? "",
    xrayImageUrl: firstPhotoUrl(xrayImages),
    xrayImages,
    history: (data.history as string) ?? "",
    historyImageUrl: firstPhotoUrl(historyImages),
    historyImages,
    oldPrescriptionUrl: firstPhotoUrl(oldPrescriptionImages),
    oldPrescriptionImages,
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
    xrayImages: [],
    history: "",
    historyImageUrl: null,
    historyImages: [],
    oldPrescriptionUrl: null,
    oldPrescriptionImages: [],
    newPrescription: "",
    examinationNotes: "",
    examinations: [],
  }
}

function serializePhotos(photos: RecordPhoto[]): RecordPhoto[] {
  return photos
    .map((photo) => ({
      id: photo.id,
      url: sanitizePersistedImageUrl(photo.url),
    }))
    .filter((photo) => photo.url)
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
 * Save medical record text notes & data directly to Firestore.
 */
export async function saveMedicalRecordToFirestore(record: MedicalRecord): Promise<void> {
  const xrayImages = serializePhotos(record.xrayImages || [])
  const historyImages = serializePhotos(record.historyImages || [])
  const oldPrescriptionImages = serializePhotos(record.oldPrescriptionImages || [])
  const docRef = doc(db, COLLECTION_NAME, record.patientId)
  await setDoc(
    docRef,
    {
      patientId: record.patientId,
      labNotes: record.labNotes || "",
      xrayImages,
      xrayImageUrl: firstPhotoUrl(xrayImages),
      history: record.history || "",
      historyImages,
      historyImageUrl: firstPhotoUrl(historyImages),
      oldPrescriptionImages,
      oldPrescriptionUrl: firstPhotoUrl(oldPrescriptionImages),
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

/**
 * Upload an image to the clinic image server.
 * If that server is unreachable, save the photo in Firestore.
 */
export async function uploadMedicalImageToStorage(
  patientId: string,
  file: File,
  folder: string
): Promise<string> {
  return uploadImageWithCloudFallback(patientId, file, folder)
}

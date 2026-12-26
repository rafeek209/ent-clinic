import { Bytes, collection, doc, onSnapshot, runTransaction, writeBatch } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { patientVisits } from "@/lib/visits"

export const MAX_PRESCRIPTION_PHOTOS = 8

function visitPrescriptionPhotos(patientId: string, visitId: string) {
  return collection(doc(patientVisits(patientId), visitId), "prescriptionPhotos")
}

export function saveVisitPrescriptionPhotos(
  patientId: string,
  visitId: string,
  ownerId: string,
  photos: { id: string; bytes: Uint8Array }[],
) {
  const batch = writeBatch(db)
  for (const photo of photos) {
    batch.set(doc(visitPrescriptionPhotos(patientId, visitId), photo.id), {
      uploadedBy: ownerId,
      bytes: Bytes.fromUint8Array(photo.bytes),
    })
  }
  return photos.length ? batch.commit() : Promise.resolve()
}

export function deleteVisitPrescriptionPhoto(patientId: string, visitId: string, photoId: string) {
  const photo = doc(visitPrescriptionPhotos(patientId, visitId), photoId)
  return runTransaction(db, async (transaction) => {
    transaction.delete(photo)
  })
}

export function subscribeVisitPrescriptionPhotos(
  patientId: string,
  visitId: string,
  onChange: (photos: { id: string; blob: Blob }[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(visitPrescriptionPhotos(patientId, visitId), (snapshot) => {
    onChange(snapshot.docs.map((photo) => ({
      id: photo.id,
      blob: new Blob([new Uint8Array(photo.data().bytes.toUint8Array())], { type: "image/jpeg" }),
    })))
  }, onError)
}

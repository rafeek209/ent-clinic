import { Bytes, collection, doc, onSnapshot, writeBatch } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { patientVisits } from "@/lib/visits"

export const MAX_PRESCRIPTION_PHOTOS = 8

export function saveVisitPrescriptionPhotos(
  patientId: string,
  visitId: string,
  ownerId: string,
  photos: { id: string; bytes: Uint8Array }[],
) {
  const batch = writeBatch(db)
  for (const photo of photos) {
    batch.set(doc(patientVisits(patientId), visitId, "prescriptionPhotos", photo.id), {
      uploadedBy: ownerId,
      bytes: Bytes.fromUint8Array(photo.bytes),
    })
  }
  return photos.length ? batch.commit() : Promise.resolve()
}

export function subscribeVisitPrescriptionPhotos(
  patientId: string,
  visitId: string,
  onChange: (photos: { id: string; blob: Blob }[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(collection(doc(patientVisits(patientId), visitId), "prescriptionPhotos"), (snapshot) => {
    onChange(snapshot.docs.map((photo) => ({
      id: photo.id,
      blob: new Blob([new Uint8Array(photo.data().bytes.toUint8Array())], { type: "image/jpeg" }),
    })))
  }, onError)
}

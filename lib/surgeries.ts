import { logPriceChange } from "@/lib/price-history"
import {
  collection,
  addDoc,
  doc,
  deleteDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  Timestamp,
  type QueryDocumentSnapshot,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import { clinicPaymentDate, readPrice, utcBoundsForClinicRange } from "@/lib/money"

export type Surgery = {
  id: string
  patientId: string
  patientName: string
  description: string
  dateStr: string // "YYYY-MM-DD"
  createdAt: string
  price: number | null
  paidAt: Date | null
}

const SURGERIES_COLLECTION = "surgeries"

function readSurgery(row: QueryDocumentSnapshot): Surgery {
  const data = row.data()
  return {
    id: row.id,
    patientId: data.patientId || "",
    patientName: data.patientName || "Unknown Patient",
    description: data.description || "",
    dateStr: data.dateStr || "",
    createdAt: data.createdAt || "",
    price: readPrice(data.price),
    paidAt: data.paidAt instanceof Timestamp ? data.paidAt.toDate() : null,
  }
}

/**
 * Schedule a new surgery or add a surgery entry to the top-level 'surgeries' collection.
 */
export async function scheduleSurgery(
  patientId: string,
  patientName: string,
  description: string,
  dateStr: string,
  price: number,
): Promise<string> {
  if (readPrice(price) === null) throw new Error("Enter a valid surgery price.")
  const [y, m, d] = dateStr.split("-").map(Number)
  const surgeryDate = y && m && d ? new Date(y, m - 1, d) : new Date()

  const colRef = collection(db, SURGERIES_COLLECTION)
  const docRef = await addDoc(colRef, {
    patientId,
    patientName,
    description: description.trim(),
    dateStr,
    price,
    date: Timestamp.fromDate(surgeryDate),
    createdAt: new Date().toISOString(),
  })

  return docRef.id
}

/**
 * Update an existing surgery document in the top-level 'surgeries' collection.
 */
export async function updateSurgery(
  id: string,
  description: string,
  dateStr: string,
  price: number,
): Promise<void> {
  if (readPrice(price) === null) throw new Error("Enter a valid surgery price.")
  const [y, m, d] = dateStr.split("-").map(Number)
  const surgeryDate = y && m && d ? new Date(y, m - 1, d) : new Date()

  const docRef = doc(db, SURGERIES_COLLECTION, id)
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(docRef)).data()
    if (!current) throw new Error("This surgery was removed.")
    if (current.paidAt && current.price !== price) throw new Error("Payment has already been recorded at the previous price.")
    logPriceChange(transaction, docRef, readPrice(current.price), price)
    transaction.update(docRef, {
      description: description.trim(),
      dateStr,
      price,
      date: Timestamp.fromDate(surgeryDate),
    })
  })
}

export async function markSurgeryPaid(surgery: Surgery): Promise<void> {
  if (surgery.price === null) throw new Error("Set a surgery price before recording payment.")
  const ref = doc(db, SURGERIES_COLLECTION, surgery.id)
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(ref)).data()
    if (!current || current.price !== surgery.price) throw new Error("The surgery price changed.")
    if (current.paidAt) return
    transaction.update(ref, { paidAt: serverTimestamp() })
  })
}

/**
 * Delete a surgery document from the top-level 'surgeries' collection.
 */
export async function deleteSurgery(id: string): Promise<void> {
  const docRef = doc(db, SURGERIES_COLLECTION, id)
  await deleteDoc(docRef)
}

/**
 * Subscribe to real-time updates for surgeries for a specific patient.
 */
export function subscribeSurgeriesForPatient(
  patientId: string,
  callback: (surgeries: Surgery[]) => void,
  onError?: (error: Error) => void
) {
  const colRef = collection(db, SURGERIES_COLLECTION)
  const q = query(colRef, where("patientId", "==", patientId))

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      const list = snapshot.docs.map(readSurgery)

      // Sort by dateStr ascending
      list.sort((a, b) => a.dateStr.localeCompare(b.dateStr))
      callback(list)
    },
    (err) => {
      console.error("Error subscribing to patient surgeries:", err)
      if (onError) onError(err)
    }
  )
}

/**
 * Subscribe to real-time updates for surgeries within a given visible month (1-indexed month, 1-12).
 */
export function subscribeSurgeriesForMonth(
  year: number,
  month: number,
  callback: (surgeries: Surgery[]) => void,
  onError?: (error: Error) => void
) {
  const paddedMonth = String(month).padStart(2, "0")
  const startStr = `${year}-${paddedMonth}-01`
  const endStr = `${year}-${paddedMonth}-31`

  return subscribeSurgeriesInRange(startStr, endStr, callback, onError)
}

export function subscribeSurgeriesInRange(
  startStr: string,
  endStr: string,
  callback: (surgeries: Surgery[]) => void,
  onError?: (error: Error) => void
) {
  const colRef = collection(db, SURGERIES_COLLECTION)
  const q = query(
    colRef,
    where("dateStr", ">=", startStr),
    where("dateStr", "<=", endStr)
  )

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      callback(snapshot.docs.map(readSurgery))
    },
    (err) => {
      console.error("Error subscribing to surgeries collection:", err)
      if (onError) onError(err)
    }
  )
}

export function watchSurgeryPayments(from: string, through: string, onChange: (surgeries: Surgery[]) => void, onError: () => void) {
  const { start, end } = utcBoundsForClinicRange(from, through)
  const source = query(collection(db, SURGERIES_COLLECTION),
    where("paidAt", ">=", Timestamp.fromDate(start)), where("paidAt", "<", Timestamp.fromDate(end)))
  return onSnapshot(source, { includeMetadataChanges: true }, (result) => {
    if (result.metadata.fromCache || result.metadata.hasPendingWrites) return
    onChange(result.docs.map(readSurgery).filter((record) => {
      if (!record.paidAt) return false
      const day = clinicPaymentDate(record.paidAt)
      return from <= day && day <= through
    }))
  }, onError)
}

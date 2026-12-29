import { logPriceChange } from "@/lib/price-history"
import {
  collection,
  collectionGroup,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  runTransaction,
  where,
  type QueryDocumentSnapshot,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import { readPrice } from "@/lib/money"
import { visitKey, type PatientVisit } from "@/lib/visits"

type VisitRates = { regular: number; reexam: number }
export type RateVersion = VisitRates & { effectiveAt: number }

const rates = collection(db, "visitRates")

function readRate(row: QueryDocumentSnapshot): RateVersion {
  const data = row.data()
  return { regular: data.regular, reexam: data.reexam, effectiveAt: data.effectiveAt.toMillis() }
}

export function watchVisitRates(onChange: (history: RateVersion[]) => void, onError: () => void) {
  return onSnapshot(rates, { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
    onChange(snapshot.docs.map(readRate).sort((a, b) => a.effectiveAt - b.effectiveAt))
  }, onError)
}

export async function saveVisitRates(values: VisitRates) {
  if (readPrice(values.regular) === null || readPrice(values.reexam) === null) throw new Error("Enter valid rates.")
  await setDoc(doc(rates), { ...values, effectiveAt: serverTimestamp() })
}

type VisitReference = Pick<PatientVisit, "id" | "patientId" | "dateStr">

function adjustmentRef(visit: VisitReference) {
  return doc(db, "medicalRecords", visit.patientId, "visitCharges", visit.id)
}

export function watchVisitAdjustment(visit: VisitReference, onChange: (price: number | null) => void, onError: () => void) {
  return onSnapshot(adjustmentRef(visit), { includeMetadataChanges: true }, (snapshot) => {
    if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) onChange(readPrice(snapshot.data()?.price))
  }, onError)
}

export function saveVisitAdjustment(visit: VisitReference, price: number, original: number | null) {
  if (readPrice(price) === null) throw new Error("Enter a valid price.")
  const ref = adjustmentRef(visit)
  return runTransaction(db, async (transaction) => {
    const old = (await transaction.get(ref)).data()
    if (old && old.price !== original) throw new Error("This price has changed.")
    logPriceChange(transaction, ref, original, price)
    transaction.set(ref, { price, dateStr: visit.dateStr, updatedAt: serverTimestamp() })
  })
}

export function watchVisitAdjustments(start: string, end: string, onChange: (adjustments: Map<string, number>) => void, onError: () => void) {
  const source = query(collectionGroup(db, "visitCharges"), where("dateStr", ">=", start), where("dateStr", "<=", end))
  return onSnapshot(source, { includeMetadataChanges: true }, (result) => {
    if (result.metadata.fromCache || result.metadata.hasPendingWrites) return
    onChange(new Map(result.docs.map((row) => [
      visitKey({ patientId: row.ref.parent.parent!.id, id: row.id }), row.data().price as number,
    ])))
  }, onError)
}

export function billingKind(visit: PatientVisit) {
  return visit.recordedKind ?? visit.requestedKind ?? visit.kind ?? "regular"
}

export function visitCharge(visit: PatientVisit, history: RateVersion[], override?: number | null): number | null {
  if (override != null) return override
  const recorded = Date.parse(visit.createdAt)
  const rate = history.findLast(({ effectiveAt }) => effectiveAt <= recorded)
  if (!rate) return null
  return billingKind(visit) === "free-reexam" ? rate.reexam : rate.regular
}

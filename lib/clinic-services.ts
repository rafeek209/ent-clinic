import { logPriceChange } from "@/lib/price-history"
import {
  Timestamp,
  collection,
  doc,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type QueryDocumentSnapshot,
} from "firebase/firestore"
import { auth, db } from "@/lib/firebase"
import { clinicPaymentDate, readPrice, utcBoundsForClinicRange } from "@/lib/money"

export type ActiveService = {
  id: string
  patientName: string
  name: string
  price: number
}

export type ClinicService = ActiveService & {
  patientId: string
  visitId: string | null
  status: "awaiting-payment" | "paid" | "completed" | "cancelled"
  createdAt: Date
  paidAt: Date | null
}

const queue = collection(db, "activeServices")
const records = collection(db, "clinicServices")

function readService(row: QueryDocumentSnapshot): ClinicService {
  const data = row.data()
  return {
    id: row.id,
    patientId: data.patientId,
    patientName: data.patientName,
    visitId: data.visitId,
    name: data.name,
    price: data.price,
    status: data.status,
    createdAt: data.createdAt.toDate(),
    paidAt: data.paidAt instanceof Timestamp ? data.paidAt.toDate() : null,
  }
}

export function watchActiveServices(onChange: (services: ActiveService[], fresh: boolean) => void, onError: () => void) {
  return onSnapshot(queue, { includeMetadataChanges: true }, (snapshot) => {
    const services = snapshot.docs.map((row) => ({
      id: row.id,
      patientName: row.data().patientName as string,
      name: row.data().name as string,
      price: row.data().price as number,
    }))
    onChange(services, !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites)
  }, onError)
}

export function watchPatientServices(patientId: string, onChange: (services: ClinicService[]) => void, onError: () => void) {
  return onSnapshot(query(records, where("patientId", "==", patientId)), { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
    onChange(snapshot.docs.map(readService).sort((a, b) => +b.createdAt - +a.createdAt))
  }, onError)
}

export function watchServicesInRange(from: string, through: string, field: "createdAt" | "paidAt",
  onChange: (services: ClinicService[]) => void, onError: () => void) {
  const { start, end } = utcBoundsForClinicRange(from, through)
  const source = query(records, where(field, ">=", Timestamp.fromDate(start)), where(field, "<", Timestamp.fromDate(end)))
  return onSnapshot(source, { includeMetadataChanges: true }, (result) => {
    if (result.metadata.fromCache || result.metadata.hasPendingWrites) return
    onChange(result.docs.map(readService).filter((record) => {
      const date = record[field]
      if (!date) return false
      const day = clinicPaymentDate(date)
      return from <= day && day <= through
    }))
  }, onError)
}

type ServiceInput = Pick<ClinicService, "patientId" | "patientName" | "visitId" | "name" | "price">

export async function saveClinicService(input: ServiceInput, id?: string) {
  const name = input.name.trim()
  if (!name || name.length > 160 || !input.price || readPrice(input.price) === null) throw new Error("Enter a service name and a valid price.")
  const record = id ? doc(records, id) : doc(records)
  const active = doc(queue, record.id)
  await runTransaction(db, async (transaction) => {
    let patientName = input.patientName
    if (id) {
      const previous = await transaction.get(record)
      if (previous.data()?.status !== "awaiting-payment") throw new Error("This service is no longer awaiting payment.")
      patientName = previous.data()!.patientName
      logPriceChange(transaction, record, previous.data()!.price, input.price)
      transaction.update(record, { name, price: input.price })
    } else {
      transaction.set(record, { ...input, name, status: "awaiting-payment", createdAt: serverTimestamp() })
    }
    transaction.set(active, { name, price: input.price, patientName })
  })
}

export async function closeClinicService(id: string, status: "completed" | "cancelled") {
  const record = doc(records, id)
  await runTransaction(db, async (transaction) => {
    const previous = await transaction.get(record)
    if (previous.data()?.status !== (status === "completed" ? "paid" : "awaiting-payment")) throw new Error("The service status has changed.")
    if (status === "cancelled") {
      transaction.update(record, { status, cancelledAt: serverTimestamp() })
      transaction.delete(doc(queue, id))
    } else {
      transaction.update(record, { status, completedAt: serverTimestamp() })
    }
  })
}

export async function cancelPendingPatientServices(patientId: string) {
  const { docs } = await getDocsFromServer(query(records, where("patientId", "==", patientId)))
  for (const row of docs) {
    if (row.data().status !== "awaiting-payment") continue
    await runTransaction(db, async (transaction) => {
      const current = await transaction.get(row.ref)
      if (current.data()?.status !== "awaiting-payment") return
      transaction.update(row.ref, { status: "cancelled", cancelledAt: serverTimestamp() })
      transaction.delete(doc(queue, row.id))
    })
  }
}

export class ServiceChanged extends Error {}

export async function recordServicePayment(service: ActiveService) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error("Sign in to record a payment.")
  const active = doc(queue, service.id)
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(active)).data()
    if (!current || current.price !== service.price || current.name !== service.name || current.patientName !== service.patientName) {
      throw new ServiceChanged()
    }
    transaction.update(doc(records, service.id), { status: "paid", paidAt: serverTimestamp(), paidBy: uid })
    transaction.delete(active)
  })
}

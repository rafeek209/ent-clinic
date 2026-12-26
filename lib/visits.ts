import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import {
  applyReExamEvent,
  compareReExamEvents,
  openReExamWindow,
  type ReExamEvent,
  type ReExamWindow,
  type VisitKind,
} from "@/lib/re-examinations"

export type PatientVisit = {
  id: string
  patientId: string
  patientName: string
  dateStr: string
  createdAt: string
  kind?: VisitKind
}

export function patientVisits(patientId: string) {
  return collection(db, "patients", patientId, "visits")
}

function parseVisit(snapshot: QueryDocumentSnapshot): PatientVisit {
  const data = snapshot.data()
  return {
    id: snapshot.id,
    patientId: snapshot.ref.parent.parent!.id,
    patientName: data.patientName || "Unknown patient",
    dateStr: data.dateStr || "",
    createdAt: data.createdAt || "",
    kind: data.kind === "regular" || data.kind === "free-reexam" ? data.kind : undefined,
  }
}

export function storedLastVisit(data: DocumentData): string | undefined {
  if (typeof data.lastVisitDate === "string") return data.lastVisitDate
  const legacy = data["last visit"] ?? data.lastVisit
  if (typeof legacy === "string") return legacy.slice(0, 10)
  if (legacy instanceof Timestamp) {
    const date = legacy.toDate()
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-")
  }
}

export function storedReExamWindow(data: DocumentData): ReExamWindow | null {
  if (data.reExamWindow !== undefined) return data.reExamWindow
  const lastVisit = storedLastVisit(data)
  return data.freeReExam && lastVisit ? openReExamWindow(lastVisit) : null
}

type RecordEncounter = {
  patientId: string
  id: string
  dateStr: string
  createdAt: string
  newPatient?: DocumentData
}

export async function recordPatientVisit(encounter: RecordEncounter): Promise<string> {
  return commitPolicyEvent(encounter, "visit")
}

export async function grantPatientReExam(patientId: string, dateStr: string): Promise<void> {
  await commitPolicyEvent({
    patientId,
    id: crypto.randomUUID(),
    dateStr,
    createdAt: new Date().toISOString(),
  }, "grant")
}

async function commitPolicyEvent(encounter: RecordEncounter, type: ReExamEvent["type"]): Promise<string> {
  const { patientId, id, dateStr, createdAt, newPatient } = encounter
  const patientRef = doc(db, "patients", patientId)
  const visits = patientVisits(patientId)
  const grants = collection(patientRef, "reExamGrants")
  const eventRef = doc(type === "visit" ? visits : grants, id)
  const event = { id, dateStr, createdAt, type }
  const [year, month, day] = dateStr.split("-").map(Number)

  // The latest event normally needs one transaction. Rebuild classifications only
  // when a delayed offline check-in belongs earlier in the recorded history.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await getDocFromServer(patientRef)
    const prior = before.data() ?? {}
    const late = prior.lastReExamEvent && compareReExamEvents(event, prior.lastReExamEvent) < 0
    const revision = prior.reExamRevision ?? 0
    const sameDay = type === "visit"
      ? (await getDocsFromServer(query(visits, where("dateStr", "==", dateStr)))).docs
      : []
    const earlierVisits = late && !sameDay.length ? (await getDocsFromServer(visits)).docs : []
    const earlierGrants = late && !sameDay.length ? (await getDocsFromServer(grants)).docs : []

    const committed = await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(eventRef)
      if (existing.exists()) return id

      const current = await transaction.get(patientRef)
      const data = current.data() ?? {}
      if ((data.reExamRevision ?? 0) !== revision) return false
      if (!current.exists() && !newPatient) throw new Error("This patient is no longer in the clinic directory.")
      if (current.exists() && newPatient) throw new Error("A patient with this ID already exists.")
      // Check the revision after the date query so simultaneous check-ins retry against the winning visit.
      if (sameDay.length) {
        const visit = await transaction.get(sameDay[0].ref)
        return visit.exists() && visit.data().dateStr === dateStr ? visit.id : false
      }

      const baseline = revision ? data.legacyReExamWindow ?? null : storedReExamWindow(data)
      let window = storedReExamWindow(data)
      let kind: VisitKind = "regular"
      let lastEvent: ReExamEvent = event
      const changes: { id: string; kind: VisitKind }[] = []

      if (late) {
        const pastVisits = earlierVisits.map(parseVisit).filter((visit) => visit.kind)
        const past = pastVisits.map((visit) => ({
          id: visit.id, dateStr: visit.dateStr, createdAt: visit.createdAt, type: "visit" as const,
        }))
        const history = [
          ...past,
          ...earlierGrants.map((grant) => ({
            id: grant.id, dateStr: grant.data().dateStr, createdAt: grant.data().createdAt, type: "grant" as const,
          })),
          event,
        ].sort(compareReExamEvents)
        const oldKinds = new Map(pastVisits.map((visit) => [visit.id, visit.kind]))
        window = baseline
        for (const item of history) {
          const result = applyReExamEvent(window, item)
          window = result.window
          if (item.id === event.id) kind = result.kind
          else if (item.type === "visit" && result.kind !== oldKinds.get(item.id)) {
            changes.push({ id: item.id, kind: result.kind })
          }
          lastEvent = item
        }
      } else {
        const result = applyReExamEvent(window, event)
        window = result.window
        kind = result.kind
      }

      if (type === "visit") {
        transaction.set(eventRef, {
          patientId,
          patientName: data.fullName ?? newPatient?.fullName ?? "",
          dateStr,
          date: Timestamp.fromDate(new Date(year, month - 1, day)),
          createdAt,
          kind,
        })
      } else {
        transaction.set(eventRef, { dateStr, createdAt })
      }
      for (const change of changes) transaction.update(doc(visits, change.id), { kind: change.kind })

      const lastVisit = storedLastVisit(data)
      const visitDate = type === "visit" && (!lastVisit || lastVisit <= dateStr)
        ? { lastVisitDate: dateStr, "last visit": Timestamp.fromDate(new Date(year, month - 1, day)) }
        : {}
      transaction.set(patientRef, {
        ...newPatient,
        ...visitDate,
        reExamWindow: window,
        legacyReExamWindow: baseline,
        lastReExamEvent: lastEvent,
        reExamRevision: revision + 1,
        directoryUpdatedAt: serverTimestamp(),
      }, { merge: true })
      return id
    })
    if (committed) return committed
  }
  throw new Error("Another visit was recorded at the same time. Please retry.")
}

export function subscribePatientVisits(
  patientId: string,
  callback: (visits: PatientVisit[]) => void,
  onError: (error: Error) => void,
  serverOnly = false,
) {
  return onSnapshot(patientVisits(patientId), { includeMetadataChanges: serverOnly }, (snapshot) => {
    if (serverOnly && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) return
    callback(snapshot.docs.map(parseVisit).sort((a, b) =>
      b.dateStr.localeCompare(a.dateStr) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
    ))
  }, onError)
}

export async function fetchVisitsForDate(dateStr: string): Promise<PatientVisit[]> {
  const snapshot = await getDocs(query(collectionGroup(db, "visits"), where("dateStr", "==", dateStr)))
  return snapshot.docs.map(parseVisit)
}

export async function deleteLegacyVisitLog(visit: PatientVisit): Promise<void> {
  if (visit.kind) throw new Error("This visit is part of the patient's medical history.")
  await deleteDoc(doc(patientVisits(visit.patientId), visit.id))
}

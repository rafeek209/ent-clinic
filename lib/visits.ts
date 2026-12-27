import {
  collection,
  collectionGroup,
  doc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  deleteField,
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
  readVisitKind,
  ReExamUnavailable,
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
  requestedKind?: VisitKind
  recordedKind?: VisitKind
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
    kind: readVisitKind(data.kind),
    requestedKind: readVisitKind(data.requestedKind),
    recordedKind: readVisitKind(data.recordedKind),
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
  photoReservation?: { photoOwner: string; queuedPhotoIds: string[] }
  requestedKind?: VisitKind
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
  const { patientId, id, dateStr, createdAt, newPatient, requestedKind } = encounter
  const patientRef = doc(db, "patients", patientId)
  const visits = patientVisits(patientId)
  const grants = collection(patientRef, "reExamGrants")
  const eventRef = doc(type === "visit" ? visits : grants, id)
  const event = { id, dateStr, createdAt, type, ...(requestedKind && { requestedKind }) }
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
          ...(visit.requestedKind && { requestedKind: visit.requestedKind }),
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
        if (requestedKind === "free-reexam" && kind !== "free-reexam") throw new ReExamUnavailable()
        transaction.set(eventRef, {
          patientId,
          patientName: data.fullName ?? newPatient?.fullName ?? "",
          dateStr,
          date: Timestamp.fromDate(new Date(year, month - 1, day)),
          createdAt,
          kind,
          recordedKind: kind,
          ...encounter.photoReservation,
          ...(requestedKind && { requestedKind }),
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
  day?: string,
) {
  const visits = patientVisits(patientId)
  const source = day ? query(visits, where("dateStr", "==", day)) : visits
  return onSnapshot(source, { includeMetadataChanges: serverOnly }, (snapshot) => {
    if (serverOnly && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) return
    callback(snapshot.docs.map(parseVisit).sort((a, b) =>
      b.dateStr.localeCompare(a.dateStr) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
    ))
  }, onError)
}

export async function fetchVisitsForDate(dateStr: string): Promise<PatientVisit[]> {
  const [snapshot, hidden] = await Promise.all([
    getDocs(query(collectionGroup(db, "visits"), where("dateStr", "==", dateStr))),
    getDocFromServer(hiddenLogsForDate(dateStr)),
  ])
  const hiddenIds = new Set<string>(hidden.data()?.visits ?? [])
  return snapshot.docs.map(parseVisit).filter((visit) => !hiddenIds.has(visitKey(visit)))
}

export function watchVisitsInRange(start: string, end: string, onChange: (visits: PatientVisit[]) => void, onError: () => void) {
  const source = query(collectionGroup(db, "visits"), where("dateStr", ">=", start), where("dateStr", "<=", end))
  return onSnapshot(source, { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
    onChange(snapshot.docs.map(parseVisit))
  }, onError)
}

export function visitKey(visit: Pick<PatientVisit, "id" | "patientId">): string {
  return `${visit.patientId}/${visit.id}`
}

function hiddenLogsForDate(dateStr: string) {
  return doc(db, "medicalRecords", "__dailyVisitLogs", "hiddenDates", dateStr)
}

export async function hideVisitLog(visit: PatientVisit): Promise<void> {
  const ref = hiddenLogsForDate(visit.dateStr)
  await runTransaction(db, async (transaction) => {
    const previous = await transaction.get(ref)
    const keys = new Set<string>(previous.data()?.visits ?? [])
    keys.add(visitKey(visit))
    transaction.set(ref, { visits: [...keys] })
  })
}

export async function removePatientVisit(visit: PatientVisit): Promise<void> {
  const patientRef = doc(db, "patients", visit.patientId)
  const visits = patientVisits(visit.patientId)
  const visitRef = doc(visits, visit.id)
  const recordRef = doc(db, "medicalRecords", visit.patientId)
  const archive = doc(recordRef, "removedVisits", visit.id)
  const diagnosis = doc(recordRef, "visitDiagnoses", visit.id)

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await getDocFromServer(patientRef)
    if (!before.exists()) return
    const revision = before.data().reExamRevision ?? 0
    const [history, grants] = await Promise.all([
      getDocsFromServer(visits),
      getDocsFromServer(collection(patientRef, "reExamGrants")),
    ])

    const finished = await runTransaction(db, async (tx) => {
      const [patient, target] = await Promise.all([tx.get(patientRef), tx.get(visitRef)])
      if (!patient.exists() || !target.exists()) return true
      const data = patient.data()
      if ((data.reExamRevision ?? 0) !== revision) return false

      const remaining = history.docs.filter((item) => item.id !== visit.id).map(parseVisit)
      const oldKinds = new Map(remaining.map((item) => [item.id, item.kind]))
      const events: ReExamEvent[] = [
        ...remaining.filter((item) => item.kind).map((item) => ({
          id: item.id, dateStr: item.dateStr, createdAt: item.createdAt, type: "visit" as const,
          ...(item.requestedKind && { requestedKind: item.requestedKind }),
        })),
        ...grants.docs.map((item) => ({
          id: item.id, dateStr: item.data().dateStr, createdAt: item.data().createdAt, type: "grant" as const,
        })),
      ]
      events.sort(compareReExamEvents)
      const previousBaseline = revision ? data.legacyReExamWindow ?? null : storedReExamWindow(data)
      const baseline = !target.data().kind && previousBaseline?.startsOn === target.data().dateStr ? null : previousBaseline
      let window = baseline
      for (const event of events) {
        const outcome = applyReExamEvent(window, event)
        window = outcome.window
        if (event.type === "visit" && outcome.kind !== oldKinds.get(event.id)) {
          tx.update(doc(visits, event.id), { kind: outcome.kind })
        }
      }
      const visitDates = remaining.map((item) => item.dateStr).filter(Boolean)
      if (baseline) visitDates.push(baseline.startsOn)
      const lastDate = visitDates.sort().at(-1)
      const [year, month, day] = lastDate?.split("-").map(Number) ?? []

      tx.set(archive, { ...target.data(), removedAt: serverTimestamp() })
      tx.delete(visitRef)
      tx.delete(diagnosis)
      tx.update(patientRef, {
        lastVisitDate: lastDate ?? deleteField(),
        "last visit": year && month && day
          ? Timestamp.fromDate(new Date(year, month - 1, day))
          : deleteField(),
        lastVisit: deleteField(),
        reExamWindow: window,
        legacyReExamWindow: baseline,
        lastReExamEvent: events.at(-1) ?? null,
        reExamRevision: revision + 1,
        directoryUpdatedAt: serverTimestamp(),
      })
      return true
    })
    if (finished) return
  }
  throw new Error("The visit history was updated at the same time. Please retry.")
}

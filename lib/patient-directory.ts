import { projectedFields, runProjectedQuery } from "@/lib/firestore-projection"
import { readPatientDirectoryEntry, type PatientDirectoryEntry } from "@/lib/patients"

const DIRECTORY_FIELDS = [
  "fullName", "address", "lastVisitDate", "`last visit`", "lastVisit",
  "freeReExam", "reExamWindow", "directoryUpdatedAt",
]
const DIRECTORY_BATCH_SIZE = 100

export type DirectorySnapshot = {
  patients: PatientDirectoryEntry[]
  readTime?: string
  scannedAt?: number
  nurseProjection?: boolean
}

export async function scanPatientDirectory({
  previous,
  full,
  signal,
  onFirstBatch,
  nurse = false,
}: {
  previous: DirectorySnapshot | null
  full: boolean
  signal: AbortSignal
  onFirstBatch: (patients: PatientDirectoryEntry[]) => void
  nurse?: boolean
}): Promise<DirectorySnapshot> {
  const since = full ? undefined : previous?.readTime
  const orderBy = since
    ? [{ field: { fieldPath: "directoryUpdatedAt" }, direction: "ASCENDING" }, { field: { fieldPath: "__name__" }, direction: "ASCENDING" }]
    : [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }]
  const where = since ? {
    fieldFilter: {
      field: { fieldPath: "directoryUpdatedAt" },
      op: "GREATER_THAN",
      value: { timestampValue: since },
    },
  } : undefined
  const patients = new Map((since ? previous?.patients ?? [] : []).map((patient) => [patient.id, patient]))

  let snapshotTime: string | undefined
  let startAt: { values: object[]; before: false } | undefined
  do {
    const rows = await runProjectedQuery({
      select: { fields: (nurse ? DIRECTORY_FIELDS : [...DIRECTORY_FIELDS, "phones", "phone"]).map((fieldPath) => ({ fieldPath })) },
      from: [{ collectionId: "patients" }],
      orderBy,
      where,
      startAt,
      limit: DIRECTORY_BATCH_SIZE,
    }, snapshotTime, signal)

    snapshotTime ??= rows.find((row) => row.readTime)?.readTime
    const documents = rows.flatMap((row) => row.document ? [row.document] : [])
    for (const document of documents) {
      const id = document.name.split("/").at(-1)
      if (id) patients.set(id, readPatientDirectoryEntry(id, projectedFields(document.fields)))
    }

    if (!startAt && full && !previous) onFirstBatch([...patients.values()])
    const last = documents.at(-1)
    if (documents.length < DIRECTORY_BATCH_SIZE || !last) break
    const values: object[] = [{ referenceValue: last.name }]
    if (since) {
      const timestampValue = last.fields?.directoryUpdatedAt?.timestampValue
      if (!timestampValue) throw new Error("A clinic directory entry is missing its update time.")
      values.unshift({ timestampValue })
    }
    startAt = { values, before: false }
  } while (!signal.aborted)

  return {
    patients: [...patients.values()],
    readTime: snapshotTime ?? previous?.readTime,
    scannedAt: full ? Date.now() : previous?.scannedAt,
    nurseProjection: nurse,
  }
}

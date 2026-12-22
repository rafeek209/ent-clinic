import { collection, doc, onSnapshot, setDoc } from "firebase/firestore"
import { db } from "@/lib/firebase"

const COLLECTION_NAME = "investigationSummaries"

export function normalizeInvestigationSummary(value: string | null | undefined): string {
  return (value || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .join(" ")
}

export function investigationSummaryId(label: string): string {
  return normalizeInvestigationSummary(label)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

export function uniqueInvestigationSummaries(labels: Array<string | null | undefined>): string[] {
  const unique = new Map<string, string>()
  for (const raw of labels) {
    const label = normalizeInvestigationSummary(raw)
    if (!label) continue
    unique.set(label.toLowerCase(), label)
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, ["ar", "en"], { sensitivity: "base" }))
}

export function subscribeInvestigationSummaries(
  callback: (summaries: string[]) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    collection(db, COLLECTION_NAME),
    (snapshot) => {
      callback(uniqueInvestigationSummaries(snapshot.docs.map((docSnap) => String(docSnap.data().label || docSnap.id))))
    },
    (err) => {
      console.error("Investigation summary list error:", err)
      if (onError) onError(err)
    }
  )
}

export async function rememberInvestigationSummary(label: string): Promise<string> {
  const normalized = normalizeInvestigationSummary(label)
  if (!normalized) return ""

  const id = investigationSummaryId(normalized)
  if (!id) return normalized

  await setDoc(
    doc(db, COLLECTION_NAME, id),
    {
      label: normalized,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  )

  return normalized
}

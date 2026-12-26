import { auth } from "@/lib/firebase"
import { Timestamp } from "firebase/firestore"

type FirestoreValue = {
  stringValue?: string
  timestampValue?: string
  booleanValue?: boolean
  arrayValue?: { values?: FirestoreValue[] }
  mapValue?: { fields?: Record<string, FirestoreValue> }
}

export type ProjectedDocument = {
  name: string
  fields?: Record<string, FirestoreValue>
}

export type ProjectedQueryRow = {
  document?: ProjectedDocument
  readTime?: string
}

export function projectedFields(fields: ProjectedDocument["fields"]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields ?? {}).map(([key, value]) => [key, readValue(value)]))
}

function readValue(value: FirestoreValue): unknown {
  if (value.timestampValue !== undefined) return Timestamp.fromDate(new Date(value.timestampValue))
  if (value.arrayValue) return (value.arrayValue.values ?? []).map(readValue)
  if (value.mapValue) return projectedFields(value.mapValue.fields)
  return value.stringValue ?? value.booleanValue ?? null
}

async function fetchFirestore(path: string, init: RequestInit): Promise<Response> {
  const account = auth.currentUser
  if (!account) throw new Error("Sign in to load clinic data.")
  const token = await account.getIdToken()
  if (auth.currentUser !== account) throw new Error("The clinic account changed.")
  const origin = "https://firestore.googleapis.com"
  const project = encodeURIComponent(auth.app.options.projectId ?? "")
  return fetch(`${origin}/v1/projects/${project}/databases/(default)/documents${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    cache: "no-store",
  })
}

export async function runProjectedQuery(query: object, readTime: string | undefined, signal: AbortSignal) {
  const response = await fetchFirestore(":runQuery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: query, readTime }),
    signal,
  })
  if (!response.ok) throw new Error(`Could not load the clinic directory (${response.status}).`)
  return await response.json() as ProjectedQueryRow[]
}

export async function getProjectedDocument(path: string[], fields: string[], signal?: AbortSignal) {
  const mask = new URLSearchParams(fields.map((field) => ["mask.fieldPaths", field]))
  const response = await fetchFirestore(`/${path.map(encodeURIComponent).join("/")}?${mask}`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Could not load this clinic record (${response.status}).`)
  return await response.json() as ProjectedDocument
}

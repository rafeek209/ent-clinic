export type SearchField = "all" | "name" | "phone" | "examination"
export type PatientStatusFilter = "all" | "free-reexam" | "regular"
export type ExaminationFilter = "all" | "has-notes" | "has-photos" | "none"

export type SearchablePatient = {
  id: string
  fullName: string
  phones: string[]
  freeReExam?: boolean
}

export type SearchableRecord = {
  examinationNotes?: string
  examinations?: { description?: string }[]
  history?: string
  labNotes?: string
}

const ARABIC_CHAR_MAP: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ة: "ه",
  ى: "ي",
  ؤ: "و",
  ئ: "ي",
}

export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱةىؤئ]/g, (char) => ARABIC_CHAR_MAP[char] || char)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i += 1) {
    let last = i
    prev[0] = i + 1
    for (let j = 0; j < b.length; j += 1) {
      const current = prev[j + 1]
      const cost = a[i] === b[j] ? 0 : 1
      prev[j + 1] = Math.min(prev[j + 1] + 1, prev[j] + 1, last + cost)
      last = current
    }
  }
  return prev[b.length]
}

function allowedEdits(token: string): number {
  if (token.length <= 3) return 0
  if (token.length <= 6) return 1
  return 2
}

function isSubsequence(query: string, text: string): boolean {
  if (!query) return true
  let index = 0
  for (const char of text) {
    if (char === query[index]) index += 1
    if (index === query.length) return true
  }
  return false
}

export function similarityScore(query: string, haystack: string): number {
  const q = normalizeSearch(query)
  const h = normalizeSearch(haystack)
  if (!q) return 1
  if (!h) return 0
  if (h === q) return 100
  if (h.startsWith(q)) return 94
  if (h.includes(q)) return 88

  const queryTokens = q.split(" ").filter(Boolean)
  const textTokens = h.split(" ").filter(Boolean)
  let matchedTokens = 0

  for (const queryToken of queryTokens) {
    const tokenMatch = textTokens.some((textToken) => {
      if (textToken.includes(queryToken) || queryToken.includes(textToken)) return true
      return levenshtein(queryToken, textToken) <= allowedEdits(queryToken)
    })
    if (tokenMatch) matchedTokens += 1
  }

  if (matchedTokens === queryTokens.length && queryTokens.length > 0) {
    return 70 + matchedTokens
  }
  if (matchedTokens > 0) return 36 + matchedTokens * 8

  const compactQuery = q.replace(/\s+/g, "")
  const compactText = h.replace(/\s+/g, "")
  if (compactQuery.length >= 3 && isSubsequence(compactQuery, compactText)) return 28

  return 0
}

export function bestSimilarityScore(query: string, fields: string[]): number {
  return fields.reduce((best, field) => Math.max(best, similarityScore(query, field)), 0)
}

export function examinationSearchText(record?: SearchableRecord | null): string {
  if (!record) return ""
  const descriptions = (record.examinations || [])
    .map((exam) => exam.description || "")
    .join(" ")
  return [record.examinationNotes || "", descriptions, record.history || "", record.labNotes || ""]
    .join(" ")
    .trim()
}

export function patientMatchesStatus(
  patient: SearchablePatient,
  status: PatientStatusFilter
): boolean {
  if (status === "all") return true
  if (status === "free-reexam") return Boolean(patient.freeReExam)
  return !patient.freeReExam
}

export function recordMatchesExamination(
  record: SearchableRecord | undefined,
  examination: ExaminationFilter
): boolean {
  if (examination === "all") return true
  const notes = Boolean(record?.examinationNotes?.trim())
  const photos = Boolean(record?.examinations && record.examinations.length > 0)
  if (examination === "has-notes") return notes
  if (examination === "has-photos") return photos
  return !notes && !photos
}

export function searchPatients<T extends SearchablePatient>(
  patients: T[],
  options: {
    query: string
    searchField: SearchField
    status: PatientStatusFilter
    examination?: ExaminationFilter
    records?: Record<string, SearchableRecord>
  }
): T[] {
  const query = options.query.trim()
  const examination = options.examination || "all"

  const ranked = patients
    .filter((patient) => patientMatchesStatus(patient, options.status))
    .filter((patient) =>
      recordMatchesExamination(options.records?.[patient.id], examination)
    )
    .map((patient) => {
      const record = options.records?.[patient.id]
      const fields: string[] = []
      if (options.searchField === "all" || options.searchField === "name") {
        fields.push(patient.fullName)
      }
      if (options.searchField === "all" || options.searchField === "phone") {
        fields.push(...patient.phones)
      }
      if (options.searchField === "all" || options.searchField === "examination") {
        fields.push(examinationSearchText(record))
      }
      const score = query ? bestSimilarityScore(query, fields) : 1
      return { patient, score }
    })
    .filter((entry) => entry.score > 0)

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.patient.fullName.localeCompare(b.patient.fullName, ["ar", "en"], {
      sensitivity: "base",
    })
  })

  return ranked.map((entry) => entry.patient)
}

export function searchByName<T extends { fullName?: string; patientName?: string }>(
  items: T[],
  query: string
): T[] {
  return searchItems(items, query, (item) => [item.fullName || item.patientName || ""])
}

export function searchItems<T>(
  items: T[],
  query: string,
  getFields: (item: T) => string[]
): T[] {
  const trimmed = query.trim()
  const ranked = items
    .map((item) => ({
      item,
      score: trimmed ? bestSimilarityScore(trimmed, getFields(item)) : 1,
    }))
    .filter((entry) => entry.score > 0)

  ranked.sort((a, b) => b.score - a.score)
  return ranked.map((entry) => entry.item)
}

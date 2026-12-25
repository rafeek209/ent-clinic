import { levenshtein, normalizeSearch } from "@/lib/search"

type TextRange = { start: number; end: number }
type DiagnosisWord = TextRange & { value: string }

export type IndexedDiagnosis<T> = {
  item: T
  text: string
  words: DiagnosisWord[]
}

export type DiagnosisMatch<T> = {
  entry: IndexedDiagnosis<T>
  score: number
  highlights: TextRange[]
}

function diagnosisWords(text: string): DiagnosisWord[] {
  return Array.from(text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu), (match) => ({
    value: normalizeSearch(match[0].normalize("NFKD").replace(/\p{M}/gu, "")),
    start: match.index,
    end: match.index + match[0].length,
  }))
}

export function indexDiagnosis<T>(item: T, text: string): IndexedDiagnosis<T> {
  return { item, text, words: diagnosisWords(text) }
}

function adjacentSwap(term: string, word: string): boolean {
  if (term.length !== word.length) return false
  let index = 0
  while (index < term.length && term[index] === word[index]) index += 1
  return index + 1 < term.length &&
    term[index] === word[index + 1] &&
    term[index + 1] === word[index] &&
    term.slice(index + 2) === word.slice(index + 2)
}

function wordScore(term: string, word: string): number {
  if (word === term) return 100
  if (word.startsWith(term)) return 80
  if (term.length >= 2 && word.includes(term)) return 65
  if (term.length < 3 || !/\p{L}/u.test(term)) return 0
  if (adjacentSwap(term, word)) return 50
  if (term.length === 3) return 0
  const tolerance = term.length < 7 ? 1 : 2
  if (Math.abs(word.length - term.length) > tolerance) return 0
  const distance = levenshtein(term, word)
  return distance <= tolerance ? 55 - distance * 5 : 0
}

export function searchDiagnoses<T>(entries: IndexedDiagnosis<T>[], query: string): DiagnosisMatch<T>[] {
  const phrase = diagnosisWords(query).map((word) => word.value).filter(Boolean)
  if (!phrase.length) return []

  // Clinical notes share many of the same words. Compare each spelling once per query.
  const terms = [...new Set(phrase)].map((value) => ({ value, scores: new Map<string, number>() }))

  return entries.flatMap((entry) => {
    const { words } = entry
    const phraseStart = words.findIndex((word, index) =>
      word.value === phrase[0] && phrase.every((term, offset) => words[index + offset]?.value === term)
    )
    if (phraseStart >= 0) {
      return [{
        entry,
        score: terms.length * 120,
        highlights: [{ start: words[phraseStart].start, end: words[phraseStart + phrase.length - 1].end }],
      }]
    }

    let score = 0
    const highlights: TextRange[] = []
    for (const term of terms) {
      let bestWord: DiagnosisWord | undefined
      let bestScore = 0
      for (const word of words) {
        let currentScore = term.scores.get(word.value)
        if (currentScore === undefined) {
          currentScore = wordScore(term.value, word.value)
          term.scores.set(word.value, currentScore)
        }
        if (currentScore > bestScore) {
          bestWord = word
          bestScore = currentScore
        }
        if (bestScore === 100) break
      }
      if (!bestWord) return []
      score += bestScore
      if (!highlights.includes(bestWord)) highlights.push(bestWord)
    }
    highlights.sort((a, b) => a.start - b.start)
    return [{ entry, score, highlights }]
  })
}

export function diagnosisExcerpt(
  text: string,
  highlights: TextRange[],
): { text: string; highlight?: boolean }[] {
  const windows: { start: number; end: number; highlights: TextRange[] }[] = []
  for (const match of highlights) {
    const start = Math.max(0, match.start - 40)
    const end = Math.min(text.length, match.end + 65)
    const previous = windows.at(-1)
    if (previous && start <= previous.end) {
      previous.end = end
      previous.highlights.push(match)
    } else {
      if (windows.length === 3) break
      windows.push({ start, end, highlights: [match] })
    }
  }

  const parts: { text: string; highlight?: boolean }[] = []
  for (const window of windows) {
    if (window.start > 0) parts.push({ text: "… " })
    let cursor = window.start
    for (const match of window.highlights) {
      parts.push({ text: text.slice(cursor, match.start) })
      parts.push({ text: text.slice(match.start, match.end), highlight: true })
      cursor = match.end
    }
    parts.push({ text: text.slice(cursor, window.end) })
  }
  if ((windows.at(-1)?.end ?? text.length) < text.length) parts.push({ text: " …" })
  return parts
}

export type ReExamWindow = {
  startsOn: string
  expiresOn: string
  used: boolean
}

export type VisitKind = "regular" | "free-reexam"

export class ReExamUnavailable extends Error {
  constructor() {
    super("The re-examination is no longer available. Choose a new visit.")
  }
}

export type ReExamEvent = {
  id: string
  dateStr: string
  createdAt: string
  type: "visit" | "grant"
  requestedKind?: VisitKind
}

export function readVisitKind(value: unknown): VisitKind | undefined {
  return value === "regular" || value === "free-reexam" ? value : undefined
}

export function openReExamWindow(dateStr: string): ReExamWindow {
  const expiry = new Date(`${dateStr}T00:00:00Z`)
  expiry.setUTCDate(expiry.getUTCDate() + 30)
  return { startsOn: dateStr, expiresOn: expiry.toISOString().slice(0, 10), used: false }
}

export function isReExamAvailable(window: ReExamWindow | null, dateStr: string): boolean {
  return Boolean(window && !window.used && window.startsOn <= dateStr && dateStr <= window.expiresOn)
}

export function compareReExamEvents(a: ReExamEvent, b: ReExamEvent): number {
  return a.dateStr.localeCompare(b.dateStr) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

export function applyReExamEvent(
  window: ReExamWindow | null,
  event: ReExamEvent
): { window: ReExamWindow; kind: VisitKind } {
  if (event.type === "grant" || !window || event.dateStr > window.expiresOn) {
    return { window: openReExamWindow(event.dateStr), kind: "regular" }
  }
  if (event.requestedKind !== "regular" && isReExamAvailable(window, event.dateStr)) {
    return { window: { ...window, used: true }, kind: "free-reexam" }
  }
  return { window, kind: "regular" }
}

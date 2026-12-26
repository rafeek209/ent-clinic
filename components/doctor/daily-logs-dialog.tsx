"use client"

import { useEffect, useMemo, useState } from "react"
import { X, Calendar, FileText, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScreenPanel } from "@/components/screen-panel"
import { getProjectedDocument, projectedFields } from "@/lib/firestore-projection"
import { localIsoDate } from "@/lib/local-date"
import { formatDate } from "@/lib/patients"
import { searchByName } from "@/lib/search"
import { fetchVisitsForDate, hideVisitLog, visitKey, type PatientVisit } from "@/lib/visits"

export function DailyLogsDialog({
  onClose, onOpenVisit, onRemoveVisit,
}: {
  onClose: () => void
  onOpenVisit: (visit: PatientVisit) => void
  onRemoveVisit: (visit: PatientVisit) => Promise<boolean>
}) {
  const [date, setDate] = useState(localIsoDate)
  const [visits, setVisits] = useState<PatientVisit[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [query, setQuery] = useState("")

  useEffect(() => {
    let current = true
    setActive(null)
    setError("")
    setLoading(true)
    setLoadError(false)
    void fetchVisitsForDate(date).then((rows) => {
      if (current) setVisits(rows)
    }).catch(() => {
      if (current) setLoadError(true)
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [date])

  const filtered = useMemo(() => searchByName(visits, query), [visits, query])

  async function remove(visit: PatientVisit, logOnly: boolean) {
    if (busy) return
    if (logOnly && !window.confirm("Hide this entry from Daily Logs and keep the visit in the patient’s history?")) return
    setBusy(true)
    setError("")
    try {
      if (logOnly) await hideVisitLog(visit)
      else if (!await onRemoveVisit(visit)) return
      setVisits((previous) => previous.filter((item) => visitKey(item) !== visitKey(visit)))
    } catch {
      setError(logOnly ? "Could not hide the log entry." : "Could not remove the visit.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScreenPanel labelledBy="logs-dialog-title" onClose={onClose} closeDisabled={busy} maxWidthClass="md:max-w-2xl">
      <header className="flex items-center justify-between border-b border-border p-4">
        <div className="flex items-center gap-2">
          <FileText className="size-5 text-primary" aria-hidden="true" />
          <h2 id="logs-dialog-title" className="text-lg font-semibold">Daily Patient Visit Logs</h2>
        </div>
        <Button type="button" size="icon" variant="ghost" disabled={busy} onClick={onClose} aria-label="Close">
          <X className="size-5" />
        </Button>
      </header>
      <div className="space-y-3 border-b border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Calendar className="size-4" aria-hidden="true" />
            Visit date
            <input type="date" value={date} disabled={busy} onChange={(event) => {
              if (event.target.value) setDate(event.target.value)
            }} className="rounded-lg border border-input bg-background px-3 py-1.5" />
          </label>
          {!loading && !loadError && <span className="text-sm text-muted-foreground">{filtered.length} visits</span>}
        </div>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          aria-label="Search visit logs by patient name" placeholder="Search by patient name"
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
        {loading ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Loading visits…</p>
          : loadError ? <p role="alert" className="text-sm text-destructive">Could not load visit logs.</p>
          : !filtered.length ? <p className="text-sm text-muted-foreground">{visits.length ? "No matching visits." : "No log entries for this date."}</p>
          : <ul className="space-y-3">
            {filtered.map((visit) => {
              const key = visitKey(visit)
              const created = new Date(visit.createdAt)
              return (
                <li key={key} className="space-y-3 rounded-lg border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p dir="auto" className="font-semibold">{visit.patientName}</p>
                    <span className="text-sm text-muted-foreground">
                      {formatDate(visit.dateStr)}
                      {Number.isFinite(created.getTime()) && ` · ${created.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
                      {visit.kind === "free-reexam" && " · Free re-examination"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" onClick={() => onOpenVisit(visit)} disabled={busy}>Open full visit</Button>
                    <Button type="button" size="sm" variant="outline" aria-expanded={active === key} onClick={() => setActive(active === key ? null : key)}>
                      {active === key ? "Hide summary" : "Show reason and diagnosis"}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void remove(visit, true)} disabled={busy}>Hide log entry</Button>
                    <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(visit, false)} disabled={busy}>Remove visit</Button>
                  </div>
                  {active === key && <VisitSummary key={key} visit={visit} />}
                </li>
              )
            })}
          </ul>}
      </div>
    </ScreenPanel>
  )
}

function VisitSummary({ visit }: { visit: PatientVisit }) {
  const [summary, setSummary] = useState<{ reason?: string; diagnosis?: string } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void getProjectedDocument(
      ["medicalRecords", visit.patientId, "visitRecords", visit.id],
      ["visitReason", "diagnosis"], controller.signal,
    ).then((record) => {
      if (controller.signal.aborted) return
      const fields = projectedFields(record?.fields)
      setSummary({
        reason: typeof fields.visitReason === "string" ? fields.visitReason : undefined,
        diagnosis: typeof fields.diagnosis === "string" ? fields.diagnosis : undefined,
      })
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [visit.patientId, visit.id])

  if (failed) return <p role="alert" className="text-sm text-destructive">Could not load the visit summary.</p>
  if (!summary) return <p role="status" className="text-sm text-muted-foreground">Loading visit summary…</p>
  return (
    <dl className="space-y-2 border-t border-border pt-3 text-sm">
      <dt className="font-medium">Reason</dt>
      <dd dir="auto" className="whitespace-pre-wrap break-words">{summary.reason || "No reason recorded"}</dd>
      <dt className="font-medium">Diagnosis</dt>
      <dd dir="auto" className="whitespace-pre-wrap break-words">{summary.diagnosis || "No diagnosis recorded"}</dd>
    </dl>
  )
}

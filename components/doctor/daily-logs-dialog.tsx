"use client"

import { useEffect, useMemo, useState } from "react"
import { X, Calendar, Users, Loader2, FileText, UserCheck, Trash2, AlertTriangle, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { fetchVisitsForDate, deleteLegacyVisitLog, type PatientVisit } from "@/lib/visits"
import { formatDate } from "@/lib/patients"
import { localIsoDate } from "@/lib/local-date"
import { searchByName } from "@/lib/search"
import { ScreenPanel } from "@/components/screen-panel"

type DailyLogsDialogProps = {
  open: boolean
  onClose: () => void
  onOpenVisit: (visit: PatientVisit) => void
}

export function DailyLogsDialog({ open, onClose, onOpenVisit }: DailyLogsDialogProps) {
  const todayStr = localIsoDate()
  const [selectedDate, setSelectedDate] = useState<string>(todayStr)
  const [visits, setVisits] = useState<PatientVisit[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deletingVisit, setDeletingVisit] = useState<PatientVisit | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [visitQuery, setVisitQuery] = useState("")
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return

    async function loadLogs() {
      setLoading(true)
      setLoadError(null)
      try {
        const data = await fetchVisitsForDate(selectedDate)
        setVisits(data)
      } catch (err) {
        console.error("Error loading daily visit logs:", err)
        setVisits([])
        setLoadError("Could not load visit logs from the clinic database.")
      } finally {
        setLoading(false)
      }
    }

    loadLogs()
  }, [open, selectedDate])

  const filteredVisits = useMemo(
    () => searchByName(visits, visitQuery),
    [visits, visitQuery]
  )

  if (!open) return null

  async function handleConfirmDelete() {
    if (!deletingVisit) return
    setIsDeleting(true)
    try {
      await deleteLegacyVisitLog(deletingVisit)
      setVisits((prev) => prev.filter((v) => v.id !== deletingVisit.id))
      setDeletingVisit(null)
      setDeleteError(null)
    } catch (err) {
      console.error("Error deleting visit:", err)
      setDeleteError("Could not delete this visit log. Please try again.")
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <ScreenPanel labelledBy="logs-dialog-title" onClose={onClose} maxWidthClass="md:max-w-2xl">
        <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <FileText className="h-5 w-5" />
            </span>
            <div>
              <h2 id="logs-dialog-title" className="text-lg font-semibold text-foreground">
                Daily Patient Visit Logs
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* Controls & Summary */}
        <div className="flex flex-col gap-3 border-b border-border bg-muted/40 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <label htmlFor="log-date-picker" className="text-sm font-medium text-foreground">
              Select Date:
            </label>
            <input
              id="log-date-picker"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3.5 py-1.5 text-primary">
            <Users className="h-4 w-4" />
            <span className="text-xs font-semibold">
              Total Visits: <span className="text-sm">{filteredVisits.length}</span>
            </span>
          </div>
        </div>

        <div className="border-b border-border px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={visitQuery}
              onChange={(e) => setVisitQuery(e.target.value)}
              placeholder="Search visit logs by patient name..."
              aria-label="Search visit logs by patient name"
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
          </div>
        </div>

        {/* Logged Visits List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {loading ? (
            <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span>Searching visit subcollections...</span>
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-destructive">{loadError}</p>
            </div>
          ) : visits.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground mb-2">
                <Calendar className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-foreground">No visits recorded for {formatDate(selectedDate)}</p>
            </div>
          ) : filteredVisits.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-foreground">No matching visit logs</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted-foreground px-3 py-1">
                <span>Patient Name</span>
                <span>Logged Date / Time</span>
              </div>
              {filteredVisits.map((visit) => (
                <div
                  key={visit.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 shadow-xs hover:border-primary/40 transition-colors sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <UserCheck className="h-4 w-4" />
                    </span>
                    <span dir="auto" className="text-sm font-semibold text-foreground">
                      {visit.patientName}
                    </span>
                  </div>
                  <div className="text-right flex items-center gap-4">
                    <div>
                      <span className="block text-xs font-medium text-foreground">
                        {formatDate(visit.dateStr)}
                      </span>
                      <span className="block text-[11px] text-muted-foreground font-mono">
                        {new Date(visit.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => onOpenVisit(visit)}>
                      Open visit
                    </Button>
                    {!visit.kind && (
                      <button
                        type="button"
                        onClick={() => setDeletingVisit(visit)}
                        className="p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive rounded-md transition-colors"
                        title="Delete log entry"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="flex justify-end border-t border-border px-4 py-3 sm:px-6">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Close
          </Button>
        </footer>

      {deletingVisit && (
        <ScreenPanel
          labelledBy="delete-visit-title"
          onClose={() => setDeletingVisit(null)}
          closeDisabled={isDeleting}
          maxWidthClass="md:max-w-md"
          zClass="z-[60]"
        >
          <div className="flex flex-1 flex-col justify-center p-6">
            <div className="mb-3 flex items-center gap-3 text-destructive">
              <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10">
                <AlertTriangle className="size-5" />
              </div>
              <h3 id="delete-visit-title" className="text-lg font-semibold text-foreground">Confirm Deletion</h3>
            </div>
            <p className="mb-6 text-sm text-muted-foreground">
              Delete this visit log entry? This cannot be undone.
              <br /><br />
              Note: This will only remove this specific log entry from the visits record.
            </p>
            {deleteError && (
              <p className="mb-4 text-sm text-destructive">{deleteError}</p>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
              <Button
                variant="outline"
                onClick={() => setDeletingVisit(null)}
                disabled={isDeleting}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="w-full bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:w-auto"
              >
                {isDeleting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                Confirm Delete
              </Button>
            </div>
          </div>
        </ScreenPanel>
      )}
    </ScreenPanel>
  )
}

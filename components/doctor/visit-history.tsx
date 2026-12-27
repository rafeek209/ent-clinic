import { ChevronRight, FileClock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/patients"
import type { VisitDiagnosis } from "@/lib/medical-records"
import type { PatientVisit } from "@/lib/visits"

export function VisitHistory({
  visits,
  notes,
  onSelect,
  onRemove,
  removing,
  onOpenLegacy,
}: {
  visits: PatientVisit[] | null
  notes: VisitDiagnosis[]
  onSelect: (visitId: string) => void
  onRemove: (visit: PatientVisit) => void
  removing: boolean
  onOpenLegacy?: () => void
}) {
  const notesById = new Map(notes.map((note) => [note.visitId, note]))
  return (
    <section aria-labelledby="visit-history-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="visit-history-title" className="text-lg font-semibold">Visit history</h3>
        {onOpenLegacy && (
          <Button variant="outline" size="sm" title="Earlier medical notes saved at the patient level, without a visit date" onClick={onOpenLegacy}>
            <FileClock className="size-4" /> Legacy notes
          </Button>
        )}
      </div>
      {visits === null ? <p role="status" className="text-sm text-muted-foreground">Loading visits…</p> :
        !visits.length ? <p className="border border-dashed border-border rounded-lg p-4 text-sm text-muted-foreground">No recorded visits.</p> :
        <ul className="space-y-2">
          {visits.map((visit) => {
            const note = notesById.get(visit.id)
            return (
              <li key={visit.id} className={`flex items-start gap-2 rounded-lg border border-border border-s-4 bg-card ${visit.kind === "free-reexam" ? "border-s-emerald-500" : "border-s-sky-500"}`}>
                <button
                  type="button"
                  onClick={() => onSelect(visit.id)}
                  className="flex min-w-0 flex-1 items-start justify-between gap-3 rounded-lg p-4 text-start hover:bg-accent/50"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{formatDate(visit.dateStr)}</span>
                      <span className={visit.kind === "free-reexam" ? "rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300" : "rounded-full bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300"}>
                        {visit.kind === "free-reexam" ? "Re-examination" : "New visit"}
                      </span>
                    </span>
                    {note?.visitReason && <span className="mt-1 block break-words text-sm" dir="auto">{note.visitReason}</span>}
                    <span className="mt-1 line-clamp-2 break-words whitespace-pre-line text-sm text-muted-foreground" dir="auto">
                      {note?.diagnosis || "No diagnosis recorded"}
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                </button>
                <Button type="button" variant="ghost" size="sm" className="m-2 shrink-0 text-destructive"
                  disabled={removing} onClick={() => onRemove(visit)} aria-label={`Remove visit from ${formatDate(visit.dateStr)}`}>
                  Remove visit
                </Button>
              </li>
            )
          })}
        </ul>}
    </section>
  )
}

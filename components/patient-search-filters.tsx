"use client"

import { Search } from "lucide-react"
import type { PatientStatusFilter } from "@/lib/search"

type PatientSearchFiltersProps = {
  query: string
  onQueryChange: (value: string) => void
  status: PatientStatusFilter
  onStatusChange: (value: PatientStatusFilter) => void
  investigationSummary: string
  onInvestigationSummaryChange: (value: string) => void
  investigationSummaries: string[]
  compact?: boolean
  placeholder?: string
}

const selectClass =
  "w-full rounded-lg border border-input bg-background px-2.5 py-2.5 text-base text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 sm:text-xs"

export function PatientSearchFilters({
  query,
  onQueryChange,
  status,
  onStatusChange,
  investigationSummary,
  onInvestigationSummaryChange,
  investigationSummaries,
  compact = false,
  placeholder = "Search by name or phone number...",
}: PatientSearchFiltersProps) {
  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          aria-label="Search patients"
          className="w-full rounded-lg border border-input bg-background py-2.5 pl-9 pr-3 text-base outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 sm:text-sm"
        />
      </div>

      <div className={`grid gap-2 ${compact ? "grid-cols-1" : "sm:grid-cols-2"}`}>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Investigation
          </span>
          <select
            value={investigationSummary}
            onChange={(e) => onInvestigationSummaryChange(e.target.value)}
            className={selectClass}
            aria-label="Filter by investigation summary"
          >
            <option value="all">All investigations</option>
            {investigationSummaries.map((summary) => (
              <option key={summary} value={summary}>
                {summary}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Free re-examination
          </span>
          <select
            value={status}
            onChange={(e) => onStatusChange(e.target.value as PatientStatusFilter)}
            className={selectClass}
            aria-label="Filter by free re-examination"
          >
            <option value="all">All patients</option>
            <option value="free-reexam">Has free re-examination</option>
            <option value="regular">No free re-examination</option>
          </select>
        </label>
      </div>
    </div>
  )
}

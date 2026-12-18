"use client"

import { Search } from "lucide-react"
import type {
  ExaminationFilter,
  PatientStatusFilter,
  SearchField,
} from "@/lib/search"

type PatientSearchFiltersProps = {
  query: string
  onQueryChange: (value: string) => void
  searchField: SearchField
  onSearchFieldChange: (value: SearchField) => void
  status: PatientStatusFilter
  onStatusChange: (value: PatientStatusFilter) => void
  examination?: ExaminationFilter
  onExaminationChange?: (value: ExaminationFilter) => void
  includeExamination?: boolean
  compact?: boolean
  placeholder?: string
}

const selectClass =
  "w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"

export function PatientSearchFilters({
  query,
  onQueryChange,
  searchField,
  onSearchFieldChange,
  status,
  onStatusChange,
  examination = "all",
  onExaminationChange,
  includeExamination = false,
  compact = false,
  placeholder = "Search by name, phone, or similar spelling...",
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
          className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
        />
      </div>

      <div className={`grid gap-2 ${compact ? "grid-cols-1" : "sm:grid-cols-3"}`}>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Search in
          </span>
          <select
            value={searchField}
            onChange={(e) => onSearchFieldChange(e.target.value as SearchField)}
            className={selectClass}
            aria-label="Search field"
          >
            <option value="all">All fields</option>
            <option value="name">Name</option>
            <option value="phone">Phone</option>
            {includeExamination && <option value="examination">Examination</option>}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Patient state
          </span>
          <select
            value={status}
            onChange={(e) => onStatusChange(e.target.value as PatientStatusFilter)}
            className={selectClass}
            aria-label="Filter by patient state"
          >
            <option value="all">All states</option>
            <option value="free-reexam">Free re-exam approved</option>
            <option value="regular">Regular visit</option>
          </select>
        </label>

        {includeExamination && onExaminationChange && (
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Examination
            </span>
            <select
              value={examination}
              onChange={(e) => onExaminationChange(e.target.value as ExaminationFilter)}
              className={selectClass}
              aria-label="Filter by examination"
            >
              <option value="all">All examinations</option>
              <option value="has-notes">Has examination notes</option>
              <option value="has-photos">Has examination photos</option>
              <option value="none">No examination recorded</option>
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

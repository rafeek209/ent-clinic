"use client"

import { useEffect, useState, useMemo } from "react"
import {
  X,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Activity,
  Loader2,
  User,
  Search,
  Check,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { subscribeSurgeriesForMonth, scheduleSurgery, type Surgery } from "@/lib/surgeries"
import { parsePrice, formatPrice } from "@/lib/money"
import { type PatientDirectoryEntry, formatDate } from "@/lib/patients"
import { localIsoDate } from "@/lib/local-date"
import { searchByName, searchItems } from "@/lib/search"
import { ScreenPanel } from "@/components/screen-panel"

type SurgeryCalendarDialogProps = {
  open: boolean
  onClose: () => void
  patients: PatientDirectoryEntry[]
}

export function SurgeryCalendarDialog({ open, onClose, patients }: SurgeryCalendarDialogProps) {
  const today = new Date()
  const [currentYear, setCurrentYear] = useState(today.getFullYear())
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1) // 1-indexed (1-12)
  const [surgeries, setSurgeries] = useState<Surgery[]>([])
  const [loading, setLoading] = useState(true)

  const todayStr = localIsoDate(today)
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr)

  // Quick schedule form state
  const [showScheduleForm, setShowScheduleForm] = useState(false)
  const [selectedPatientId, setSelectedPatientId] = useState<string>("")
  const [patientSearch, setPatientSearch] = useState("")
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [surgeryDesc, setSurgeryDesc] = useState("")
  const [surgeryPrice, setSurgeryPrice] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [dayQuery, setDayQuery] = useState("")
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState<string | null>(null)

  useEffect(() => {
    const monthPrefix = `${currentYear}-${String(currentMonth).padStart(2, "0")}`
    if (selectedDateStr.startsWith(monthPrefix)) return
    setSelectedDateStr(todayStr.startsWith(monthPrefix) ? todayStr : `${monthPrefix}-01`)
  }, [currentYear, currentMonth, selectedDateStr, todayStr])

  // Subscribe to Firestore surgeries for the active month
  useEffect(() => {
    if (!open) return

    setLoading(true)
    setCalendarError(null)
    const unsubscribe = subscribeSurgeriesForMonth(
      currentYear,
      currentMonth,
      (list) => {
        setSurgeries(list)
        setLoading(false)
      },
      () => {
        setCalendarError("Could not load surgeries from the clinic database.")
        setLoading(false)
      }
    )

    return () => unsubscribe()
  }, [open, currentYear, currentMonth])

  // Calendar calculations
  const monthName = new Date(currentYear, currentMonth - 1, 1).toLocaleString("en-US", {
    month: "long",
  })

  const daysInMonth = new Date(currentYear, currentMonth, 0).getDate()
  const firstDayOfWeek = new Date(currentYear, currentMonth - 1, 1).getDay() // 0 = Sun

  // Map dateStr ("YYYY-MM-DD") -> array of surgeries
  const surgeriesByDate = useMemo(() => {
    const map: Record<string, Surgery[]> = {}
    for (const s of surgeries) {
      if (!map[s.dateStr]) map[s.dateStr] = []
      map[s.dateStr].push(s)
    }
    return map
  }, [surgeries])

  const daySurgeries = useMemo(
    () =>
      searchItems(surgeriesByDate[selectedDateStr] || [], dayQuery, (surgery) => [
        surgery.patientName,
        surgery.description,
      ]),
    [surgeriesByDate, selectedDateStr, dayQuery]
  )

  const filteredPatients = useMemo(
    () => searchByName(patients, patientSearch),
    [patients, patientSearch]
  )

  const selectedPatientObj = patients.find((p) => p.id === selectedPatientId) || null

  if (!open) return null

  function handlePrevMonth() {
    if (currentMonth === 1) {
      setCurrentMonth(12)
      setCurrentYear((y) => y - 1)
    } else {
      setCurrentMonth((m) => m - 1)
    }
  }

  function handleNextMonth() {
    if (currentMonth === 12) {
      setCurrentMonth(1)
      setCurrentYear((y) => y + 1)
    } else {
      setCurrentMonth((m) => m + 1)
    }
  }

  function handleGoToday() {
    setCurrentYear(today.getFullYear())
    setCurrentMonth(today.getMonth() + 1)
    setSelectedDateStr(todayStr)
  }

  async function handleScheduleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const price = parsePrice(surgeryPrice)
    if (!selectedPatientId || !selectedPatientObj || !surgeryDesc.trim() || price === null) return

    setSubmitting(true)
    setScheduleError(null)
    try {
      await scheduleSurgery(
        selectedPatientObj.id,
        selectedPatientObj.fullName,
        surgeryDesc,
        selectedDateStr,
        price,
      )
      setShowScheduleForm(false)
      setSurgeryDesc("")
      setSurgeryPrice("")
      setSelectedPatientId("")
      setPatientSearch("")
    } catch (err) {
      console.error("Error scheduling surgery from calendar:", err)
      setScheduleError("Could not save this surgery. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ScreenPanel labelledBy="calendar-dialog-title" onClose={onClose} maxWidthClass="md:max-w-5xl">
        <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <CalendarIcon className="h-5 w-5" />
            </span>
            <div>
              <h2 id="calendar-dialog-title" className="text-lg font-semibold text-foreground">
                Surgery Calendar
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

        {/* Calendar Body */}
        <div className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-y-auto">
          {/* Left Grid: Month View */}
          <div className="flex flex-1 flex-col border-border p-3 min-w-0 sm:p-6 lg:border-r">
            {/* Month Navigator */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-foreground sm:text-xl">
                  {monthName} {currentYear}
                </h3>
                {loading && <Loader2 className="h-4 w-4 animate-spin text-primary ml-1" />}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleGoToday} className="text-xs">
                  Today
                </Button>
                <div className="flex items-center gap-1 border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Previous month"
                    className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Next month"
                    className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Weekday Labels */}
            <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">
              <span>Sun</span>
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1 flex-1">
              {/* Empty padding cells */}
              {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                <div key={`empty-${i}`} className="min-h-11 rounded-lg border border-transparent bg-muted/20 sm:min-h-16" />
              ))}

              {/* Month Days */}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const dayNum = i + 1
                const paddedDay = String(dayNum).padStart(2, "0")
                const paddedMonth = String(currentMonth).padStart(2, "0")
                const dateKey = `${currentYear}-${paddedMonth}-${paddedDay}`

                const isToday = dateKey === todayStr
                const isSelected = dateKey === selectedDateStr
                const list = surgeriesByDate[dateKey] || []

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => {
                      setSelectedDateStr(dateKey)
                      setShowScheduleForm(false)
                    }}
                    className={`flex min-h-11 flex-col items-start justify-between rounded-lg border p-1 text-left transition-all sm:min-h-16 sm:p-2 ${
                      isSelected
                        ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                        : isToday
                        ? "border-primary/40 bg-accent/30"
                        : "border-border hover:bg-accent/40"
                    }`}
                  >
                    <span
                      className={`text-xs font-semibold rounded-full h-5 w-5 flex items-center justify-center ${
                        isToday
                          ? "bg-primary text-primary-foreground font-bold"
                          : "text-foreground"
                      }`}
                    >
                      {dayNum}
                    </span>

                    {list.length > 0 && (
                      <div className="mt-1 w-full">
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary sm:hidden" />
                        <span className="hidden max-w-full truncate rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary sm:inline-flex sm:items-center sm:gap-1">
                          <Activity className="h-2.5 w-2.5 shrink-0" />
                          {list.length} Surgery{list.length > 1 ? "ies" : ""}
                        </span>
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right Sidebar: Selected Day Details & Scheduling */}
          <div className="flex w-full flex-col border-t border-border bg-card p-4 sm:p-6 lg:w-80 lg:border-t-0">
            <div className="flex items-center justify-between border-b border-border pb-4 mb-4">
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  {formatDate(selectedDateStr)}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {daySurgeries.length} scheduled procedure{daySurgeries.length === 1 ? "" : "s"}
                </p>
                {calendarError && (
                  <p className="mt-1 text-xs text-destructive">{calendarError}</p>
                )}
              </div>

              {!showScheduleForm && (
                <Button
                  size="sm"
                  onClick={() => setShowScheduleForm(true)}
                  className="text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add
                </Button>
              )}
            </div>

            {/* Direct Calendar Schedule Form */}
            {showScheduleForm ? (
              <form onSubmit={handleScheduleSubmit} className="space-y-4 flex-1 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Schedule Surgery
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowScheduleForm(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>

                {/* Patient Searchable Dropdown */}
                <div className="relative">
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Select Patient
                  </label>
                  <button
                    type="button"
                    onClick={() => setDropdownOpen((v) => !v)}
                    className="w-full flex items-center justify-between rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none"
                  >
                    <span className="truncate">
                      {selectedPatientObj ? selectedPatientObj.fullName : "Choose a patient..."}
                    </span>
                    <User className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>

                  {dropdownOpen && (
                    <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-lg p-2 space-y-1">
                      <div className="relative mb-1">
                        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                          type="search"
                          placeholder="Search patient name..."
                          value={patientSearch}
                          onChange={(e) => setPatientSearch(e.target.value)}
                          className="w-full rounded-md border border-input bg-background py-1 pl-8 pr-2 text-xs outline-none"
                        />
                      </div>
                      {filteredPatients.length === 0 ? (
                        <p className="p-2 text-center text-xs text-muted-foreground">No patients found</p>
                      ) : (
                        filteredPatients.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSelectedPatientId(p.id)
                              setDropdownOpen(false)
                            }}
                            className="w-full flex items-center justify-between rounded-md p-2 text-left text-xs hover:bg-accent transition-colors"
                          >
                            <span dir="auto" className="font-medium text-foreground">{p.fullName}</span>
                            {selectedPatientId === p.id && (
                              <Check className="h-3.5 w-3.5 text-primary" />
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">
                    Surgery Description
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={surgeryDesc}
                    onChange={(e) => setSurgeryDesc(e.target.value)}
                    placeholder="Surgical notes, procedure details, anesthesia..."
                    className="w-full rounded-lg border border-input bg-background p-2 text-xs text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                  />
                </div>

                <label className="block space-y-1 text-xs font-medium">
                  <span>Surgery price (EGP)</span>
                  <input inputMode="decimal" required value={surgeryPrice} onChange={(event) => setSurgeryPrice(event.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
                </label>

                {scheduleError && (
                  <p className="text-xs text-destructive">{scheduleError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowScheduleForm(false)}
                    disabled={submitting}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submitting || !selectedPatientId || !surgeryDesc.trim() || parsePrice(surgeryPrice) === null}
                    className="text-xs"
                  >
                    {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Confirm Surgery"}
                  </Button>
                </div>
              </form>
            ) : (
              /* Surgery List for Selected Day */
              <div className="flex-1 overflow-y-auto space-y-3">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    placeholder="Search this day's surgeries..."
                    value={dayQuery}
                    onChange={(e) => setDayQuery(e.target.value)}
                    aria-label="Search this day's surgeries"
                    className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-2 text-xs outline-none"
                  />
                </div>
                {daySurgeries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
                    <Activity className="h-8 w-8 mb-2 opacity-40" />
                    <p className="text-xs font-medium">
                      {dayQuery.trim()
                        ? "No matching surgeries for this search"
                        : "No surgeries scheduled for this day"}
                    </p>
                  </div>
                ) : (
                  daySurgeries.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-border bg-card p-3 shadow-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span dir="auto" className="font-semibold text-sm text-foreground">
                          {s.patientName}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                          {s.paidAt ? "Paid" : "Scheduled"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                        {s.description}
                      </p>
                      {s.price !== null && <p className="text-xs font-medium">{formatPrice(s.price)}</p>}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <footer className="flex justify-end border-t border-border px-4 py-3 sm:px-6">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Close
          </Button>
        </footer>
    </ScreenPanel>
  )
}

"use client"

import { useEffect, useState } from "react"
import { localIsoDate } from "@/lib/local-date"
import { readNurseVisitHistory, saveNurseVisitHistory } from "@/lib/nurse-offline"
import { subscribePatientVisits, type PatientVisit } from "@/lib/visits"

export function useNurseVisitHistory(uid: string | undefined, patientId: string | undefined) {
  const today = localIsoDate()
  const [history, setHistory] = useState<{ uid: string; patientId: string; visits: PatientVisit[] } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!uid || !patientId) return
    let active = true
    let gotServer = false
    setLoading(navigator.onLine)
    void readNurseVisitHistory(uid, patientId).then((visits) => {
      if (!active || gotServer || !visits) return
      setHistory({ uid, patientId, visits: visits.filter((visit) => visit.dateStr === today) })
      setLoading(false)
    }).catch(() => {})

    const unsubscribe = subscribePatientVisits(patientId, (visits) => {
      if (!active) return
      gotServer = true
      setHistory({ uid, patientId, visits: visits.filter((visit) => visit.dateStr === today) })
      setLoading(false)
      void saveNurseVisitHistory(uid, patientId, visits).catch(() => {})
    }, () => {
      if (active) setLoading(false)
    }, true, today)

    const stopLoading = () => setLoading(false)
    window.addEventListener("offline", stopLoading)
    return () => {
      active = false
      unsubscribe()
      window.removeEventListener("offline", stopLoading)
    }
  }, [uid, patientId, today])

  return { visits: history?.uid === uid && history?.patientId === patientId ? history?.visits : undefined, loading }
}

"use client"

import { useEffect, useState } from "react"
import { subscribeVisitPrescriptionPhotos } from "@/lib/visit-prescriptions"

export function VisitPrescriptionPhotos({ patientId, visitId }: { patientId: string; visitId: string }) {
  const [photos, setPhotos] = useState<{ id: string; url: string }[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let urls: string[] = []
    const unsubscribe = subscribeVisitPrescriptionPhotos(patientId, visitId, (items) => {
      urls.forEach((url) => URL.revokeObjectURL(url))
      const next = items.map(({ id, blob }) => ({ id, url: URL.createObjectURL(blob) }))
      urls = next.map((photo) => photo.url)
      setPhotos(next)
    }, () => setError(true))
    return () => {
      unsubscribe()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [patientId, visitId])

  if (error) return <p role="alert" className="text-sm text-destructive">Could not load nurse prescription photos.</p>
  if (!photos) return <p role="status" className="text-sm text-muted-foreground">Loading nurse prescription photos…</p>
  if (!photos.length) return null
  return (
    <section className="space-y-2 border-t border-border pt-4 lg:col-span-2">
      <h3 className="text-sm font-medium">Nurse prescription photos</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map(({ id, url }, index) => (
          <a key={id} href={url} target="_blank" rel="noreferrer" aria-label={`Open prescription photo ${index + 1}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Prescription photo ${index + 1}`} loading="lazy" className="aspect-square w-full rounded-lg border border-border object-contain" />
          </a>
        ))}
      </div>
    </section>
  )
}

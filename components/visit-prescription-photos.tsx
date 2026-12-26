"use client"

import { useEffect, useState } from "react"
import { useClinicLocale } from "@/components/clinic-locale"
import { Button } from "@/components/ui/button"
import { deleteVisitPrescriptionPhoto, subscribeVisitPrescriptionPhotos } from "@/lib/visit-prescriptions"

export function VisitPrescriptionPhotos({ patientId, visitId }: { patientId: string; visitId: string }) {
  const { t } = useClinicLocale()
  const [photos, setPhotos] = useState<{ id: string; url: string }[] | null>(null)
  const [error, setError] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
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

  async function deletePhoto(id: string) {
    if (deleting) return
    if (!navigator.onLine) {
      setDeleteError("Connect to the internet to delete a photo.")
      return
    }
    if (!window.confirm(t("Delete this prescription photo from the visit?"))) return
    setDeleting(id)
    setDeleteError(null)
    try {
      await deleteVisitPrescriptionPhoto(patientId, visitId, id)
    } catch {
      setDeleteError("Could not delete the prescription photo.")
    } finally {
      setDeleting(null)
    }
  }

  if (error) return <p role="alert" className="text-sm text-destructive">{t("Could not load nurse prescription photos.")}</p>
  if (!photos) return <p role="status" className="text-sm text-muted-foreground">{t("Loading nurse prescription photos…")}</p>
  if (!photos.length) return null
  return (
    <section className="space-y-2 border-t border-border pt-4 lg:col-span-2">
      <h3 className="text-sm font-medium">{t("Nurse prescription photos")}</h3>
      {deleteError && <p role="alert" className="text-sm text-destructive">{t(deleteError)}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map(({ id, url }, index) => (
          <div key={id} className="space-y-1">
            <a href={url} target="_blank" rel="noreferrer" aria-label={`${t("Open prescription photo")} ${index + 1}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`${t("Photo")} ${index + 1}`} loading="lazy" className="aspect-square w-full rounded-lg border border-border object-contain" />
            </a>
            <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={deleting !== null}
              aria-label={`${t("Delete prescription photo")} ${index + 1}`} onClick={() => void deletePhoto(id)}>
              {t(deleting === id ? "Deleting…" : "Delete")}
            </Button>
          </div>
        ))}
      </div>
    </section>
  )
}

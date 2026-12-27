"use client"

import { useRef } from "react"
import { Camera, Upload } from "lucide-react"
import { useClinicLocale } from "@/components/clinic-locale"
import { Button } from "@/components/ui/button"
import { MAX_PRESCRIPTION_PHOTOS } from "@/lib/visit-prescriptions"

export function NursePrescriptionInput({
  photos,
  onChange,
  disabled,
  optional = true,
}: {
  optional?: boolean
  photos: File[]
  onChange: (photos: File[]) => void
  disabled: boolean
}) {
  const remaining = MAX_PRESCRIPTION_PHOTOS - photos.length
  const { t } = useClinicLocale()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)

  function select(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    if (files.length) onChange([...photos, ...files.slice(0, remaining)])
    event.target.value = ""
  }
  return (
    <div className="rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">{t(optional ? "Prescription photos (optional)" : "Prescription photos")}</h3>
      <input ref={camera} type="file" accept="image/*" capture="environment" disabled={disabled || !remaining} className="hidden" onChange={select} />
      <input ref={gallery} type="file" accept="image/*" multiple={remaining > 1} disabled={disabled || !remaining} className="hidden" onChange={select} />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={disabled || !remaining} onClick={() => camera.current?.click()}><Camera className="size-4" />{t("Camera")}</Button>
        <Button type="button" variant="outline" disabled={disabled || !remaining} onClick={() => gallery.current?.click()}><Upload className="size-4" />{t("Choose photos")}</Button>
      </div>
      {remaining === 0 && <p className="mt-2 text-sm text-muted-foreground">{t("Photos per visit")} {MAX_PRESCRIPTION_PHOTOS}</p>}
      {photos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {photos.map((photo, index) => (
            <li key={`${photo.name}/${index}`} className="flex items-center justify-between gap-2 text-sm">
              <span dir="auto" className="truncate">{photo.name || `${t("Photo")} ${index + 1}`}</span>
              <Button
                type="button" variant="ghost" size="sm" disabled={disabled}
                onClick={() => onChange(photos.filter((_, position) => position !== index))}
              >
                {t("Remove")}<span className="sr-only"> {t("Photo")} {index + 1}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

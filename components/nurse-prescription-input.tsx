"use client"

import { PhotoSourceButtons } from "@/components/doctor/photo-source-buttons"
import { Button } from "@/components/ui/button"
import { MAX_PRESCRIPTION_PHOTOS } from "@/lib/visit-prescriptions"

export function NursePrescriptionInput({
  photos,
  onChange,
  disabled,
}: {
  photos: File[]
  onChange: (photos: File[]) => void
  disabled: boolean
}) {
  const remaining = MAX_PRESCRIPTION_PHOTOS - photos.length
  return (
    <div className="rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">Prescription photos</h3>
      <PhotoSourceButtons
        uploadLabel="Choose photos"
        onFiles={(files) => onChange([...photos, ...files.slice(0, remaining)])}
        disabled={disabled || !remaining}
        multiple={remaining > 1}
      />
      {remaining === 0 && <p className="mt-2 text-sm text-muted-foreground">Up to {MAX_PRESCRIPTION_PHOTOS} photos per visit.</p>}
      {photos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {photos.map((photo, index) => (
            <li key={`${photo.name}/${index}`} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">{photo.name || `Photo ${index + 1}`}</span>
              <Button
                type="button" variant="ghost" size="sm" disabled={disabled}
                onClick={() => onChange(photos.filter((_, position) => position !== index))}
              >
                Remove<span className="sr-only"> photo {index + 1}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

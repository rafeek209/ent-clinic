"use client"

import type React from "react"
import { useRef } from "react"
import { ImageIcon, Upload, Loader2, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CloudImage } from "@/components/doctor/cloud-image"
import type { RecordPhoto } from "@/lib/medical-records"

type MultiImageUploadProps = {
  label: string
  photos: RecordPhoto[]
  onUpload: (files: File[]) => void
  onRemove: (photoId: string) => void
  alt: string
  uploading?: boolean
  removingId?: string | null
}

export function MultiImageUpload({
  label,
  photos,
  onUpload,
  onRemove,
  alt,
  uploading = false,
  removingId = null,
}: MultiImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const busy = uploading || Boolean(removingId)

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    if (files.length > 0) onUpload(files)
    e.target.value = ""
  }

  return (
    <div>
      {photos.length === 0 ? (
        <div className="flex h-56 w-full items-center justify-center rounded-lg border-2 border-dashed border-border bg-muted/40">
          {uploading ? (
            <div className="flex flex-col items-center gap-2 text-primary">
              <Loader2 className="h-8 w-8 animate-spin" />
              <span className="text-sm font-medium">Uploading images...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <ImageIcon className="h-8 w-8" aria-hidden="true" />
              <span className="text-sm">No images uploaded yet</span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {photos.map((photo, index) => (
            <div key={photo.id} className="rounded-lg border border-border bg-card p-2">
              <div className="flex h-40 items-center justify-center overflow-hidden rounded-md bg-muted">
                {photo.url ? (
                  <CloudImage
                    src={photo.url}
                    alt={`${alt} ${index + 1}`}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ImageIcon className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="mt-2 w-full bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onRemove(photo.id)}
              >
                {removingId === photo.id ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Removing...
                  </>
                ) : (
                  <>
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Remove image
                  </>
                )}
              </Button>
            </div>
          ))}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        className="mt-3 w-full bg-transparent"
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Uploading...
          </>
        ) : (
          <>
            <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
            {label}
          </>
        )}
      </Button>
    </div>
  )
}

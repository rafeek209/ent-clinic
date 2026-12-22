"use client"

import type React from "react"
import { useRef } from "react"
import { ImageIcon, Upload, Loader2, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CloudImage } from "@/components/doctor/cloud-image"

type ImageUploadProps = {
  label: string
  imageUrl: string | null
  onUpload: (file: File) => void
  onRemove?: () => void
  alt: string
  className?: string
  height?: string
  uploading?: boolean
  removing?: boolean
}

/**
 * Reusable image-drop placeholder with upload and remove controls.
 */
export function ImageUpload({
  label,
  imageUrl,
  onUpload,
  onRemove,
  alt,
  className,
  height = "h-56",
  uploading = false,
  removing = false,
}: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const busy = uploading || removing

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) onUpload(file)
    e.target.value = ""
  }

  return (
    <div className={className}>
      <div
        className={`${height} flex w-full items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-border bg-muted/40 relative`}
      >
        {uploading ? (
          <div className="flex flex-col items-center gap-2 text-primary">
            <Loader2 className="h-8 w-8 animate-spin" />
            <span className="text-sm font-medium">Uploading image...</span>
          </div>
        ) : removing ? (
          <div className="flex flex-col items-center gap-2 text-primary">
            <Loader2 className="h-8 w-8 animate-spin" />
            <span className="text-sm font-medium">Removing image...</span>
          </div>
        ) : imageUrl ? (
          <CloudImage src={imageUrl} alt={alt} className="h-full w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <ImageIcon className="h-8 w-8" aria-hidden="true" />
            <span className="text-sm">No image uploaded yet</span>
          </div>
        )}
      </div>

      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleChange} />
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
      {imageUrl && onRemove ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          className="mt-2 w-full bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onRemove}
        >
          {removing ? (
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
      ) : null}
    </div>
  )
}

"use client"

import type React from "react"
import { useRef } from "react"
import { Camera, Loader2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"

type PhotoSourceButtonsProps = {
  onFiles: (files: File[]) => void
  uploadLabel: string
  disabled?: boolean
  uploading?: boolean
  multiple?: boolean
}

export function PhotoSourceButtons({
  onFiles,
  uploadLabel,
  disabled = false,
  uploading = false,
  multiple = true,
}: PhotoSourceButtonsProps) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const busy = disabled || uploading

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    if (files.length > 0) onFiles(files)
    e.target.value = ""
  }

  return (
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        disabled={busy}
        onChange={handleChange}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="hidden"
        disabled={busy}
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        className="w-full bg-transparent"
        onClick={() => cameraRef.current?.click()}
      >
        {uploading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Uploading...
          </>
        ) : (
          <>
            <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
            Take photo
          </>
        )}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        className="w-full bg-transparent"
        onClick={() => fileRef.current?.click()}
      >
        {uploading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Uploading...
          </>
        ) : (
          <>
            <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
            {uploadLabel}
          </>
        )}
      </Button>
    </div>
  )
}

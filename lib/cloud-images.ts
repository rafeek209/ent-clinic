import {
  Bytes,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore"
import { auth, db } from "@/lib/firebase"

export const FIRESTORE_IMAGE_PREFIX = "firestore-image:"

const IMAGES_COLLECTION = "medicalImages"
const CHUNK_SIZE_BYTES = 900_000
const MAX_STORED_BYTES = 8 * 1024 * 1024
const MAX_DIMENSION = 2048
const JPEG_QUALITY = 0.86

const resolvedUrlCache = new Map<string, string>()

export function imageServerBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_IMAGE_SERVER_URL || "").replace(/\/$/, "")
}

export function isFirestoreImageUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith(FIRESTORE_IMAGE_PREFIX))
}

export function isImageServerUrl(url: string | null | undefined): boolean {
  const base = imageServerBaseUrl()
  return Boolean(base && url && url.startsWith(`${base}/v1/images/`))
}

export function isEphemeralImageUrl(url: string | null | undefined): boolean {
  return Boolean(url && (url.startsWith("blob:") || url.startsWith("data:")))
}

export function sanitizePersistedImageUrl(url: string | null | undefined): string | null {
  if (!url || isEphemeralImageUrl(url)) return null
  return url
}

function firestoreImageId(url: string): string {
  return url.slice(FIRESTORE_IMAGE_PREFIX.length)
}

async function compressImageForCloud(file: File): Promise<{ blob: Blob; contentType: string }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Only image files can be uploaded.")
  }

  if (file.size <= 350_000 && (file.type === "image/jpeg" || file.type === "image/webp")) {
    return { blob: file, contentType: file.type }
  }

  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      bitmap.close()
      return { blob: file, contentType: file.type || "image/jpeg" }
    }

    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result)
          else reject(new Error("Could not compress the image for upload."))
        },
        "image/jpeg",
        JPEG_QUALITY
      )
    })

    return { blob, contentType: "image/jpeg" }
  } catch (error) {
    console.warn("Image compression failed, uploading the original file:", error)
    return { blob: file, contentType: file.type || "image/jpeg" }
  }
}

async function uploadImageToFirestore(
  patientId: string,
  blob: Blob,
  contentType: string,
  folder: string
): Promise<string> {
  if (blob.size > MAX_STORED_BYTES) {
    throw new Error("Image is too large to store in the clinic database. Use a smaller photo.")
  }

  const imageId = `${patientId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const chunkCount = Math.ceil(bytes.length / CHUNK_SIZE_BYTES) || 1

  await setDoc(doc(db, IMAGES_COLLECTION, imageId), {
    patientId,
    folder,
    contentType,
    size: bytes.length,
    chunkCount,
    createdAt: new Date().toISOString(),
  })

  for (let index = 0; index < chunkCount; index += 1) {
    const start = index * CHUNK_SIZE_BYTES
    const slice = bytes.subarray(start, start + CHUNK_SIZE_BYTES)
    await setDoc(doc(db, IMAGES_COLLECTION, imageId, "chunks", String(index).padStart(4, "0")), {
      index,
      data: Bytes.fromUint8Array(slice),
    })
  }

  return `${FIRESTORE_IMAGE_PREFIX}${imageId}`
}

async function currentIdToken(): Promise<string> {
  const user = auth.currentUser
  if (!user) throw new Error("Sign in is required before a clinic image can be saved.")
  return user.getIdToken()
}

async function uploadImageToServer(
  patientId: string,
  blob: Blob,
  contentType: string,
  folder: string
): Promise<string> {
  const base = imageServerBaseUrl()
  if (!base) throw new Error("The clinic image server is not configured.")

  const token = await currentIdToken()
  const body = new FormData()
  body.append("file", new File([blob], "clinic-image.jpg", { type: contentType }))
  body.append("patientId", patientId)
  body.append("folder", folder)

  const response = await fetch(`${base}/v1/images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body,
  })

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(payload?.error || "The clinic image server rejected the upload.")
  }

  const payload = (await response.json()) as { url?: string }
  if (!payload.url) throw new Error("The clinic image server did not return an image address.")
  return payload.url
}

export async function uploadImageWithCloudFallback(
  patientId: string,
  file: File,
  folder: string,
  uploadToStorage: (patientId: string, file: File, folder: string) => Promise<string>
): Promise<string> {
  const prepared = await compressImageForCloud(file)
  const uploadFile =
    prepared.blob instanceof File
      ? prepared.blob
      : new File([prepared.blob], file.name.replace(/\.\w+$/, ".jpg"), {
          type: prepared.contentType,
        })

  if (imageServerBaseUrl()) {
    try {
      return await uploadImageToServer(patientId, prepared.blob, prepared.contentType, folder)
    } catch (serverError) {
      const message = serverError instanceof Error ? serverError.message : ""
      const rejected = /doctor|sign in|rejected/i.test(message)
      if (rejected) throw serverError
      console.warn("Clinic image server upload failed, saving image to Firestore instead:", serverError)
    }
  }

  try {
    return await uploadToStorage(patientId, uploadFile, folder)
  } catch (storageError) {
    console.warn("Firebase Storage upload failed, saving image to Firestore instead:", storageError)
    return uploadImageToFirestore(patientId, prepared.blob, prepared.contentType, folder)
  }
}

async function resolveImageServerUrl(url: string): Promise<string> {
  const cached = resolvedUrlCache.get(url)
  if (cached) return cached

  const token = await currentIdToken()
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error("The clinic image server could not load this photo.")

  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  resolvedUrlCache.set(url, objectUrl)
  return objectUrl
}

function imageServerId(url: string): string | null {
  const match = url.match(/\/v1\/images\/([a-zA-Z0-9_-]+)$/)
  return match?.[1] || null
}

async function deleteImageServerPhoto(url: string): Promise<void> {
  const id = imageServerId(url)
  const base = imageServerBaseUrl()
  if (!id || !base) return
  const token = await currentIdToken()
  await fetch(`${base}/v1/images/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  })
}

async function deleteFirestoreImage(url: string): Promise<void> {
  if (!isFirestoreImageUrl(url)) return
  const imageId = firestoreImageId(url)
  const chunkSnap = await getDocs(collection(db, IMAGES_COLLECTION, imageId, "chunks"))
  await Promise.all(chunkSnap.docs.map((chunkDoc) => deleteDoc(chunkDoc.ref)))
  await deleteDoc(doc(db, IMAGES_COLLECTION, imageId))
}

export async function deleteStoredClinicImage(url: string | null | undefined): Promise<void> {
  if (!url || isEphemeralImageUrl(url)) return
  try {
    if (isImageServerUrl(url)) {
      await deleteImageServerPhoto(url)
      return
    }
    if (isFirestoreImageUrl(url)) {
      await deleteFirestoreImage(url)
    }
  } catch (error) {
    console.warn("Could not delete a stored clinic image:", error)
  }
}

export async function deleteClinicImagesForPatient(patientId: string): Promise<void> {
  const base = imageServerBaseUrl()
  if (base) {
    try {
      const token = await currentIdToken()
      await fetch(`${base}/v1/patients/${encodeURIComponent(patientId)}/images`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch (error) {
      console.warn("Could not delete patient photos from the image server:", error)
    }
  }

  try {
    const imageSnap = await getDocs(
      query(collection(db, IMAGES_COLLECTION), where("patientId", "==", patientId))
    )
    for (const imageDoc of imageSnap.docs) {
      await deleteFirestoreImage(`${FIRESTORE_IMAGE_PREFIX}${imageDoc.id}`)
    }
  } catch (error) {
    console.warn("Could not delete patient photos from the clinic database:", error)
  }
}

export async function resolveCloudImageUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null
  if (isImageServerUrl(url)) return resolveImageServerUrl(url)
  if (!isFirestoreImageUrl(url)) return url

  const cached = resolvedUrlCache.get(url)
  if (cached) return cached

  const imageId = firestoreImageId(url)
  const metaSnap = await getDoc(doc(db, IMAGES_COLLECTION, imageId))
  if (!metaSnap.exists()) {
    throw new Error("Stored image was not found in the clinic database.")
  }

  const meta = metaSnap.data()
  const chunkSnap = await getDocs(collection(db, IMAGES_COLLECTION, imageId, "chunks"))
  const chunks = chunkSnap.docs
    .map((chunkDoc) => chunkDoc.data())
    .sort((a, b) => Number(a.index) - Number(b.index))

  const parts: Uint8Array[] = chunks.map((chunk) => {
    const data = chunk.data
    if (data instanceof Bytes) return data.toUint8Array()
    if (data && typeof data.toUint8Array === "function") return data.toUint8Array()
    throw new Error("Stored image chunk is unreadable.")
  })

  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const merged = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    merged.set(part, offset)
    offset += part.length
  }

  const blob = new Blob([merged], { type: meta.contentType || "image/jpeg" })
  const objectUrl = URL.createObjectURL(blob)
  resolvedUrlCache.set(url, objectUrl)
  return objectUrl
}

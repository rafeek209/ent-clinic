const fs = require("fs")
const path = require("path")
const crypto = require("crypto")
const express = require("express")
const cors = require("cors")
const multer = require("multer")
const { importX509, jwtVerify } = require("jose")
require("dotenv").config()

const PORT = Number(process.env.PORT || 8080)
const HOST = process.env.HOST || "127.0.0.1"
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "fady-clinic"
const IMAGE_DIR = process.env.IMAGE_DIR || path.join(__dirname, "data")
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "")
const MAX_BYTES = 15 * 1024 * 1024
const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)

fs.mkdirSync(IMAGE_DIR, { recursive: true })

const app = express()
app.disable("x-powered-by")
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) callback(null, true)
      else callback(new Error("Origin not allowed"))
    },
  })
)

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter(_req, file, callback) {
    if (file.mimetype && file.mimetype.startsWith("image/")) callback(null, true)
    else callback(new Error("Only image files can be stored."))
  },
})

let certCache = { fetchedAt: 0, certs: {} }
const roleCache = new Map()
const ROLE_CACHE_MS = 5 * 60 * 1000

async function getSigningKey(kid) {
  const now = Date.now()
  if (now - certCache.fetchedAt > 60 * 60 * 1000 || !certCache.certs[kid]) {
    const response = await fetch(CERTS_URL)
    if (!response.ok) throw new Error("Could not load Firebase signing keys.")
    certCache = { fetchedAt: now, certs: await response.json() }
  }
  const cert = certCache.certs[kid]
  if (!cert) throw new Error("Unknown Firebase signing key.")
  return importX509(cert, "RS256")
}

async function requireDoctor(req, res, next) {
  const header = req.get("authorization") || ""
  const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  if (!token) {
    res.status(401).json({ error: "Sign in is required." })
    return
  }

  try {
    const { payload } = await jwtVerify(token, async (header) => getSigningKey(header.kid), {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    })
    const uid = payload.sub
    const cachedRole = roleCache.get(uid)
    let role = cachedRole && cachedRole.expiresAt > Date.now() ? cachedRole.role : null
    if (!role) {
      const profileUrl =
        `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}` +
        `/databases/(default)/documents/users/${encodeURIComponent(uid)}`
      const profileResponse = await fetch(profileUrl, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!profileResponse.ok) {
        res.status(403).json({ error: "Only a signed-in doctor can use clinic images." })
        return
      }
      const profile = await profileResponse.json()
      role = profile.fields && profile.fields.role && profile.fields.role.stringValue
      if (role) roleCache.set(uid, { role, expiresAt: Date.now() + ROLE_CACHE_MS })
    }
    if (role !== "doctor") {
      res.status(403).json({ error: "Only a signed-in doctor can use clinic images." })
      return
    }
    req.clinicUser = { uid, email: payload.email || "" }
    next()
  } catch (error) {
    console.error("Firebase token rejected:", error.message)
    res.status(401).json({ error: "Sign in is required." })
  }
}

function safeId(value) {
  return /^[a-zA-Z0-9_-]{16,80}$/.test(value)
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "clinic-images" })
})

app.post("/v1/images", requireDoctor, (req, res) => {
  upload.single("file")(req, res, (error) => {
    if (error) {
      res.status(400).json({ error: error.message || "Upload failed." })
      return
    }
    if (!req.file) {
      res.status(400).json({ error: "Choose an image to upload." })
      return
    }

    const id = crypto.randomBytes(18).toString("hex")
    const ext = req.file.mimetype === "image/png" ? "png" : req.file.mimetype === "image/webp" ? "webp" : "jpg"
    const filename = `${id}.${ext}`
    const meta = {
      id,
      filename,
      contentType: req.file.mimetype,
      size: req.file.size,
      patientId: String(req.body.patientId || "").slice(0, 120),
      folder: String(req.body.folder || "").slice(0, 80),
      uploadedBy: req.clinicUser.uid,
      createdAt: new Date().toISOString(),
    }

    fs.writeFileSync(path.join(IMAGE_DIR, filename), req.file.buffer)
    fs.writeFileSync(path.join(IMAGE_DIR, `${id}.json`), JSON.stringify(meta))
    res.status(201).json({
      id,
      url: `${PUBLIC_BASE_URL}/v1/images/${id}`,
      contentType: req.file.mimetype,
      size: req.file.size,
    })
  })
})

function deleteImageFiles(id) {
  const metaPath = path.join(IMAGE_DIR, `${id}.json`)
  if (!fs.existsSync(metaPath)) return false
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"))
  const filePath = path.join(IMAGE_DIR, meta.filename)
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  fs.unlinkSync(metaPath)
  return true
}

app.delete("/v1/images/:id", requireDoctor, (req, res) => {
  if (!safeId(req.params.id)) {
    res.status(404).json({ error: "Image not found." })
    return
  }
  if (!deleteImageFiles(req.params.id)) {
    res.status(404).json({ error: "Image not found." })
    return
  }
  res.json({ ok: true })
})

app.delete("/v1/patients/:patientId/images", requireDoctor, (req, res) => {
  const patientId = String(req.params.patientId || "")
  if (!patientId) {
    res.status(400).json({ error: "Patient id is required." })
    return
  }

  let deleted = 0
  for (const filename of fs.readdirSync(IMAGE_DIR)) {
    if (!filename.endsWith(".json")) continue
    const metaPath = path.join(IMAGE_DIR, filename)
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"))
      if (meta.patientId === patientId && meta.id && deleteImageFiles(meta.id)) {
        deleted += 1
      }
    } catch (error) {
      console.error("Could not inspect stored image metadata:", error.message)
    }
  }

  res.json({ ok: true, deleted })
})

app.get("/v1/images/:id", requireDoctor, (req, res) => {
  if (!safeId(req.params.id)) {
    res.status(404).json({ error: "Image not found." })
    return
  }
  const metaPath = path.join(IMAGE_DIR, `${req.params.id}.json`)
  if (!fs.existsSync(metaPath)) {
    res.status(404).json({ error: "Image not found." })
    return
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"))
  res.setHeader("Content-Type", meta.contentType || "application/octet-stream")
  res.setHeader("Cache-Control", "private, max-age=3600")
  res.sendFile(path.resolve(IMAGE_DIR, meta.filename))
})

app.listen(PORT, HOST, () => {
  console.log(`Clinic image server listening on ${PUBLIC_BASE_URL}`)
})

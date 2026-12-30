import { getVercelOidcToken } from "@vercel/oidc"
import { getApps, initializeApp } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { staffDisplayName, staffSignInEmail } from "@/lib/staff-sign-in"

const projectId = process.env.CLINIC_PROJECT
const doctor = process.env.CLINIC_DOCTOR_UID
const nurse = process.env.CLINIC_NURSE_UID

async function getAccessToken() {
  const audience = `//iam.googleapis.com/projects/${process.env.CLINIC_PROJECT_NUMBER}/locations/global/workloadIdentityPools/clinic-staff/providers/vercel`
  const scope = "https://www.googleapis.com/auth/cloud-platform"
  const exchange = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      audience, scope, grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt", subject_token: await getVercelOidcToken(),
    }),
  })
  if (!exchange.ok) throw new Error("Identity exchange failed")
  const account = `clinic-staff@${projectId}.iam.gserviceaccount.com`
  const result = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${account}:generateAccessToken`, {
    method: "POST", headers: { Authorization: "Bearer " + (await exchange.json()).access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ scope: [scope], lifetime: "600s" }),
  })
  if (!result.ok) throw new Error("Sign-in service unavailable")
  return { access_token: (await result.json()).accessToken, expires_in: 580 }
}

function reply(error: string, status: number) {
  return Response.json({ error }, { status })
}

type Profile = { updateTime: string; fields: Record<string, { stringValue: string }> }

const documents = `projects/${projectId}/databases/(default)/documents`
const firestore = "https://firestore.googleapis.com/v1/"

async function profile(uid: string, token: string) {
  const response = await fetch(firestore + documents + "/users/" + uid, {
    cache: "no-store", headers: { Authorization: "Bearer " + token },
  })
  if (!response.ok) throw new Error("Staff profile unavailable")
  return await response.json() as Profile
}

async function bindLogin(uid: string, token: string, updateTime: string, change: { email?: string; pending?: string }) {
  const fields: Profile["fields"] = {}
  const fieldPaths = ["pendingSignInEmail"]
  if (change.pending) fields.pendingSignInEmail = { stringValue: change.pending }
  if (change.email) {
    fieldPaths.push("signInEmail")
    fields.signInEmail = { stringValue: change.email }
  }
  const response = await fetch(firestore + documents + ":commit", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [{
      update: { name: documents + "/users/" + uid, fields },
      updateMask: { fieldPaths }, currentDocument: { updateTime },
    }] }),
  })
  if (!response.ok) throw new Error("Staff profile changed")
  return (await response.json()).writeResults[0].updateTime as string
}

export async function POST(request: Request) {
  const bearer = request.headers.get("authorization")
  if (!bearer?.startsWith("Bearer ") || request.headers.get("content-type") !== "application/json")
    return reply("Doctor sign-in required.", 401)
  if (!doctor || !nurse || !projectId || !process.env.CLINIC_PROJECT_NUMBER || doctor === nurse)
    return reply("Staff settings unavailable.", 503)

  const auth = getAuth(getApps().find(app => app.name === "staff") ??
    initializeApp({ projectId, credential: { getAccessToken } }, "staff"))
  const token = bearer.slice(7)
  const caller = await auth.verifyIdToken(token).catch(() => null)
  if (!caller || caller.uid !== doctor || caller.firebase.sign_in_provider !== "password")
    return reply("Doctor sign-in required.", 403)
  try {
    const self = await profile(doctor, token)
    if (self.fields.role.stringValue !== "doctor") return reply("Doctor sign-in required.", 403)
    if (!await auth.verifyIdToken(token, true).catch(() => null)) return reply("Please sign in again.", 403)
    const input = await request.json()
    const nurseProfile = await profile(nurse, token)
    if (nurseProfile.fields.role.stringValue !== "nurse") return reply("Check staff roles.", 409)
    if (input.action === "list") {
      const account = await auth.getUser(nurse)
      return Response.json({ doctor: staffDisplayName(caller.email ?? null), nurse: staffDisplayName(account.email ?? null) },
        { headers: { "Cache-Control": "no-store" } })
    }
    if (input.action !== "save" || !["doctor", "nurse"].includes(input.role) ||
        typeof input.username !== "string" || typeof input.password !== "string")
      return reply("Invalid staff settings.", 400)
    if (Date.now() / 1000 - caller.auth_time > 120) return reply("Confirm your password again.", 403)
    const email = staffSignInEmail(input.username)
    const password = input.password
    if (!email || (password && (password.length < 8 || password.length > 128)))
      return reply("Check the username and password length.", 400)
    const uid = input.role === "doctor" ? doctor : nurse
    const target = input.role === "doctor" ? self : nurseProfile
    const current = await auth.getUser(uid)
    if (current.disabled || !current.email || current.email !== input.previousEmail)
      return reply("Account changed. Reopen settings.", 409)
    const rename = current.email !== email
    if (!rename && !password) return reply("Enter a new username or password.", 400)

    // Keep the current login valid until Auth accepts the rename. The staged
    // address also works if the final profile write needs to be retried.
    const staged = rename ? await bindLogin(uid, token, target.updateTime, { pending: email }) : target.updateTime
    try {
      await auth.updateUser(uid, { ...(rename && { email }), ...(password && { password }) })
    } catch (error) {
      if (rename) await bindLogin(uid, token, staged, {}).catch(() => undefined)
      throw error
    }
    if (rename) {
      await bindLogin(uid, token, staged, { email }).catch(() => {
        console.error("Staff sign-in needs profile reconciliation")
      })
    }
    return Response.json({ saved: true })
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (code === "auth/email-already-exists") return reply("Username is already taken.", 409)
    if (code === "auth/invalid-password" || code === "auth/password-does-not-meet-requirements")
      return reply("Choose a stronger password.", 400)
    console.error("Staff settings failed", code ?? (error instanceof Error ? error.name : "unknown"))
    return reply("Unable to confirm the saved login. Reopen staff settings and check the username.", 503)
  }
}

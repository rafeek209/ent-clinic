const STAFF_EMAIL_SUFFIX = "@staff.ent-clinic.invalid"

export function staffSignInEmail(username: string): string | null {
  const normalized = username.trim().toLowerCase().replace(/[٠-٩۰-۹]/g, (digit) =>
    String(digit.charCodeAt(0) - (digit < "۰" ? 0x0660 : 0x06f0)))
  if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(normalized)) return null
  return normalized + STAFF_EMAIL_SUFFIX
}

export function staffDisplayName(email: string | null): string {
  if (!email) return ""
  return email.endsWith(STAFF_EMAIL_SUFFIX) ? email.slice(0, -STAFF_EMAIL_SUFFIX.length) : email
}

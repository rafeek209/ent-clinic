export const MAX_PRICE_PIASTRES = 100_000_000

export function readPrice(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_PRICE_PIASTRES
    ? value
    : null
}

export function parsePrice(input: string): number | null {
  const value = input.trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[٫,]/g, ".")
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null
  const [pounds, fraction = ""] = value.split(".")
  return readPrice(Number(pounds) * 100 + Number(fraction.padEnd(2, "0")))
}

export function priceInput(amount: number | null): string {
  return amount === null ? "" : (amount / 100).toFixed(2)
}

export function formatPrice(amount: number, locale = "en-EG"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency", currency: "EGP", minimumFractionDigits: 0,
  }).format(amount / 100)
}

const clinicCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
})

export function clinicPaymentDate(date: Date): string {
  const parts = clinicCalendar.formatToParts(date)
  return [parts.find(({ type }) => type === "year")?.value,
    parts.find(({ type }) => type === "month")?.value,
    parts.find(({ type }) => type === "day")?.value].join("-")
}

export function utcBoundsForClinicMonth(month: string): { start: Date; end: Date } {
  const start = new Date(`${month}-01T00:00:00Z`)
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + 1)
  // The caller checks the exact Cairo month for records near midnight.
  start.setUTCDate(start.getUTCDate() - 1)
  end.setUTCDate(end.getUTCDate() + 1)
  return { start, end }
}

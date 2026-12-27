import { clinicPaymentDate } from "@/lib/money"

/** All check-ins, grants, and expiry checks use the clinic's Cairo calendar. */
export function localIsoDate(date: Date = new Date()): string {
  return clinicPaymentDate(date)
}

"use client"

import { useClinicLocale } from "@/components/clinic-locale"
import type { VisitKind } from "@/lib/re-examinations"

export function VisitTypePicker({ value, onChange, eligible, disabled }: {
  value: VisitKind | null
  onChange: (kind: VisitKind) => void
  eligible: boolean
  disabled?: boolean
}) {
  const { t } = useClinicLocale()
  const options: VisitKind[] = eligible ? ["regular", "free-reexam"] : ["regular"]
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-sm font-medium">{t("Visit type")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((kind) => (
          <label key={kind} className="flex cursor-pointer items-center gap-2 rounded-lg border border-input p-2.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
            <input type="radio" name="encounter-kind" checked={value === kind} onChange={() => onChange(kind)} />
            <span>
              {t(kind === "regular" ? "Regular visit" : "Re-examination")}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

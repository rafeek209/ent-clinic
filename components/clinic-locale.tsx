"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

const arabic: Record<string, string> = {
  "Loading clinic": "جارٍ فتح العيادة",
  "Clinic access unavailable": "تعذّر دخول العيادة",
  "Sign in with a nurse account to open the nurse app.": "سجّل الدخول بحساب التمريض.",
  "Nurse View": "التمريض",
  "Username": "اسم المستخدم",
  "Password": "كلمة المرور",
  "Sign In": "تسجيل الدخول",
  "Signing In...": "جارٍ تسجيل الدخول…",
  "Enter your clinic username and password.": "أدخل اسم المستخدم وكلمة المرور.",
  "Invalid username or password.": "اسم المستخدم أو كلمة المرور غير صحيحة.",
  "Enter a valid clinic username.": "أدخل اسم مستخدم صحيحًا.",
  "Authentication failed. Please try again.": "تعذّر تسجيل الدخول.",
  "Logout": "تسجيل الخروج",
  "Light Mode": "الوضع الفاتح",
  "Dark Mode": "الوضع الداكن",
  "Install app": "تثبيت التطبيق",
  "New visit": "زيارة جديدة",
  "Regular visit": "زيارة جديدة",
  "Re-examination": "إعادة كشف",
  "Re-examination available": "إعادة كشف متاحة",
  "Visit type": "نوع الزيارة",
  "Choose visit type": "اختر نوع الزيارة",
  "Available re-examinations": "إعادات الكشف المتاحة",
  "Active services": "الخدمات النشطة",
  "Mark paid": "تأكيد الدفع",
  "Confirm that payment was received.": "هل تم استلام المبلغ؟",
  "Payment recorded.": "تم تسجيل الدفع.",
  "This service changed or was already paid. Check the list before collecting.": "تغيّرت بيانات الخدمة أو تم دفعها. راجع القائمة قبل التحصيل.",
  "Could not confirm the payment. Check the list before trying again.": "تعذّر تأكيد الدفع. راجع القائمة قبل المحاولة مرة أخرى.",
  "Could not load active services.": "تعذّر تحميل الخدمات النشطة.",
  "Connect to load services and record payments.": "اتصل بالإنترنت لعرض الخدمات وتسجيل الدفع.",
  "Loading active services…": "جارٍ تحميل الخدمات…",
  "No services awaiting payment.": "لا توجد خدمات بانتظار الدفع.",
  "Search by name or location": "البحث بالاسم أو المنطقة",
  "Name": "الاسم",
  "Location": "المنطقة",
  "Last Visit": "آخر زيارة",
  "Status": "الحالة",
  "Actions": "الإجراءات",
  "Edit": "تعديل",
  "Add New Patient": "إضافة مريض جديد",
  "Edit Patient Details": "تعديل بيانات المريض",
  "No patients found": "لا توجد نتائج",
  "Patients": "المرضى",
  "Refresh": "تحديث",
  "Offline": "غير متصل",
  "Offline · partial directory": "غير متصل · القائمة غير مكتملة",
  "Syncing directory…": "جارٍ تحديث القائمة…",
  "Offline access ready": "العمل دون اتصال متاح",
  "Connected": "متصل",
  "Connecting…": "جارٍ الاتصال…",
  "Sync now": "مزامنة الآن",
  "Pending sync": "بانتظار المزامنة",
  "Sync will retry automatically": "ستُعاد المزامنة تلقائيًا",
  "Could not access offline storage on this device.": "تعذّر فتح البيانات المحفوظة.",
  "Could not save the patient directory for offline use.": "تعذّر حفظ قائمة المرضى.",
  "Could not refresh the patient directory.": "تعذّر تحديث قائمة المرضى.",
  "Could not update the offline patient directory.": "تعذّر تحديث القائمة المحفوظة.",
  "Could not load the offline patient directory.": "تعذّر فتح القائمة المحفوظة.",
  "This patient is no longer in the directory.": "المريض غير موجود في القائمة.",
  "Could not load the patient details.": "تعذّر فتح بيانات المريض.",
  "Loading patient details…": "جارٍ فتح بيانات المريض…",
  "Searching patients…": "جارٍ البحث…",
  "Loading patients…": "جارٍ تحميل المرضى…",
  "Connect once to download the clinic's patient directory.": "اتصل بالإنترنت لتنزيل قائمة المرضى.",
  "Type more to narrow your search.": "أضف حروفًا لتضييق نتائج البحث.",
  "Show more patients": "عرض المزيد",
  "Full Name": "الاسم الكامل",
  "Age": "السن",
  "Enter 0–130 years and 0–11 months.": "أدخل من ٠ إلى ١٣٠ سنة ومن ٠ إلى ١١ شهرًا.",
  "Years": "سنوات",
  "Months": "أشهر",
  "Enter an age in years or months.": "أدخل العمر بالسنوات أو الأشهر.",
  "Prescription photos (optional)": "صور الروشتة (اختياري)",
  "Connect to open today’s visit.": "اتصل بالإنترنت لعرض زيارة اليوم.",
  "Loading today’s visit…": "جارٍ تحميل زيارة اليوم…",
  "Job": "المهنة",
  "Address": "العنوان",
  "First visit date": "تاريخ الزيارة الأولى",
  "Phone Numbers": "أرقام الهاتف",
  "Phone": "رقم الهاتف",
  "Remove phone number": "حذف رقم الهاتف",
  "Add Phone Number": "إضافة رقم هاتف",
  "e.g. Jane Doe": "الاسم الكامل",
  "e.g. 42": "مثال: ٤٢",
  "e.g. Teacher": "مثال: معلّم",
  "Street, City": "الشارع، المدينة",
  "Please fill in the patient name, job, and address.": "أدخل الاسم والمهنة والعنوان.",
  "Could not save this patient. Please try again.": "تعذّر حفظ بيانات المريض.",
  "Save Changes": "حفظ التعديلات",
  "Save Patient": "حفظ بيانات المريض",
  "Close": "إغلاق",
  "Cancel": "إلغاء",
  "Saving…": "جارٍ الحفظ…",
  "Record re-examination": "تسجيل إعادة الكشف",
  "Record visit": "تسجيل الزيارة",
  "Visit": "زيارة",
  "Could not save this visit.": "تعذّر حفظ الزيارة.",
  "Sign in to save a visit.": "سجّل الدخول لحفظ الزيارة.",
  "Choose at least one prescription photo.": "اختر صورة واحدة على الأقل.",
  "Prescription photos": "El Roshetta",
  "Nurse prescription photos": "El Roshetta",
  "Save photos": "حفظ الصور",
  "Camera": "الكاميرا",
  "Choose photos": "اختيار الصور",
  "Photos per visit": "الحد الأقصى للصور في الزيارة",
  "Photo": "الصورة",
  "Remove": "إزالة",
  "Delete": "حذف",
  "Deleting…": "جارٍ الحذف…",
  "Connect to the internet to delete a photo.": "اتصل بالإنترنت لحذف الصورة.",
  "Delete this prescription photo from the visit?": "حذف الصورة من الزيارة؟",
  "Could not delete the prescription photo.": "تعذّر حذف الصورة.",
  "Could not load nurse prescription photos.": "تعذّر تحميل الصور.",
  "Loading nurse prescription photos…": "جارٍ تحميل الصور…",
  "Open prescription photo": "فتح الصورة",
  "Delete prescription photo": "حذف الصورة",
  "The re-examination is no longer available. Choose a new visit.": "إعادة الكشف لم تعد متاحة. اختر زيارة جديدة.",
  "Record as new visit": "تسجيل كزيارة جديدة",
  "Clinic update available": "يتوفر تحديث للعيادة",
  "Finish or close any open edits, then update while online.": "أغلق التعديلات المفتوحة قبل التحديث.",
  "Update now": "تحديث الآن",
}

type Locale = "ar" | "en"
const ClinicLocale = createContext({
  locale: "en" as Locale,
  isNurse: false,
  t: (value: string) => value,
  toggle: () => {},
})

export function useClinicLocale() {
  return useContext(ClinicLocale)
}

export function NurseLocale({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>("ar")
  useEffect(() => {
    if (localStorage.getItem("clinic-nurse-language") === "en") setLocale("en")
  }, [])
  function toggle() {
    const next = locale === "ar" ? "en" : "ar"
    setLocale(next)
    localStorage.setItem("clinic-nurse-language", next)
  }
  return (
    <ClinicLocale.Provider value={{ locale, isNurse: true, t: (value) => locale === "ar" ? arabic[value] ?? value : value, toggle }}>
      <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>{children}</div>
    </ClinicLocale.Provider>
  )
}

export function NurseLanguageButton() {
  const { isNurse, locale, toggle } = useClinicLocale()
  if (!isNurse) return null
  return <Button type="button" size="sm" variant="outline" onClick={toggle} lang={locale === "ar" ? "en" : "ar"}>
    {locale === "ar" ? "English" : "العربية"}
  </Button>
}

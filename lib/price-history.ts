import { collection, doc, serverTimestamp, type DocumentReference, type Transaction } from "firebase/firestore"
import { auth, db } from "@/lib/firebase"

export function logPriceChange(tx: Transaction, ref: DocumentReference, previous: number | null, price: number) {
  if (previous === price) return
  const by = auth.currentUser?.uid
  if (!by) throw new Error("Sign in again to change a price.")
  tx.set(doc(collection(db, "priceHistory")), { by, source: ref.path, previous, price, at: serverTimestamp() })
}

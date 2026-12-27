import "server-only";
// Opened by anyone who scans a certificate. The token cannot be guessed, and
// the answer is four facts and nothing else.
import { asList } from "@/server/hospital/access";
import { publicCheck } from "@/lib/portal/documentCore";
import { nameOf, today } from "@/server/portal/portal";

export async function findCertificate(db, token) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) return null;
  const doc = asList(await db.PatientDocument.filter({ token }, { limit: 1 }))[0];
  if (!doc) return null;
  return publicCheck(doc, nameOf(await db.Patient.get(doc.patient_id)), today());
}

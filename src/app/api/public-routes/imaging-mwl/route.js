// DICOM Modality Worklist adapter.
//
// This platform cannot speak DICOM (C-FIND / C-STORE). A small bridge on the
// facility network — Orthanc's worklist plugin, dcm4che, or a modality vendor's
// MWL agent — polls this JSON feed and answers the modality's C-FIND from it.
// The credential is the room's integration key, which is a secret: it is shown
// only to the radiology manager in the imaging catalogue.
//
// GET /api/public-routes/imaging-mwl?key=<integration_key>&date=YYYY-MM-DD

import { getDb } from "@/server/db/store";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const db = getDb();
  const url = new URL(request.url);
  const key = (url.searchParams.get("key") || "").trim();
  const date = (url.searchParams.get("date") || "").trim();

  if (!key) return Response.json({ error: "Missing key" }, { status: 401 });

  const imaging = await import("@/server/hospital/imagingBridge");
  const result = await imaging.modalityWorklist(db, key, date || undefined);

  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json(result, {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}

// PACS ingest: the C-STORE / STOW-RS bridge tells us a study has arrived.
//
// Pixel data stays in Orthanc (or the facility's own PACS); this endpoint stores
// the Study Instance UID, the counts and any dose values the modality sent. A
// study is attached to an order only when its accession number matches exactly.
// Anything else lands in the reconciliation queue — never attached by name.
//
// POST /api/public-routes/imaging-pacs
// header: x-imaging-key: <room integration key>
// body: { accessionNumber, studyInstanceUid, modality, studyDescription,
//         seriesCount, instanceCount, pacsReference, dose: { dlp, ctdivol,
//         dap, fluoroSeconds, effectiveDose } }

import { getDb } from "@/server/db/store";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const db = getDb();
  const key = (request.headers.get("x-imaging-key") || "").trim();
  if (!key) return Response.json({ error: "Missing x-imaging-key" }, { status: 401 });

  let body = null;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const accessionNumber = String(body.accessionNumber || "").slice(0, 60);
  const studyInstanceUid = String(body.studyInstanceUid || "").slice(0, 120);
  if (!accessionNumber && !studyInstanceUid) {
    return Response.json(
      { error: "Send at least an accession number or a Study Instance UID" },
      { status: 400 },
    );
  }

  const imaging = await import("@/server/hospital/imagingBridge");
  const result = await imaging.ingestPacsStudy(db, {
    integrationKey: key,
    accessionNumber,
    studyInstanceUid,
    modality: String(body.modality || "").slice(0, 20),
    studyDescription: String(body.studyDescription || "").slice(0, 200),
    seriesCount: Number(body.seriesCount) || 0,
    instanceCount: Number(body.instanceCount) || 0,
    pacsMode: String(body.pacsMode || "").slice(0, 20),
    pacsReference: String(body.pacsReference || "").slice(0, 400),
    dose: body.dose && typeof body.dose === "object" ? body.dose : null,
  });

  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result, { status: 200 });
}

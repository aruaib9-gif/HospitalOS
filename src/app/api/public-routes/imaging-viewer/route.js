// Web DICOM viewer launch. The browser opens this with a short-lived token that
// a signed-in user obtained from the study page (10 minutes) or that was issued
// with an approved image release (72 hours).
//
// The token is the only credential: it is checked here, the access is audited,
// and the viewer is then handed the Study Instance UID. Pixel data is fetched by
// the viewer from the PACS directly (DICOMweb), never through this app.
//
// GET /api/public-routes/imaging-viewer?token=<token>

import { getDb } from "@/server/db/store";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const db = getDb();
  const token = (new URL(request.url).searchParams.get("token") || "").trim();
  if (!token) return Response.json({ error: "Missing token" }, { status: 401 });

  const core = await import("@/server/hospital/imagingCore");
  const result = await core.resolveViewerToken(db, token);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });

  // With a viewer configured, hand off to it with the study in context.
  if (result.viewer_url) {
    const target = new URL(result.viewer_url);
    target.searchParams.set("StudyInstanceUIDs", result.study_uid || "");
    if (result.pacs_web_base) target.searchParams.set("dicomweb", result.pacs_web_base);
    return Response.redirect(target.toString(), 302);
  }

  // Without one, say so plainly rather than pretending to show images.
  return Response.json(
    {
      status: "viewer_not_configured",
      message:
        "No web DICOM viewer is configured for this facility. Set the viewer URL in the imaging catalogue; the PACS stays the source of the images.",
      study_instance_uid: result.study_uid,
      pacs_web_base: result.pacs_web_base,
      purpose: result.purpose,
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}

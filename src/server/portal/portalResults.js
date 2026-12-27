import "server-only";
// Results as the patient sees them.
import { signedFileUrl } from "@/server/files";
import { defineAction, requireUser } from "@/server/action";
import { z } from "zod";
import { asList, notFound } from "@/server/hospital/access";
import { cached } from "@/server/hospital/cache";
import { auditPortal, requireFresh } from "@/server/portal/portal";
import { facility, openFull, privateContext } from "@/server/portal/record";
import { releaseSetting } from "@/server/portal/release";
import { shapeResults } from "@/lib/portal/releaseCore";

const id = z.string().min(1).max(60);

async function visibleResults({ portal, db, person, own }) {
  const [setting, context, releaseRows, explanationRows] = await Promise.all([
    releaseSetting(db, person.tenant_id),
    privateContext(portal, person),
    db.ResultRelease.filter(own, { sort: "-created_date", limit: 200 }),
    cached(`explanations:${person.tenant_id}`, 60, () => db.TestExplanation.filter({ tenant_id: person.tenant_id, status: "approved" }, { limit: 500 })),
  ]);
  const releases = asList(releaseRows);
  const idsOf = (source) => releases.filter((r) => r.source === source && r.status !== "withdrawn").map((r) => r.order_id);
  const read = (entity, field, ids) => (ids.length ? db[entity].filter({ ...own, [field]: { $in: ids } }, { limit: 200 }) : []);
  const scans = idsOf("imaging");
  const [orders, imaging, reports, addenda] = await Promise.all([read("LabOrder", "id", idsOf("lab")), read("ImagingOrder", "id", scans), read("RadiologyReport", "order_id", scans), read("ReportAddendum", "order_id", scans)]);
  const explanations = Object.fromEntries(asList(explanationRows).map((e) => [e.key, { what: e.what, high: e.high || "", low: e.low || "" }]));
  const raw = { ...context.raw, releases, orders: asList(orders), imaging: asList(imaging), reports: asList(reports), addenda: asList(addenda) };
  return { shaped: shapeResults(person, raw, { ...context.view, explanations, images: setting.images }), raw };
}

export const getResults = defineAction({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId);
    const [{ shaped }, { phone }] = await Promise.all([visibleResults(opened), facility(opened.db, opened.person.tenant_id)]);
    await auditPortal(opened.portal, opened.person, { action: "read", resourceType: "ResultRelease", detail: `Opened results: ${shaped.results.map((r) => r.name).join(", ") || "none"}`.slice(0, 500) });
    return { ...shaped, phone, fresh: opened.portal.fresh };
  });

// Links work for two minutes. Only for a report this person can already read.
export const getResultImages = defineAction({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ patientId: id, resultId: id }))
  .handler(async ({ data, context }) => {
    const opened = await openFull(context, data.patientId, { live: true });
    const { portal, db, person, own } = opened;
    requireFresh(portal);
    const { shaped, raw } = await visibleResults(opened);
    const result = shaped.results.find((r) => r.id === data.resultId && r.images);
    if (!result) throw notFound("Image");
    const order = raw.imaging.find((o) => o.id === raw.releases.find((r) => r.id === result.id).order_id);
    const accession = order.accession_number || order.order_number;
    const files = asList(await db.ClinicalDocument.filter({ ...own, doc_type: "result_scan" }, { sort: "-uploaded_at", limit: 200 })).filter((d) => (d.note || "").startsWith(`Accession ${accession} `) && (d.mime || "").startsWith("image/"));
    const urls = await Promise.all(files.map((file) => signedFileUrl(file.file_uri)));
    await auditPortal(portal, person, { action: "read", resourceType: "ImagingOrder", resourceId: order.id, detail: `Opened ${urls.length} key image(s): ${result.name}` });
    return { urls };
  });

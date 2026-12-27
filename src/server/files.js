import "server-only";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { GridFSBucket } from "mongodb";
import { getMongoDb } from "@/server/db/mongo";
import { signToken } from "@/server/auth/session";
import { getDb } from "@/server/db/store";

// Private file storage in MongoDB GridFS (bucket "uploads"). A stored file is referenced by a
// `file_uri` of the form "gridfs://<id>"; it is only ever served through a short-lived signed URL.

export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024;
const PREFIX = "gridfs://";

async function bucket() {
  return new GridFSBucket(await getMongoDb(), { bucketName: "uploads" });
}

export const fileIdFromUri = (uri) => {
  const value = String(uri || "");
  if (!value.startsWith(PREFIX)) return null;
  const id = value.slice(PREFIX.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
};

// The facilities a user works in: a file is readable by staff of the uploader's facilities.
export async function tenantIdsOf(userId) {
  const profiles = await getDb().StaffProfile.filter({ user_id: userId, is_active: { $ne: false } }, { limit: 20 });
  return [...new Set(profiles.map((p) => p.tenant_id).filter(Boolean))];
}

export async function saveUpload(file, user) {
  const id = randomUUID();
  const tenantIds = await tenantIdsOf(user.id);
  const store = await bucket();
  const upload = store.openUploadStreamWithId(id, file.name || "upload", {
    metadata: {
      content_type: file.type || "application/octet-stream",
      size: file.size,
      uploaded_by: user.id,
      tenant_ids: tenantIds,
      uploaded_at: new Date().toISOString(),
    },
  });
  await new Promise((resolve, reject) => {
    Readable.fromWeb(file.stream()).pipe(upload).on("finish", resolve).on("error", reject);
  });
  return { file_uri: `${PREFIX}${id}`, id };
}

export async function findFile(id) {
  const store = await bucket();
  const [doc] = await store.find({ _id: id }).limit(1).toArray();
  return doc || null;
}

export async function canRead(fileDoc, user) {
  if (!fileDoc || !user) return false;
  const meta = fileDoc.metadata || {};
  if (meta.uploaded_by === user.id) return true;
  const mine = await tenantIdsOf(user.id);
  return (meta.tenant_ids || []).some((t) => mine.includes(t));
}

export async function openDownload(id) {
  const store = await bucket();
  return store.openDownloadStream(id);
}

// A link that opens one file for a few minutes. Checks nothing: the caller must already have
// decided that this person may open it.
export async function signedFileUrl(uri, seconds = 120) {
  const id = fileIdFromUri(uri);
  if (!id || !(await findFile(id))) throw Object.assign(new Error("File not found."), { status: 404, code: "NOT_FOUND" });
  const token = await signToken({ sub: id, purpose: "file" }, `${seconds}s`);
  return `/api/files/${id}?token=${encodeURIComponent(token)}`;
}

export async function readFileBytes(id) {
  const chunks = [];
  for await (const chunk of await openDownload(id)) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}

// Lets a facility's staff open a file its patient sent.
export async function shareFileWithTenant(id, tenantId) {
  await (await getMongoDb()).collection("uploads.files").updateOne({ _id: id }, { $addToSet: { "metadata.tenant_ids": tenantId } });
}
